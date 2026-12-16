-- Migration: 20261216_sales_cockpit_approved_limit.sql
-- Purpose: Return approved_limit (Fiserv pre-approved credit limit) from get_sales_cockpit_leads
-- so human operators in the Sales Cockpit can always see the exact pre-approved amount,
-- even when limits below R$ 10.000 are hidden from the client chat.

DROP FUNCTION IF EXISTS public.get_sales_cockpit_leads(uuid, uuid, uuid, uuid, text, text);

CREATE OR REPLACE FUNCTION public.get_sales_cockpit_leads(
  p_tenant_id uuid,
  p_agent_id uuid DEFAULT NULL::uuid,
  p_campaign_id uuid DEFAULT NULL::uuid,
  p_user_id uuid DEFAULT NULL::uuid,
  p_user_role text DEFAULT 'operator'::text,
  p_stage_filter text DEFAULT 'all'::text
)
 RETURNS TABLE(
  lead_id uuid,
  conversation_id uuid,
  name text,
  cnpj text,
  phone text,
  campaign_id uuid,
  campaign_name text,
  campaign_status text,
  requested_amount numeric,
  requested_installments text,
  monthly_payment numeric,
  interest_rate numeric,
  total_contract_amount numeric,
  loan_request_id text,
  pipeline_stage text,
  assigned_operator_id uuid,
  assigned_operator text,
  conversation_status text,
  total_messages bigint,
  last_message_content text,
  last_message_time timestamp with time zone,
  messages jsonb,
  approved_limit numeric
 )
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '30s'
AS $function$
BEGIN
  RETURN QUERY
  WITH qualified_leads AS (
    SELECT DISTINCT ON (clean_phone)
      al.id AS q_lead_id,
      al.tenant_id AS q_tenant_id,
      al.campaign_id AS q_campaign_id,
      al.name AS q_name,
      al.whatsapp AS q_whatsapp,
      al.identifier AS q_cnpj,
      al.metadata AS q_metadata,
      al.created_at AS q_created_at,
      camp.id AS q_camp_id,
      camp.name::text AS q_campaign_name,
      camp.status::text AS q_campaign_status,
      regexp_replace(al.whatsapp, '\D', '', 'g') AS clean_phone
    FROM agent_leads al
    JOIN campaigns camp ON camp.id = al.campaign_id
    WHERE al.tenant_id = p_tenant_id
      AND (
          (al.metadata->>'simulation_accepted')::boolean = true
          OR (al.metadata->>'ok_agente')::boolean = true
          OR al.metadata->'accepted_proposal' IS NOT NULL
          OR (
              (
                COALESCE(al.metadata->>'fiserv_status', '') IN ('comite_approved', 'approved', 'pre_approved')
                OR (al.metadata->>'fiserv_is_approved')::boolean = true
                OR (
                  (al.metadata->>'fiserv_amount_approved') IS NOT NULL
                  AND (al.metadata->>'fiserv_amount_approved') ~ '^[0-9]+(\.[0-9]+)?$'
                  AND (al.metadata->>'fiserv_amount_approved')::numeric > 0
                )
                OR COALESCE(al.metadata->>'fiserv_external_status', '') ILIKE '%aprovado%'
              )
              AND (
                COALESCE(al.metadata->>'formalization_status', '') IN ('in_service', 'em_atendimento', 'in_progress', 'formalization')
                OR al.metadata->>'operator_assigned_at' IS NOT NULL
                OR EXISTS (
                  SELECT 1 FROM conversations c_chk
                  WHERE c_chk.tenant_id = al.tenant_id
                    AND c_chk.user_identifier IN (
                        al.whatsapp,
                        regexp_replace(al.whatsapp, '\D', '', 'g'),
                        '55' || regexp_replace(al.whatsapp, '\D', '', 'g'),
                        RIGHT(regexp_replace(al.whatsapp, '\D', '', 'g'), 11)
                    )
                    AND (c_chk.assigned_operator_id IS NOT NULL OR c_chk.status = 'human_active')
                )
              )
          )
      )
      AND COALESCE(al.metadata->>'fiserv_status', '') NOT IN ('denied', 'lost', 'cancelled', 'fails_to_process', 'rejected')
      AND (
          COALESCE(al.metadata->>'fiserv_status', '') IN ('comite_approved', 'approved', 'pre_approved', 'in_quoting')
          OR (
            (al.metadata->>'fiserv_amount_approved') IS NOT NULL
            AND (al.metadata->>'fiserv_amount_approved') ~ '^[0-9]+(\.[0-9]+)?$'
            AND (al.metadata->>'fiserv_amount_approved')::numeric > 0
          )
          OR COALESCE(al.metadata->>'fiserv_external_status', '') ILIKE '%aprovado%'
          OR COALESCE((al.metadata->>'fiserv_is_approved')::boolean, true) IS NOT FALSE
      )
      AND al.metadata->>'lost_reason' IS NULL
      AND al.metadata->>'refusal_reason' IS NULL
      AND COALESCE(al.metadata->>'formalization_status', '') != 'lost'
      AND COALESCE(al.metadata->>'fiserv_external_status', '') NOT ILIKE '%não conseguimos%'
      AND COALESCE(al.metadata->>'fiserv_external_status', '') NOT ILIKE '%nao conseguimos%'
      AND COALESCE(al.metadata->>'fiserv_external_status', '') NOT ILIKE '%reprovad%'
      AND camp.tenant_id = p_tenant_id
      AND camp.status IN ('active', 'completed')
      AND (p_agent_id IS NULL OR camp.agent_id = p_agent_id)
      AND (p_campaign_id IS NULL OR camp.id = p_campaign_id)
    ORDER BY clean_phone, al.created_at DESC
  )
  SELECT
    ql.q_lead_id AS lead_id,
    conv.id AS conversation_id,
    COALESCE(ql.q_name, conv.user_name, 'Cliente')::text AS name,
    ql.q_cnpj::text AS cnpj,
    ql.q_whatsapp::text AS phone,
    ql.q_camp_id AS campaign_id,
    ql.q_campaign_name AS campaign_name,
    ql.q_campaign_status AS campaign_status,
    COALESCE(
        (ql.q_metadata->'accepted_proposal'->>'amount')::numeric,
        (ql.q_metadata->'simulation_data'->>'amount')::numeric,
        (ql.q_metadata->>'requested_amount')::numeric,
        0
    ) AS requested_amount,
    COALESCE(
        ql.q_metadata->'accepted_proposal'->>'installments',
        ql.q_metadata->'simulation_data'->>'installments',
        ql.q_metadata->>'requested_installments',
        '24'
    )::text AS requested_installments,
    COALESCE(
        (ql.q_metadata->'accepted_proposal'->>'installment_value')::numeric,
        (ql.q_metadata->'simulation_data'->>'installment_value')::numeric,
        0
    ) AS monthly_payment,
    COALESCE(
        (ql.q_metadata->'accepted_proposal'->>'monthly_interest')::numeric,
        (ql.q_metadata->'simulation_data'->>'monthly_interest')::numeric,
        2.52
    ) AS interest_rate,
    COALESCE(
        (ql.q_metadata->'accepted_proposal'->>'total_debt')::numeric,
        (ql.q_metadata->'simulation_data'->>'total_debt')::numeric,
        0
    ) AS total_contract_amount,
    (ql.q_metadata->>'loan_request_id')::text AS loan_request_id,
    COALESCE(
        conv.metadata->>'pipeline_stage',
        ql.q_metadata->>'pipeline_stage',
        CASE
            WHEN conv.assigned_operator_id IS NOT NULL OR conv.status = 'human_active' THEN 'in_contact'
            ELSE 'pending_contact'
        END
    )::text AS pipeline_stage,
    COALESCE(conv.assigned_operator_id, (ql.q_metadata->>'operator_id')::uuid) AS assigned_operator_id,
    COALESCE(
        u.full_name,
        conv.metadata->>'operator_name',
        ql.q_metadata->>'operator_name',
        ql.q_metadata->>'assigned_operator'
    )::text AS assigned_operator,
    conv.status::text AS conversation_status,
    COALESCE(msg_stats.total_messages, 0)::bigint AS total_messages,
    msg_stats.last_message_content::text AS last_message_content,
    COALESCE(conv.last_message_at, ql.q_created_at) AS last_message_time,
    COALESCE(msg_stats.messages_agg, '[]'::jsonb) AS messages,
    COALESCE(
      CASE
        WHEN (ql.q_metadata->>'fiserv_amount_approved') ~ '^[0-9]+(\.[0-9]+)?$'
         AND (ql.q_metadata->>'fiserv_amount_approved')::numeric > 0
        THEN (ql.q_metadata->>'fiserv_amount_approved')::numeric
      END,
      CASE
        WHEN (ql.q_metadata->'fiserv_offer_data'->>'amount') ~ '^[0-9]+(\.[0-9]+)?$'
         AND (ql.q_metadata->'fiserv_offer_data'->>'amount')::numeric > 0
        THEN (ql.q_metadata->'fiserv_offer_data'->>'amount')::numeric
      END,
      CASE
        WHEN (ql.q_metadata->'fiserv_offer_data'->>'SomaPrincipal') ~ '^[0-9]+(\.[0-9]+)?$'
         AND (ql.q_metadata->'fiserv_offer_data'->>'SomaPrincipal')::numeric > 0
        THEN (ql.q_metadata->'fiserv_offer_data'->>'SomaPrincipal')::numeric
      END,
      0
    )::numeric AS approved_limit
  FROM qualified_leads ql
  LEFT JOIN LATERAL (
    SELECT
      c.id,
      c.status,
      c.assigned_operator_id,
      c.metadata,
      c.last_message_at,
      c.created_at,
      c.user_identifier,
      c.user_name
    FROM conversations c
    WHERE c.tenant_id = ql.q_tenant_id
      AND c.user_identifier IN (
          ql.q_whatsapp,
          ql.clean_phone,
          '55' || ql.clean_phone,
          RIGHT(ql.clean_phone, 11),
          '55' || RIGHT(ql.clean_phone, 11)
      )
    ORDER BY
      CASE WHEN c.campaign_id = ql.q_camp_id THEN 1 ELSE 2 END,
      CASE WHEN c.status = 'human_active' THEN 1 WHEN c.status = 'ai_active' THEN 2 ELSE 3 END,
      c.last_message_at DESC NULLS LAST,
      c.created_at DESC
    LIMIT 1
  ) conv ON true
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*)::bigint AS total_messages,
      (ARRAY_AGG(m_sub.content ORDER BY m_sub.created_at DESC))[1] AS last_message_content,
      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', m_sub.id,
            'conversation_id', m_sub.conversation_id,
            'tenant_id', m_sub.tenant_id,
            'content', m_sub.content,
            'direction', m_sub.direction,
            'sender_type', m_sub.sender_type,
            'sender_name', m_sub.sender_name,
            'message_type', m_sub.message_type,
            'status', m_sub.status,
            'audio_url', m_sub.audio_url,
            'created_at', m_sub.created_at
          ) ORDER BY m_sub.created_at ASC
        ),
        '[]'::jsonb
      ) AS messages_agg
    FROM (
      SELECT
        m_inner.id,
        m_inner.conversation_id,
        m_inner.tenant_id,
        m_inner.content,
        m_inner.direction,
        m_inner.sender_type,
        m_inner.sender_name,
        m_inner.message_type,
        m_inner.status,
        m_inner.audio_url,
        m_inner.created_at
      FROM messages m_inner
      WHERE m_inner.conversation_id = conv.id
      ORDER BY m_inner.created_at DESC
      LIMIT 100
    ) m_sub
  ) msg_stats ON conv.id IS NOT NULL
  LEFT JOIN users u ON u.id = COALESCE(conv.assigned_operator_id, (ql.q_metadata->>'operator_id')::uuid)
  WHERE
    (
        p_user_role IN ('super_admin', 'admin', 'tenant_admin', 'administrador')
        OR (
            (conv.assigned_operator_id IS NULL AND COALESCE(conv.metadata->>'pipeline_stage', ql.q_metadata->>'pipeline_stage', 'pending_contact') = 'pending_contact')
            OR conv.assigned_operator_id = p_user_id
            OR (ql.q_metadata->>'operator_id')::uuid = p_user_id
        )
    )
    AND (
        p_stage_filter = 'all'
        OR COALESCE(
            conv.metadata->>'pipeline_stage',
            ql.q_metadata->>'pipeline_stage',
            CASE WHEN conv.assigned_operator_id IS NOT NULL OR conv.status = 'human_active' THEN 'in_contact' ELSE 'pending_contact' END
        ) = p_stage_filter
    )
  ORDER BY last_message_time DESC;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_sales_cockpit_leads(uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role, anon;
