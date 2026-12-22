-- ============================================================================
-- Migration: 20261222_cleanup_and_rename_journeys.sql
-- Purpose:
--   1. Deactivate legacy retail_card_journey_1 (preserving historical sessions).
--   2. Rename active journeys to clean parallel names without "Pré-Aprovados":
--      - "Jornada 1 — Hirota" (retail_card_journey_hirota_organic)
--      - "Jornada 2 — Bem Barato" (retail_card_journey_2_fast)
-- Strictly scoped to Afinz tenant (ae4baaca-1e6e-486b-a878-2a42a4b27e88).
-- ============================================================================

DO $$
DECLARE
  v_afinz_id uuid := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
BEGIN
  -- 1. Deactivate legacy Journey 1 (keeps FK integrity on old sessions)
  UPDATE public.journey_definitions
  SET is_active = false,
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_1';

  -- 2. Rename Hirota journey -> Jornada 1 — Hirota
  UPDATE public.journey_definitions
  SET name = 'Jornada 1 — Hirota',
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_hirota_organic';

  -- 3. Rename Bem Barato journey -> Jornada 2 — Bem Barato
  UPDATE public.journey_definitions
  SET name = 'Jornada 2 — Bem Barato',
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_2_fast';
END $$;
