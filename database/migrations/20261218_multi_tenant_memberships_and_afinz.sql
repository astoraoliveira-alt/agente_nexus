-- Migration: 20261218_multi_tenant_memberships_and_afinz.sql
-- Purpose:
--   1. Enable N:N user-to-company access (public.user_company_memberships) with safe backfill from public.users.tenant_id
--   2. Create official Afinz tenant (product_profile = 'retail_card') isolated from Edenred/Ticket
--   3. Seed prototype merchants, stores, and Jornada 1 v1 under the Afinz tenant

-- 1. Tabela N:N de acesso multi-empresa por usuário
CREATE TABLE IF NOT EXISTS public.user_company_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, tenant_id)
);

CREATE INDEX IF NOT EXISTS idx_user_company_memberships_user
  ON public.user_company_memberships (user_id);
CREATE INDEX IF NOT EXISTS idx_user_company_memberships_tenant
  ON public.user_company_memberships (tenant_id);

ALTER TABLE public.user_company_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_user_company_memberships" ON public.user_company_memberships;
CREATE POLICY "service_role_all_user_company_memberships"
  ON public.user_company_memberships
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "authenticated_all_user_company_memberships" ON public.user_company_memberships;
CREATE POLICY "authenticated_all_user_company_memberships"
  ON public.user_company_memberships
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- Backfill seguro de todos os usuários atuais (mantém 100% do acesso atual sem quebra)
INSERT INTO public.user_company_memberships (user_id, tenant_id, profile_id)
SELECT u.id, u.tenant_id, u.profile_id
FROM public.users u
WHERE u.tenant_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = u.tenant_id)
ON CONFLICT (user_id, tenant_id) DO NOTHING;

-- 2. Criar empresa oficial Afinz (totalmente isolada da Edenred) e popular Jornada 1 nela
DO $$
DECLARE
  v_afinz_id uuid;
  v_davos_id uuid := 'ad7ca404-ee2e-468e-9eb9-40d69d7c8122';
  v_merchant_profit uuid;
  v_merchant_basic uuid;
  v_steps jsonb;
  v_lgpd_version text;
  v_lgpd_text text;
BEGIN
  SELECT id INTO v_afinz_id
  FROM public.companies
  WHERE slug = 'afinz-cartao' OR lower(name) = 'afinz'
  LIMIT 1;

  IF v_afinz_id IS NULL THEN
    INSERT INTO public.companies (
      name,
      slug,
      status,
      plan_tier,
      brand_color,
      plan_details
    ) VALUES (
      'Afinz',
      'afinz-cartao',
      'active',
      'plan-enterprise-flex',
      '#0f766e',
      jsonb_build_object(
        'product_profile', 'retail_card',
        'enabled_modules', jsonb_build_array('dashboard', 'conversations', 'handoff', 'card_prototype')
      )
    )
    RETURNING id INTO v_afinz_id;
  ELSE
    UPDATE public.companies
    SET
      slug = 'afinz-cartao',
      brand_color = COALESCE(brand_color, '#0f766e'),
      plan_details = COALESCE(plan_details, '{}'::jsonb) || jsonb_build_object(
        'product_profile', 'retail_card',
        'enabled_modules', jsonb_build_array('dashboard', 'conversations', 'handoff', 'card_prototype')
      ),
      updated_at = now()
    WHERE id = v_afinz_id;
  END IF;

  -- Seed dos 2 supermercados de demonstração na empresa Afinz
  INSERT INTO public.card_merchants (
    tenant_id, name, code, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule
  ) VALUES (
    v_afinz_id,
    'Supermercado Bom Preço',
    'BOM-PRECO',
    'profit',
    true,
    'Além disso, por fazer parte da parceria Clube Bom Preço, você também ganha 5% de desconto extra toda quarta-feira no caixa!',
    '10% de desconto na sua próxima compra (até R$ 50,00)'
  )
  ON CONFLICT (tenant_id, code) DO UPDATE
    SET name = EXCLUDED.name,
        has_extra_benefit = EXCLUDED.has_extra_benefit,
        extra_benefit_text = EXCLUDED.extra_benefit_text,
        discount_rule = EXCLUDED.discount_rule,
        updated_at = now()
  RETURNING id INTO v_merchant_profit;

  INSERT INTO public.card_merchants (
    tenant_id, name, code, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule
  ) VALUES (
    v_afinz_id,
    'Supermercado Vizinhança',
    'VIZINHANCA',
    'standard',
    false,
    NULL,
    '10% de desconto na sua próxima compra (até R$ 50,00)'
  )
  ON CONFLICT (tenant_id, code) DO UPDATE
    SET name = EXCLUDED.name,
        has_extra_benefit = EXCLUDED.has_extra_benefit,
        extra_benefit_text = EXCLUDED.extra_benefit_text,
        discount_rule = EXCLUDED.discount_rule,
        updated_at = now()
  RETURNING id INTO v_merchant_basic;

  -- Lojas & QR Codes da Afinz
  INSERT INTO public.card_stores (
    tenant_id, merchant_id, name, qr_code_slug, whatsapp_number, whatsapp_prefill_text
  ) VALUES (
    v_afinz_id,
    v_merchant_profit,
    'Loja 01 — Centro',
    'AFZ-BP-001',
    '5511999990001',
    'Olá! Quero o desconto da minha próxima compra no Supermercado Bom Preço [AFZ-BP-001]'
  )
  ON CONFLICT (qr_code_slug) DO UPDATE
    SET merchant_id = EXCLUDED.merchant_id,
        tenant_id = EXCLUDED.tenant_id,
        name = EXCLUDED.name,
        whatsapp_prefill_text = EXCLUDED.whatsapp_prefill_text,
        updated_at = now();

  INSERT INTO public.card_stores (
    tenant_id, merchant_id, name, qr_code_slug, whatsapp_number, whatsapp_prefill_text
  ) VALUES (
    v_afinz_id,
    v_merchant_basic,
    'Loja 01 — Bairro Novo',
    'AFZ-VZ-001',
    '5511999990001',
    'Olá! Quero o desconto da minha próxima compra no Supermercado Vizinhança [AFZ-VZ-001]'
  )
  ON CONFLICT (qr_code_slug) DO UPDATE
    SET merchant_id = EXCLUDED.merchant_id,
        tenant_id = EXCLUDED.tenant_id,
        name = EXCLUDED.name,
        whatsapp_prefill_text = EXCLUDED.whatsapp_prefill_text,
        updated_at = now();

  -- Clonar definição ativa da Jornada 1 para o tenant Afinz
  SELECT steps, lgpd_version, lgpd_text
  INTO v_steps, v_lgpd_version, v_lgpd_text
  FROM public.journey_definitions
  WHERE tenant_id = v_davos_id
    AND journey_key = 'retail_card_journey_1'
  ORDER BY version DESC
  LIMIT 1;

  IF v_steps IS NOT NULL THEN
    INSERT INTO public.journey_definitions (
      tenant_id, journey_key, version, name, is_active, entry_step, lgpd_version, lgpd_text, steps
    ) VALUES (
      v_afinz_id,
      'retail_card_journey_1',
      1,
      'Jornada 1 — Cartão no Caixa (Afinz v1)',
      true,
      'welcome',
      v_lgpd_version,
      v_lgpd_text,
      v_steps
    )
    ON CONFLICT (tenant_id, journey_key, version) DO UPDATE
      SET steps = EXCLUDED.steps,
          lgpd_version = EXCLUDED.lgpd_version,
          lgpd_text = EXCLUDED.lgpd_text,
          is_active = true,
          updated_at = now();
  END IF;
END $$;
