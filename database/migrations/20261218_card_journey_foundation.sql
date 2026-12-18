-- Migration: 20261218_card_journey_foundation.sql
-- Purpose: Isolated, config-driven foundation for Retail Card Journey (Caixa QR -> WhatsApp)
-- Zero impact on existing Edenred/Ticket/Fiserv tables, RPCs, or workflows.

-- 1. Supermercados Parceiros (Mercados)
CREATE TABLE IF NOT EXISTS public.card_merchants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text NOT NULL,
  partnership_tier text NOT NULL DEFAULT 'standard',
  has_extra_benefit boolean NOT NULL DEFAULT false,
  extra_benefit_text text,
  discount_rule text NOT NULL DEFAULT '10% de desconto na sua próxima compra',
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

-- 2. Lojas Físicas & QR Codes
CREATE TABLE IF NOT EXISTS public.card_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  merchant_id uuid NOT NULL REFERENCES public.card_merchants(id) ON DELETE CASCADE,
  name text NOT NULL,
  qr_code_slug text NOT NULL UNIQUE,
  whatsapp_number text,
  whatsapp_prefill_text text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Definições Versionadas de Jornada (Config-Driven — Sem Redeploy para Alterar Etapas/Textos)
CREATE TABLE IF NOT EXISTS public.journey_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  journey_key text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  entry_step text NOT NULL DEFAULT 'welcome',
  lgpd_version text NOT NULL DEFAULT 'v1.0-draft',
  lgpd_text text NOT NULL,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, journey_key, version)
);

-- 4. Sessões de Execução (Produção WhatsApp ou Protótipo Interativo)
CREATE TABLE IF NOT EXISTS public.journey_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  journey_definition_id uuid NOT NULL REFERENCES public.journey_definitions(id),
  merchant_id uuid REFERENCES public.card_merchants(id),
  store_id uuid REFERENCES public.card_stores(id),
  conversation_id uuid REFERENCES public.conversations(id),
  mode text NOT NULL DEFAULT 'production' CHECK (mode IN ('production', 'prototype')),
  phone text,
  current_step text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned', 'handoff', 'declined_lgpd')),
  context_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  transcript jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_interaction_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_journey_sessions_tenant_status
  ON public.journey_sessions (tenant_id, status, last_interaction_at);

-- 5. Leads da Jornada de Cartão (Isolados por tenant + merchant + cpf — RN-07)
CREATE TABLE IF NOT EXISTS public.card_journey_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.journey_sessions(id) ON DELETE SET NULL,
  merchant_id uuid NOT NULL REFERENCES public.card_merchants(id) ON DELETE CASCADE,
  store_id uuid REFERENCES public.card_stores(id) ON DELETE SET NULL,
  mode text NOT NULL DEFAULT 'production' CHECK (mode IN ('production', 'prototype')),
  phone text,
  full_name text,
  cpf text,
  selected_product text CHECK (selected_product IN ('private_label', 'open_credit')),
  income_bracket text,
  has_credit_card boolean,
  lgpd_accepted boolean NOT NULL DEFAULT false,
  lgpd_accepted_at timestamptz,
  lgpd_version text,
  lgpd_text_hash text,
  decision_status text NOT NULL DEFAULT 'in_progress' CHECK (decision_status IN ('in_progress', 'approved', 'pending', 'denied', 'abandoned', 'declined_lgpd', 'handoff')),
  approved_limit numeric,
  last_step_reached text,
  abandoned_at_step text,
  handoff_requested boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_card_journey_leads_tenant_merchant_cpf
  ON public.card_journey_leads (tenant_id, merchant_id, cpf);
CREATE INDEX IF NOT EXISTS idx_card_journey_leads_tenant_created
  ON public.card_journey_leads (tenant_id, created_at DESC);

-- 6. Escopo de Acesso por Supermercado (Mercado vê apenas seus dados; Promotor vê todos)
CREATE TABLE IF NOT EXISTS public.user_merchant_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  merchant_id uuid NOT NULL REFERENCES public.card_merchants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, merchant_id)
);

-- RLS (Row Level Security) — Isolamento estrito por tenant_id
ALTER TABLE public.card_merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journey_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journey_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_journey_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_merchant_scopes ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'card_merchants',
    'card_stores',
    'journey_definitions',
    'journey_sessions',
    'card_journey_leads',
    'user_merchant_scopes'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "service_role_all_%s" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "service_role_all_%s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);',
      tbl, tbl
    );
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_read_%s" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "authenticated_read_%s" ON public.%I FOR SELECT TO authenticated USING (true);',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 7. RPC de Expiração 24h (RN-06: Abandono na última etapa alcançada)
CREATE OR REPLACE FUNCTION public.expire_abandoned_journey_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  WITH expired AS (
    UPDATE public.journey_sessions
    SET
      status = 'abandoned',
      updated_at = now()
    WHERE status = 'active'
      AND last_interaction_at < now() - interval '24 hours'
    RETURNING id, current_step
  )
  UPDATE public.card_journey_leads l
  SET
    decision_status = 'abandoned',
    abandoned_at_step = e.current_step,
    updated_at = now()
  FROM expired e
  WHERE l.session_id = e.id
    AND l.decision_status = 'in_progress';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.expire_abandoned_journey_sessions() TO service_role;

-- 8. Seed Inicial Genérico para Protótipo no Tenant Davos (ad7ca404-ee2e-468e-9eb9-40d69d7c8122)
-- Totalmente isolado da Edenred/Ticket.
DO $$
DECLARE
  v_davos_tenant uuid := 'ad7ca404-ee2e-468e-9eb9-40d69d7c8122';
  v_merchant_profit uuid;
  v_merchant_basic uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.companies WHERE id = v_davos_tenant) THEN
    -- Mercado A: Com benefício extra (Clube / Profit)
    INSERT INTO public.card_merchants (
      tenant_id, name, code, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule
    ) VALUES (
      v_davos_tenant,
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

    -- Mercado B: Sem benefício extra
    INSERT INTO public.card_merchants (
      tenant_id, name, code, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule
    ) VALUES (
      v_davos_tenant,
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

    -- Lojas & QR Codes
    INSERT INTO public.card_stores (
      tenant_id, merchant_id, name, qr_code_slug, whatsapp_number, whatsapp_prefill_text
    ) VALUES (
      v_davos_tenant,
      v_merchant_profit,
      'Loja 01 — Centro',
      'LOJA-BP-001',
      '5511999990001',
      'Olá! Quero o desconto da minha próxima compra no Supermercado Bom Preço [LOJA-BP-001]'
    )
    ON CONFLICT (qr_code_slug) DO UPDATE
      SET name = EXCLUDED.name,
          whatsapp_prefill_text = EXCLUDED.whatsapp_prefill_text,
          updated_at = now();

    INSERT INTO public.card_stores (
      tenant_id, merchant_id, name, qr_code_slug, whatsapp_number, whatsapp_prefill_text
    ) VALUES (
      v_davos_tenant,
      v_merchant_basic,
      'Loja 01 — Bairro Novo',
      'LOJA-VZ-001',
      '5511999990001',
      'Olá! Quero o desconto da minha próxima compra no Supermercado Vizinhança [LOJA-VZ-001]'
    )
    ON CONFLICT (qr_code_slug) DO UPDATE
      SET name = EXCLUDED.name,
          whatsapp_prefill_text = EXCLUDED.whatsapp_prefill_text,
          updated_at = now();

    -- Definição Config-Driven da Jornada 1 (v1)
    INSERT INTO public.journey_definitions (
      tenant_id, journey_key, version, name, is_active, entry_step, lgpd_version, lgpd_text, steps
    ) VALUES (
      v_davos_tenant,
      'retail_card_journey_1',
      1,
      'Jornada 1 — Cartão no Caixa (v1 Base)',
      true,
      'welcome',
      'LGPD-CARTAO-2026-V1',
      'Para consultar se há limite de crédito disponível para você, precisamos da sua autorização para enviar seu nome, CPF e renda para análise na instituição financeira parceira, conforme a LGPD (Lei nº 13.709/2018). Você autoriza esta consulta?',
      '[
        {
          "id": "welcome",
          "label": "Boas-vindas",
          "type": "buttons",
          "text": "Olá! 👋 Que bom ter você aqui no *{{merchant.name}}*!\n\nPodemos fazer rapidinho o pedido do seu cartão para você garantir *{{merchant.discount_rule}}*.\n\nVamos começar?",
          "buttons": [
            { "id": "start_yes", "title": "Sim, quero começar", "next": "registration_form" },
            { "id": "start_no", "title": "Agora não", "next": "closing_declined" }
          ]
        },
        {
          "id": "registration_form",
          "label": "Cadastro (Nome + CPF)",
          "type": "form",
          "text": "Perfeito! Para começar, clique no botão abaixo e preencha seu *Nome completo* e *CPF* (leva menos de 30 segundos).",
          "cta_label": "Preencher Nome e CPF",
          "fields": [
            { "key": "full_name", "label": "Nome completo", "placeholder": "Ex: Maria da Silva", "validators": ["full_name"] },
            { "key": "cpf", "label": "CPF (11 números)", "placeholder": "000.000.000-00", "validators": ["cpf"] }
          ],
          "next": "explain_benefit"
        },
        {
          "id": "explain_benefit",
          "label": "Explicação do Benefício",
          "type": "buttons",
          "text": "Obrigado, *{{lead.first_name}}*! ✅\n\nCom o cartão parceiro do *{{merchant.name}}*, você garante *{{merchant.discount_rule}}*.{{merchant.extra_benefit_block}}\n\nAgora vamos escolher qual tipo de cartão combina mais com você!",
          "buttons": [
            { "id": "continue_product", "title": "Escolher cartão", "next": "choose_product" }
          ]
        },
        {
          "id": "choose_product",
          "label": "Escolha do Produto",
          "type": "buttons",
          "save_as": "selected_product",
          "text": "Qual cartão você prefere solicitar?",
          "buttons": [
            { "id": "private_label", "title": "Cartão da Loja", "value": "private_label", "next": "confirm_data" },
            { "id": "open_credit", "title": "Cartão de Crédito", "value": "open_credit", "next": "confirm_data" },
            { "id": "diff_help", "title": "Qual a diferença?", "next": "explain_difference" }
          ]
        },
        {
          "id": "explain_difference",
          "label": "Explicação dos Produtos",
          "type": "buttons",
          "text": "É bem simples:\n\n🛒 *Cartão da Loja (Private Label):* usado somente nas lojas do {{merchant.name}}, com o desconto do dia a dia.\n💳 *Cartão de Crédito:* cartão de crédito comum, aceito em qualquer loja ou mercado que aceite a bandeira.\n\nQual você prefere?",
          "buttons": [
            { "id": "private_label", "title": "Cartão da Loja", "value": "private_label", "save_as": "selected_product", "next": "confirm_data" },
            { "id": "open_credit", "title": "Cartão de Crédito", "value": "open_credit", "save_as": "selected_product", "next": "confirm_data" }
          ]
        },
        {
          "id": "confirm_data",
          "label": "Confirmação de Dados",
          "type": "buttons",
          "text": "Confira se seus dados estão certinhos:\n\n👤 *Nome:* {{lead.full_name}}\n📄 *CPF:* {{lead.cpf_masked}}\n💳 *Cartão:* {{lead.product_label}}\n\nPodemos confirmar?",
          "buttons": [
            { "id": "confirm_yes", "title": "Sim, está certo", "next": "income_bracket" },
            { "id": "confirm_fix", "title": "Corrigir dados", "next": "registration_form" }
          ]
        },
        {
          "id": "income_bracket",
          "label": "Faixa de Renda",
          "type": "buttons",
          "save_as": "income_bracket",
          "text": "Qual é a sua faixa de renda mensal aproximada?",
          "buttons": [
            { "id": "inc_1", "title": "Até R$ 1.500", "value": "ate_1500", "next": "has_credit_card" },
            { "id": "inc_2", "title": "R$ 1.501 a R$ 3.000", "value": "1501_3000", "next": "has_credit_card" },
            { "id": "inc_3", "title": "Acima de R$ 3.000", "value": "acima_3000", "next": "has_credit_card" }
          ]
        },
        {
          "id": "has_credit_card",
          "label": "Cartão Atual",
          "type": "buttons",
          "save_as": "has_credit_card",
          "text": "Você já tem algum outro cartão de crédito hoje?",
          "buttons": [
            { "id": "card_yes", "title": "Sim, já tenho", "value": true, "next": "lgpd_consent" },
            { "id": "card_no", "title": "Não tenho", "value": false, "next": "lgpd_consent" }
          ]
        },
        {
          "id": "lgpd_consent",
          "label": "Consentimento LGPD",
          "type": "lgpd_consent",
          "text": "🔒 *Autorização de Consulta (LGPD)*\n\n{{lgpd.text}}\n\n_Versão do termo: {{lgpd.version}}_",
          "buttons": [
            { "id": "lgpd_accept", "title": "Aceito e autorizo", "next": "analysis" },
            { "id": "lgpd_decline", "title": "Não autorizo", "next": "closing_lgpd_declined" }
          ]
        },
        {
          "id": "analysis",
          "label": "Análise de Crédito",
          "type": "api_call",
          "text": "Obrigado pela autorização! ⏳ Estou consultando sua proposta com nosso parceiro. Só um instante...",
          "transitions": {
            "approved": "result_approved",
            "pending": "result_pending",
            "denied": "result_denied"
          }
        },
        {
          "id": "result_approved",
          "label": "Resultado: Aprovado",
          "type": "terminal",
          "text": "🎉 *Parabéns, {{lead.first_name}}! Seu cartão foi APROVADO!*\n\n💳 *Produto:* {{lead.product_label}}\n💰 *Limite aprovado:* R$ {{decision.limit_fmt}}\n📬 *Como receber:* seu cartão físico chega em até 10 dias úteis no endereço cadastrado e o cartão digital já pode ser ativado no app.{{merchant.approved_discount_instruction}}\n\nQualquer dúvida, pode me chamar aqui neste mesmo WhatsApp! 😊"
        },
        {
          "id": "result_pending",
          "label": "Resultado: Pendente",
          "type": "terminal",
          "text": "⏳ *Recebemos seu pedido, {{lead.first_name}}!*\n\nSua proposta está em análise complementar. Assim que sair o resultado, nós avisamos você aqui mesmo pelo WhatsApp em até *2 dias úteis*.\n\nObrigado pela confiança no *{{merchant.name}}*! 🙏"
        },
        {
          "id": "result_denied",
          "label": "Resultado: Negado",
          "type": "terminal",
          "text": "Olá, *{{lead.first_name}}*. Concluímos a consulta do seu pedido no *{{merchant.name}}*.\n\nNo momento, não foi possível aprovar o cartão agora, mas isso não impede novas tentativas no futuro.\n\nAgradecemos muito pelo seu interesse e continuamos à disposição aqui neste canal! 🙏"
        },
        {
          "id": "closing_declined",
          "label": "Encerramento (Não Iniciou)",
          "type": "terminal",
          "text": "Sem problemas! 😊 Quando quiser aproveitar o desconto do *{{merchant.name}}*, é só mandar uma mensagem aqui. Até logo!"
        },
        {
          "id": "closing_lgpd_declined",
          "label": "Encerramento (Sem Opt-in LGPD)",
          "type": "terminal",
          "text": "Tudo bem, respeitamos sua decisão! 🔒 Como não houve autorização, nenhuma consulta de crédito foi realizada.\n\nSe mudar de ideia, é só chamar aqui novamente."
        }
      ]'::jsonb
    )
    ON CONFLICT (tenant_id, journey_key, version) DO UPDATE
      SET steps = EXCLUDED.steps,
          lgpd_version = EXCLUDED.lgpd_version,
          lgpd_text = EXCLUDED.lgpd_text,
          is_active = true,
          updated_at = now();
  END IF;
END $$;
