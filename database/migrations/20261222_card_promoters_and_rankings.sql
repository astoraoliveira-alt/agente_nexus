-- ============================================================================
-- Migration: 20261222_card_promoters_and_rankings.sql
-- Purpose:
--   1. Create public.card_promoters (promoter linked to a specific store, with
--      unique QR Code slug per promoter for individual commission tracking).
--   2. Add promoter_id to public.journey_sessions and public.card_journey_leads.
--   3. Seed initial demo promoters for Hirota and Supermercado Bom Preço (Afinz).
--   4. Upgrade public.get_card_acquisition_stats RPC with by_store and by_promoter
--      rankings (supporting both network-level and store-level views).
-- Zero impact on Edenred/Ticket/Fiserv tables, RPCs, or workflows.
-- ============================================================================

-- 1. Create card_promoters table
CREATE TABLE IF NOT EXISTS public.card_promoters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  merchant_id uuid NOT NULL REFERENCES public.card_merchants(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES public.card_stores(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  cpf text NOT NULL,
  qr_code_slug text NOT NULL UNIQUE,
  whatsapp_prefill_text text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT card_promoters_store_cpf_unique UNIQUE (store_id, cpf)
);

CREATE INDEX IF NOT EXISTS idx_card_promoters_tenant ON public.card_promoters (tenant_id);
CREATE INDEX IF NOT EXISTS idx_card_promoters_merchant ON public.card_promoters (merchant_id);
CREATE INDEX IF NOT EXISTS idx_card_promoters_store ON public.card_promoters (store_id);
CREATE INDEX IF NOT EXISTS idx_card_promoters_qr_slug ON public.card_promoters (qr_code_slug);

ALTER TABLE public.card_promoters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS card_promoters_select_all ON public.card_promoters;
CREATE POLICY card_promoters_select_all
  ON public.card_promoters FOR SELECT
  TO authenticated, anon, service_role
  USING (true);

DROP POLICY IF EXISTS card_promoters_write_auth ON public.card_promoters;
CREATE POLICY card_promoters_write_auth
  ON public.card_promoters FOR ALL
  TO authenticated, service_role
  USING (true)
  WITH CHECK (true);

-- 2. Add promoter_id to journey_sessions and card_journey_leads
ALTER TABLE public.journey_sessions
  ADD COLUMN IF NOT EXISTS promoter_id uuid REFERENCES public.card_promoters(id) ON DELETE SET NULL;

ALTER TABLE public.card_journey_leads
  ADD COLUMN IF NOT EXISTS promoter_id uuid REFERENCES public.card_promoters(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_journey_sessions_promoter ON public.journey_sessions (promoter_id);
CREATE INDEX IF NOT EXISTS idx_card_journey_leads_promoter ON public.card_journey_leads (promoter_id);

-- 3. Seed initial promoters for Afinz (Hirota & Bom Preço)
DO $$
DECLARE
  v_afinz_id uuid := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
  v_hirota_merchant_id uuid;
  v_hirota_store_id uuid;
  v_bp_merchant_id uuid;
  v_bp_store_id uuid;
BEGIN
  SELECT s.id, s.merchant_id INTO v_hirota_store_id, v_hirota_merchant_id
  FROM public.card_stores s
  WHERE s.tenant_id = v_afinz_id AND s.qr_code_slug = 'AFZ-HRT-001'
  LIMIT 1;

  IF v_hirota_store_id IS NOT NULL THEN
    INSERT INTO public.card_promoters (
      tenant_id, merchant_id, store_id, full_name, cpf, qr_code_slug, whatsapp_prefill_text, is_active
    ) VALUES
      (
        v_afinz_id, v_hirota_merchant_id, v_hirota_store_id,
        'Ana Paula Souza', '31245678901', 'AFZ-HRT-001-P01',
        'Olá! Quero o desconto da minha próxima compra no Hirota [AFZ-HRT-001-P01]', true
      ),
      (
        v_afinz_id, v_hirota_merchant_id, v_hirota_store_id,
        'Carlos Eduardo Lima', '49876543210', 'AFZ-HRT-001-P02',
        'Olá! Quero o desconto da minha próxima compra no Hirota [AFZ-HRT-001-P02]', true
      )
    ON CONFLICT (qr_code_slug) DO NOTHING;
  END IF;

  SELECT s.id, s.merchant_id INTO v_bp_store_id, v_bp_merchant_id
  FROM public.card_stores s
  WHERE s.tenant_id = v_afinz_id AND s.qr_code_slug = 'AFZ-BP-001'
  LIMIT 1;

  IF v_bp_store_id IS NOT NULL THEN
    INSERT INTO public.card_promoters (
      tenant_id, merchant_id, store_id, full_name, cpf, qr_code_slug, whatsapp_prefill_text, is_active
    ) VALUES
      (
        v_afinz_id, v_bp_merchant_id, v_bp_store_id,
        'Fernanda Oliveira', '65432198700', 'AFZ-BP-001-P01',
        'Olá! Quero o desconto da minha próxima compra no Supermercado Bom Preço [AFZ-BP-001-P01]', true
      )
    ON CONFLICT (qr_code_slug) DO NOTHING;
  END IF;
END $$;

-- 4. Upgrade get_card_acquisition_stats RPC with by_store and by_promoter rankings
CREATE OR REPLACE FUNCTION public.get_card_acquisition_stats(
  p_tenant_id uuid,
  p_start_date date DEFAULT date_trunc('month', CURRENT_DATE)::date,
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
      count(*) FILTER (WHERE decision_status IN ('approved', 'pre_approved'))::int AS approved_count,
      count(*) FILTER (WHERE decision_status = 'pre_approved')::int AS pre_approved_count,
      count(*) FILTER (WHERE decision_status = 'pending')::int AS pending_count,
      count(*) FILTER (WHERE decision_status = 'denied')::int AS denied_count,
      count(*) FILTER (WHERE decision_status = 'abandoned')::int AS abandoned_count,
      count(*) FILTER (WHERE handoff_requested = true OR decision_status = 'handoff')::int AS handoff_count,
      COALESCE(round(avg(approved_limit) FILTER (WHERE decision_status IN ('approved', 'pre_approved') AND approved_limit > 0), 2), 0) AS avg_approved_limit,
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
      count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved'))::int AS approved,
      count(fl.id) FILTER (WHERE fl.decision_status = 'pending')::int AS pending,
      count(fl.id) FILTER (WHERE fl.decision_status = 'denied')::int AS denied,
      count(fl.id) FILTER (WHERE fl.decision_status = 'abandoned')::int AS abandoned,
      COALESCE(round(avg(fl.approved_limit) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved') AND fl.approved_limit > 0), 2), 0) AS avg_approved_limit,
      CASE
        WHEN count(fl.id) > 0 THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved')) / count(fl.id), 1)
        ELSE 0
      END AS conversion_rate_pct,
      CASE
        WHEN count(fl.id) FILTER (WHERE fl.lgpd_accepted = true) > 0
          THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved')) / count(fl.id) FILTER (WHERE fl.lgpd_accepted = true), 1)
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
  store_cte AS (
    SELECT
      st.id AS store_id,
      st.name AS store_name,
      st.qr_code_slug AS store_slug,
      m.id AS merchant_id,
      m.name AS merchant_name,
      (SELECT count(*)::int FROM public.card_promoters cp WHERE cp.store_id = st.id AND cp.is_active = true) AS promoters_count,
      count(fl.id)::int AS qr_scans,
      count(fl.id) FILTER (WHERE fl.full_name IS NOT NULL AND fl.cpf IS NOT NULL)::int AS registered,
      count(fl.id) FILTER (WHERE fl.lgpd_accepted = true)::int AS lgpd_accepted,
      count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved'))::int AS approved,
      count(fl.id) FILTER (WHERE fl.decision_status = 'denied')::int AS denied,
      count(fl.id) FILTER (WHERE fl.decision_status = 'abandoned')::int AS abandoned,
      COALESCE(round(avg(fl.approved_limit) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved') AND fl.approved_limit > 0), 2), 0) AS avg_approved_limit,
      CASE
        WHEN count(fl.id) > 0 THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved')) / count(fl.id), 1)
        ELSE 0
      END AS conversion_rate_pct,
      CASE
        WHEN count(fl.id) FILTER (WHERE fl.lgpd_accepted = true) > 0
          THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved')) / count(fl.id) FILTER (WHERE fl.lgpd_accepted = true), 1)
        ELSE 0
      END AS approval_rate_pct
    FROM public.card_stores st
    JOIN public.card_merchants m ON m.id = st.merchant_id
    LEFT JOIN filtered_leads fl ON fl.store_id = st.id
    WHERE st.tenant_id = p_tenant_id
      AND st.is_active = true
      AND m.is_active = true
      AND (p_merchant_id IS NULL OR st.merchant_id = p_merchant_id)
      AND (v_scoped_merchant_ids IS NULL OR st.merchant_id = ANY(v_scoped_merchant_ids))
    GROUP BY st.id, st.name, st.qr_code_slug, m.id, m.name
    ORDER BY approved DESC, qr_scans DESC, m.name ASC, st.name ASC
  ),
  promoter_cte AS (
    SELECT
      pr.id AS promoter_id,
      pr.full_name AS promoter_name,
      pr.cpf AS promoter_cpf,
      pr.qr_code_slug AS promoter_qr_slug,
      st.id AS store_id,
      st.name AS store_name,
      m.id AS merchant_id,
      m.name AS merchant_name,
      count(fl.id)::int AS qr_scans,
      count(fl.id) FILTER (WHERE fl.full_name IS NOT NULL AND fl.cpf IS NOT NULL)::int AS registered,
      count(fl.id) FILTER (WHERE fl.lgpd_accepted = true)::int AS lgpd_accepted,
      count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved'))::int AS approved,
      count(fl.id) FILTER (WHERE fl.decision_status = 'denied')::int AS denied,
      count(fl.id) FILTER (WHERE fl.decision_status = 'abandoned')::int AS abandoned,
      COALESCE(round(avg(fl.approved_limit) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved') AND fl.approved_limit > 0), 2), 0) AS avg_approved_limit,
      CASE
        WHEN count(fl.id) > 0 THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved')) / count(fl.id), 1)
        ELSE 0
      END AS conversion_rate_pct,
      CASE
        WHEN count(fl.id) FILTER (WHERE fl.lgpd_accepted = true) > 0
          THEN round(100.0 * count(fl.id) FILTER (WHERE fl.decision_status IN ('approved', 'pre_approved')) / count(fl.id) FILTER (WHERE fl.lgpd_accepted = true), 1)
        ELSE 0
      END AS approval_rate_pct
    FROM public.card_promoters pr
    JOIN public.card_stores st ON st.id = pr.store_id
    JOIN public.card_merchants m ON m.id = pr.merchant_id
    LEFT JOIN filtered_leads fl ON fl.promoter_id = pr.id
    WHERE pr.tenant_id = p_tenant_id
      AND pr.is_active = true
      AND st.is_active = true
      AND m.is_active = true
      AND (p_merchant_id IS NULL OR pr.merchant_id = p_merchant_id)
      AND (v_scoped_merchant_ids IS NULL OR pr.merchant_id = ANY(v_scoped_merchant_ids))
    GROUP BY pr.id, pr.full_name, pr.cpf, pr.qr_code_slug, st.id, st.name, m.id, m.name
    ORDER BY approved DESC, qr_scans DESC, pr.full_name ASC
  ),
  daily_cte AS (
    SELECT
      brt_day AS day,
      count(*)::int AS qr_scans,
      count(*) FILTER (WHERE full_name IS NOT NULL AND cpf IS NOT NULL)::int AS registered,
      count(*) FILTER (WHERE selected_product IS NOT NULL)::int AS product_selected,
      count(*) FILTER (WHERE income_bracket IS NOT NULL)::int AS income_answered,
      count(*) FILTER (WHERE lgpd_accepted = true)::int AS lgpd_accepted,
      count(*) FILTER (WHERE decision_status = 'declined_lgpd')::int AS lgpd_declined,
      count(*) FILTER (WHERE decision_status IN ('approved', 'pre_approved'))::int AS approved,
      count(*) FILTER (WHERE decision_status = 'pending')::int AS pending,
      count(*) FILTER (WHERE decision_status = 'denied')::int AS denied,
      count(*) FILTER (WHERE decision_status = 'abandoned')::int AS abandoned,
      count(*) FILTER (WHERE handoff_requested = true OR decision_status = 'handoff')::int AS handoff,
      COALESCE(round(avg(approved_limit) FILTER (WHERE decision_status IN ('approved', 'pre_approved') AND approved_limit > 0), 2), 0) AS avg_approved_limit,
      CASE
        WHEN count(*) > 0 THEN round(100.0 * count(*) FILTER (WHERE decision_status IN ('approved', 'pre_approved')) / count(*), 1)
        ELSE 0
      END AS conversion_rate_pct
    FROM filtered_leads
    GROUP BY brt_day
    ORDER BY brt_day DESC
  )
  SELECT jsonb_build_object(
    'summary', (SELECT to_jsonb(s) FROM summary_cte s),
    'dropoffs_by_step', COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM dropoff_cte d), '[]'::jsonb),
    'by_merchant', COALESCE((SELECT jsonb_agg(to_jsonb(mc)) FROM merchant_cte mc), '[]'::jsonb),
    'by_store', COALESCE((SELECT jsonb_agg(to_jsonb(sc)) FROM store_cte sc), '[]'::jsonb),
    'by_promoter', COALESCE((SELECT jsonb_agg(to_jsonb(pc)) FROM promoter_cte pc), '[]'::jsonb),
    'by_day', COALESCE((SELECT jsonb_agg(to_jsonb(dc)) FROM daily_cte dc), '[]'::jsonb),
    'is_merchant_scoped', (v_scoped_merchant_ids IS NOT NULL)
  )
  INTO v_result;

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_card_acquisition_stats(uuid, date, date, uuid, text, uuid) TO authenticated, service_role, anon;
