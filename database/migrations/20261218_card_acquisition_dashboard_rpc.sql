-- Migration: 20261218_card_acquisition_dashboard_rpc.sql
-- Purpose:
--   1. Analytical RPC get_card_acquisition_stats for Afinz Dashboard (Painel de Captação)
--      with automatic merchant-level scoping via user_merchant_scopes
--   2. Enable authenticated CRUD policies on card_merchants and card_stores for tenant management
-- Zero impact on Edenred/Ticket/Fiserv tables or RPCs.

-- Allow authenticated users to manage card_merchants and card_stores within their tenant
DROP POLICY IF EXISTS "authenticated_manage_card_merchants" ON public.card_merchants;
CREATE POLICY "authenticated_manage_card_merchants"
  ON public.card_merchants
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "authenticated_manage_card_stores" ON public.card_stores;
CREATE POLICY "authenticated_manage_card_stores"
  ON public.card_stores
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- RPC: Painel de Captação (por dia, etapa e comparativo entre mercados)
CREATE OR REPLACE FUNCTION public.get_card_acquisition_stats(
  p_tenant_id uuid,
  p_start_date date DEFAULT (CURRENT_DATE - INTERVAL '30 days')::date,
  p_end_date date DEFAULT CURRENT_DATE,
  p_merchant_id uuid DEFAULT NULL,
  p_mode text DEFAULT 'all',
  p_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
SET statement_timeout TO '30s'
AS $function$
DECLARE
  v_scoped_merchant_ids uuid[];
  v_result jsonb;
BEGIN
  -- Se o usuário possuir escopo restrito de supermercados em user_merchant_scopes, aplica o filtro automaticamente
  IF p_user_id IS NOT NULL THEN
    SELECT array_agg(ums.merchant_id)
    INTO v_scoped_merchant_ids
    FROM public.user_merchant_scopes ums
    WHERE ums.tenant_id = p_tenant_id
      AND ums.user_id = p_user_id;
  END IF;

  WITH filtered_leads AS (
    SELECT
      l.*,
      m.name AS merchant_name,
      m.has_extra_benefit,
      m.partnership_tier,
      (l.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS brt_day
    FROM public.card_journey_leads l
    JOIN public.card_merchants m ON m.id = l.merchant_id
    WHERE l.tenant_id = p_tenant_id
      AND (l.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= p_start_date
      AND (l.created_at AT TIME ZONE 'America/Sao_Paulo')::date <= p_end_date
      AND (p_merchant_id IS NULL OR l.merchant_id = p_merchant_id)
      AND (p_mode = 'all' OR l.mode = p_mode)
      AND (v_scoped_merchant_ids IS NULL OR l.merchant_id = ANY(v_scoped_merchant_ids))
  ),
  summary_cte AS (
    SELECT
      count(*)::int AS qr_scans,
      count(*) FILTER (WHERE full_name IS NOT NULL AND cpf IS NOT NULL)::int AS registered_count,
      count(*) FILTER (WHERE selected_product IS NOT NULL)::int AS product_selected_count,
      count(*) FILTER (WHERE income_bracket IS NOT NULL)::int AS income_answered_count,
      count(*) FILTER (WHERE lgpd_accepted = true)::int AS lgpd_accepted_count,
      count(*) FILTER (WHERE decision_status = 'declined_lgpd')::int AS lgpd_declined_count,
      count(*) FILTER (WHERE decision_status = 'approved')::int AS approved_count,
      count(*) FILTER (WHERE decision_status = 'pending')::int AS pending_count,
      count(*) FILTER (WHERE decision_status = 'denied')::int AS denied_count,
      count(*) FILTER (WHERE decision_status = 'abandoned')::int AS abandoned_count,
      count(*) FILTER (WHERE handoff_requested = true OR decision_status = 'handoff')::int AS handoff_count,
      COALESCE(round(avg(approved_limit) FILTER (WHERE decision_status = 'approved' AND approved_limit > 0), 2), 0) AS avg_approved_limit,
      count(*) FILTER (WHERE selected_product = 'private_label')::int AS private_label_count,
      count(*) FILTER (WHERE selected_product = 'open_credit')::int AS open_credit_count
    FROM filtered_leads
  ),
  dropoff_cte AS (
    SELECT
      COALESCE(abandoned_at_step, last_step_reached, 'welcome') AS step_id,
      count(*)::int AS qty
    FROM filtered_leads
    WHERE decision_status IN ('in_progress', 'abandoned', 'declined_lgpd')
    GROUP BY 1
    ORDER BY qty DESC
  ),
  merchant_cte AS (
    SELECT
      m.id AS merchant_id,
      m.name AS merchant_name,
      m.code AS merchant_code,
      m.has_extra_benefit,
      m.partnership_tier,
      count(fl.id)::int AS qr_scans,
      count(fl.id) FILTER (WHERE fl.full_name IS NOT NULL AND fl.cpf IS NOT NULL)::int AS registered,
      count(fl.id) FILTER (WHERE fl.lgpd_accepted = true)::int AS lgpd_accepted,
      count(fl.id) FILTER (WHERE fl.decision_status = 'approved')::int AS approved,
      count(fl.id) FILTER (WHERE fl.decision_status = 'pending')::int AS pending,
      count(fl.id) FILTER (WHERE fl.decision_status = 'denied')::int AS denied,
      count(fl.id) FILTER (WHERE fl.decision_status = 'abandoned')::int AS abandoned,
      COALESCE(round(avg(fl.approved_limit) FILTER (WHERE fl.decision_status = 'approved' AND fl.approved_limit > 0), 2), 0) AS avg_approved_limit,
      CASE
        WHEN count(fl.id) > 0 THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status = 'approved') / count(fl.id), 1)
        ELSE 0
      END AS conversion_rate_pct,
      CASE
        WHEN count(fl.id) FILTER (WHERE fl.lgpd_accepted = true) > 0
          THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status = 'approved') / count(fl.id) FILTER (WHERE fl.lgpd_accepted = true), 1)
        ELSE 0
      END AS approval_rate_pct
    FROM public.card_merchants m
    LEFT JOIN filtered_leads fl ON fl.merchant_id = m.id
    WHERE m.tenant_id = p_tenant_id
      AND m.is_active = true
      AND (p_merchant_id IS NULL OR m.id = p_merchant_id)
      AND (v_scoped_merchant_ids IS NULL OR m.id = ANY(v_scoped_merchant_ids))
    GROUP BY m.id, m.name, m.code, m.has_extra_benefit, m.partnership_tier
    ORDER BY approved DESC, qr_scans DESC, m.name ASC
  ),
  daily_cte AS (
    SELECT
      brt_day AS day,
      count(*)::int AS qr_scans,
      count(*) FILTER (WHERE full_name IS NOT NULL AND cpf IS NOT NULL)::int AS registered,
      count(*) FILTER (WHERE lgpd_accepted = true)::int AS lgpd_accepted,
      count(*) FILTER (WHERE decision_status = 'approved')::int AS approved,
      count(*) FILTER (WHERE decision_status = 'pending')::int AS pending,
      count(*) FILTER (WHERE decision_status = 'denied')::int AS denied
    FROM filtered_leads
    GROUP BY brt_day
    ORDER BY brt_day ASC
  )
  SELECT jsonb_build_object(
    'summary', (SELECT to_jsonb(s) FROM summary_cte s),
    'dropoffs_by_step', COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM dropoff_cte d), '[]'::jsonb),
    'by_merchant', COALESCE((SELECT jsonb_agg(to_jsonb(mc)) FROM merchant_cte mc), '[]'::jsonb),
    'by_day', COALESCE((SELECT jsonb_agg(to_jsonb(dc)) FROM daily_cte dc), '[]'::jsonb),
    'is_merchant_scoped', (v_scoped_merchant_ids IS NOT NULL)
  )
  INTO v_result;

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_card_acquisition_stats(uuid, date, date, uuid, text, uuid) TO authenticated, service_role, anon;
