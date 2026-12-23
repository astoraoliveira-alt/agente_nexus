-- ============================================================================
-- Migration: 20261223_hirota_step9_part1_supermarket_examples.sql
-- Purpose:
--   Make explain_step9_part1 in "Jornada 1 — Hirota" much more concrete and
--   supermarket-focused (specific everyday grocery items & discounts), keeping
--   Você Bem (pharmacy/health) as a concise bonus line.
-- Strictly scoped to Jornada 1 — Hirota (Afinz).
-- ============================================================================

DO $$
DECLARE
  v_afinz_id uuid := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
  v_steps jsonb;
  v_new_steps jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_new_text text :=
    E'Ótimo, {{lead.first_name}}! Olha exemplos reais de como você economiza nas suas compras no *{{merchant.name}}* 👇\n\n'
    || E'🛒 *Na sua próxima compra:* *{{merchant.discount_rule}}* direto no caixa\n'
    || E'🥩 *Açougue e Frios:* até *15% OFF* em cortes e itens selecionados da semana (ex.: contrafilé, peito de frango e queijos)\n'
    || E'🥬 *Hortifruti e Padaria:* até *20% OFF* em frutas, legumes, pães frescos e rotisseria\n'
    || E'☕ *Mercearia do mês:* preços exclusivos em essenciais como arroz 5kg, café, azeite, leite e produtos de limpeza — além de parcelamento facilitado no *{{merchant.name}}*\n'
    || E'🎁 *Bônus extra:* descontos em farmácia (até 70% em genéricos) e saúde para toda a família, sem custo de adesão\n\n'
    || E'Esses descontos nas suas compras fazem sentido para a sua rotina?';
BEGIN
  SELECT steps INTO v_steps
  FROM public.journey_definitions
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_hirota_organic'
  LIMIT 1;

  IF v_steps IS NULL THEN
    RETURN;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(v_steps)
  LOOP
    IF v_elem->>'id' = 'explain_step9_part1' THEN
      v_elem := jsonb_set(v_elem, '{text}', to_jsonb(v_new_text));
    END IF;
    v_new_steps := v_new_steps || jsonb_build_array(v_elem);
  END LOOP;

  UPDATE public.journey_definitions
  SET steps = v_new_steps,
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_hirota_organic';
END $$;
