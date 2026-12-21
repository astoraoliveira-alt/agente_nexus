-- Migration: 20261221_card_types_and_hirota_default.sql
-- Purpose:
--   1. Add configurable card_types JSONB on journey_definitions (default: ["open_credit"] = Cartão de Crédito)
--   2. Add is_default flag on card_merchants
--   3. Configure exactly 2 active supermarkets on Afinz: Hirota (default) and Supermercado Bom Preço

ALTER TABLE public.journey_definitions
  ADD COLUMN IF NOT EXISTS card_types jsonb NOT NULL DEFAULT '["open_credit"]'::jsonb;

ALTER TABLE public.card_merchants
  ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

-- Set default card_types = ["open_credit"] on Jornada 1
UPDATE public.journey_definitions
SET
  card_types = '["open_credit"]'::jsonb,
  updated_at = now()
WHERE journey_key = 'retail_card_journey_1';

DO $$
DECLARE
  v_afinz_id uuid;
  v_hirota_id uuid;
BEGIN
  SELECT id INTO v_afinz_id
  FROM public.companies
  WHERE slug = 'afinz-cartao'
  LIMIT 1;

  IF v_afinz_id IS NOT NULL THEN
    -- Desativa mercados antigos de exemplo além do Bom Preço
    UPDATE public.card_merchants
    SET is_active = false, is_default = false, updated_at = now()
    WHERE tenant_id = v_afinz_id
      AND code NOT IN ('HIROTA', 'BOM-PRECO');

    UPDATE public.card_stores
    SET is_active = false, updated_at = now()
    WHERE tenant_id = v_afinz_id
      AND merchant_id IN (
        SELECT id FROM public.card_merchants
        WHERE tenant_id = v_afinz_id AND is_active = false
      );

    -- Garante Hirota como Supermercado Padrão (is_default = true, com benefício Clube Hirota)
    INSERT INTO public.card_merchants (
      tenant_id, name, code, cnpj, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule, is_active, is_default
    ) VALUES (
      v_afinz_id,
      'Hirota',
      'HIROTA',
      '61150751000105',
      'profit',
      true,
      'Além disso, clientes do Clube Hirota ganham 5% de desconto extra toda quarta-feira no caixa!',
      '10% de desconto na sua próxima compra (até R$ 50,00)',
      true,
      true
    )
    ON CONFLICT (tenant_id, code) DO UPDATE
      SET name = EXCLUDED.name,
          cnpj = EXCLUDED.cnpj,
          has_extra_benefit = EXCLUDED.has_extra_benefit,
          extra_benefit_text = EXCLUDED.extra_benefit_text,
          discount_rule = EXCLUDED.discount_rule,
          is_active = true,
          is_default = true,
          updated_at = now()
    RETURNING id INTO v_hirota_id;

    -- Loja principal do Hirota
    INSERT INTO public.card_stores (
      tenant_id, merchant_id, name, cnpj, qr_code_slug, whatsapp_number, whatsapp_prefill_text, is_active
    ) VALUES (
      v_afinz_id,
      v_hirota_id,
      'Loja 01 — Paulista',
      '61150751000105',
      'AFZ-HRT-001',
      '5511999990001',
      'Olá! Quero o desconto da minha próxima compra no Hirota [AFZ-HRT-001]',
      true
    )
    ON CONFLICT (qr_code_slug) DO UPDATE
      SET merchant_id = EXCLUDED.merchant_id,
          name = EXCLUDED.name,
          cnpj = EXCLUDED.cnpj,
          whatsapp_prefill_text = EXCLUDED.whatsapp_prefill_text,
          is_active = true,
          updated_at = now();

    -- Mantém Supermercado Bom Preço como 2º supermercado (sem benefício extra para facilitar comparação)
    UPDATE public.card_merchants
    SET
      is_active = true,
      is_default = false,
      has_extra_benefit = false,
      extra_benefit_text = NULL,
      updated_at = now()
    WHERE tenant_id = v_afinz_id
      AND code = 'BOM-PRECO';

    -- Atualiza loja default do agente Afinz para o Hirota
    UPDATE public.agents
    SET integration_config = COALESCE(integration_config, '{}'::jsonb) || jsonb_build_object('default_store_slug', 'AFZ-HRT-001')
    WHERE tenant_id = v_afinz_id
      AND integration_config->>'engine_mode' = 'journey_engine';
  END IF;
END $$;
