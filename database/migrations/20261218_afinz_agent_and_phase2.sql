-- Migration: 20261218_afinz_agent_and_phase2.sql
-- Purpose:
--   1. Seed dedicated Afinz agent configured for Meta Cloud API + journey_engine mode
--   2. Add lookup indexes on journey_sessions for fast webhook resolution by (tenant_id, phone, status)
--   Zero impact on Edenred/Ticket/Fiserv agents or tables.

CREATE INDEX IF NOT EXISTS idx_journey_sessions_tenant_phone_active
  ON public.journey_sessions (tenant_id, phone, status, last_interaction_at DESC);

CREATE INDEX IF NOT EXISTS idx_card_journey_leads_tenant_phone
  ON public.card_journey_leads (tenant_id, phone, created_at DESC);

DO $$
DECLARE
  v_afinz_id uuid;
BEGIN
  SELECT id INTO v_afinz_id
  FROM public.companies
  WHERE slug = 'afinz-cartao'
  LIMIT 1;

  IF v_afinz_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.agents
      WHERE tenant_id = v_afinz_id
        AND integration_config->>'engine_mode' = 'journey_engine'
    ) THEN
      INSERT INTO public.agents (
        tenant_id,
        name,
        status,
        type,
        whatsapp_provider,
        meta_verify_token,
        integration_config
      ) VALUES (
        v_afinz_id,
        'Assistente Cartão Afinz (Jornada 1)',
        'active',
        'conversational',
        'meta',
        'davos_afinz_meta_verify_2026',
        jsonb_build_object(
          'engine_mode', 'journey_engine',
          'journey_key', 'retail_card_journey_1',
          'promoter_connector', 'mock',
          'default_store_slug', 'AFZ-BP-001',
          'meta_flow_id_registration', ''
        )
      );
    END IF;
  END IF;
END $$;
