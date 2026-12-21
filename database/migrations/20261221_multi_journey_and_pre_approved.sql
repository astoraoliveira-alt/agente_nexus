-- Migration: 20261221_multi_journey_and_pre_approved.sql
-- Purpose:
--   1. Allow 'pre_approved' in card_journey_leads.decision_status
--   2. Update Afinz Jornada 1 (retail_card_journey_1) with:
--      - Enriched explanation covering Descontos + Sobre o Cartão + A Oferta
--      - Simplified fast-track branch for pre_approved customers (skips income & existing card)
--      - Clean support for multiple journeys per tenant (Jornada 1, Jornada 2, ...)
-- Zero impact on Edenred/Ticket/Fiserv.

-- 1. Expand decision_status CHECK constraint to include 'pre_approved'
ALTER TABLE public.card_journey_leads
  DROP CONSTRAINT IF EXISTS card_journey_leads_decision_status_check;

ALTER TABLE public.card_journey_leads
  ADD CONSTRAINT card_journey_leads_decision_status_check
  CHECK (decision_status IN ('in_progress', 'approved', 'pre_approved', 'pending', 'denied', 'abandoned', 'declined_lgpd', 'handoff'));

-- 2. Update Afinz Jornada 1 definition with enriched explanation + simplified pre_approved fast-track
UPDATE public.journey_definitions
SET
  name = 'Jornada 1 — Cartão no Caixa (Padrão + Pré-Aprovado)',
  steps = '[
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
      "text": "Perfeito! Para começar e consultar sua oferta, clique no botão abaixo e preencha seu *Nome completo* e *CPF* (leva menos de 30 segundos).",
      "cta_label": "Preencher Nome e CPF",
      "fields": [
        { "key": "full_name", "label": "Nome completo", "placeholder": "Ex: Maria da Silva", "validators": ["full_name"] },
        { "key": "cpf", "label": "CPF (11 números)", "placeholder": "000.000.000-00", "validators": ["cpf"] }
      ],
      "next": "explain_benefit",
      "pre_approved_next": "pre_approved_offer"
    },
    {
      "id": "pre_approved_offer",
      "label": "Pré-Aprovado: Descontos, Cartão e Oferta",
      "type": "buttons",
      "text": "🎉 *Ótima notícia, {{lead.first_name}}! Você já tem crédito PRÉ-APROVADO!*\n\nVeja tudo o que está liberado para você:\n\n💰 *Sua oferta:* limite pré-aprovado de até *R$ {{decision.limit_fmt}}*, com liberação rápida e sem burocracia.\n🏷️ *Seus descontos:* *{{merchant.discount_rule}}* no *{{merchant.name}}*.{{merchant.extra_benefit_block}}\n💳 *Sobre o cartão:* você escolhe entre o *Cartão da Loja* (uso exclusivo no supermercado) ou *Cartão de Crédito* (aceito em qualquer lugar), com fatura fácil por Pix, boleto ou app.\n\nComo você já está pré-aprovado, só falta escolher seu cartão e confirmar!",
      "buttons": [
        { "id": "pre_choose_store", "title": "Cartão da Loja", "value": "private_label", "save_as": "selected_product", "next": "pre_approved_lgpd" },
        { "id": "pre_choose_open", "title": "Cartão de Crédito", "value": "open_credit", "save_as": "selected_product", "next": "pre_approved_lgpd" },
        { "id": "pre_diff", "title": "Qual a diferença?", "next": "pre_approved_difference" }
      ]
    },
    {
      "id": "pre_approved_difference",
      "label": "Pré-Aprovado: Diferença dos Cartões",
      "type": "buttons",
      "text": "É bem simples:\n\n🛒 *Cartão da Loja (Private Label):* usado nas lojas do *{{merchant.name}}*, com o desconto especial do dia a dia.\n💳 *Cartão de Crédito:* cartão bandeirado aceito em qualquer loja, farmácia ou mercado.\n\nOs dois já estão pré-aprovados para você com limite de até *R$ {{decision.limit_fmt}}*. Qual prefere?",
      "buttons": [
        { "id": "pre_choose_store", "title": "Cartão da Loja", "value": "private_label", "save_as": "selected_product", "next": "pre_approved_lgpd" },
        { "id": "pre_choose_open", "title": "Cartão de Crédito", "value": "open_credit", "save_as": "selected_product", "next": "pre_approved_lgpd" }
      ]
    },
    {
      "id": "pre_approved_lgpd",
      "label": "Pré-Aprovado: Confirmação e LGPD",
      "type": "lgpd_consent",
      "text": "Perfeito, *{{lead.first_name}}*! Confira sua oferta pré-aprovada:\n\n👤 *Nome:* {{lead.full_name}}\n📄 *CPF:* {{lead.cpf_masked}}\n💳 *Cartão:* {{lead.product_label}}\n💰 *Limite pré-aprovado:* até R$ {{decision.limit_fmt}}\n\n🔒 *Autorização LGPD:* {{lgpd.text}}\n_Versão do termo: {{lgpd.version}}_",
      "buttons": [
        { "id": "lgpd_accept", "title": "Aceito e ativar oferta", "next": "analysis" },
        { "id": "lgpd_decline", "title": "Não autorizo", "next": "closing_lgpd_declined" }
      ]
    },
    {
      "id": "explain_benefit",
      "label": "Explicação: Descontos, Cartão e Oferta",
      "type": "buttons",
      "text": "Obrigado, *{{lead.first_name}}*! ✅\n\nVeja como funciona sua oferta no *{{merchant.name}}*:\n\n🏷️ *Seus descontos:* *{{merchant.discount_rule}}*.{{merchant.extra_benefit_block}}\n💳 *Sobre o cartão:* você pode escolher o *Cartão da Loja* (uso no supermercado) ou o *Cartão de Crédito* (aceito em qualquer estabelecimento), com pagamento prático via Pix, boleto ou app.\n✨ *A oferta:* fazemos uma análise rápida aqui mesmo pelo WhatsApp, sem fila e sem papelada.\n\nVamos escolher qual cartão combina mais com você?",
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
      "label": "Análise / Efetivação",
      "type": "api_call",
      "text": "Obrigado pela autorização! ⏳ Estou finalizando a verificação da sua proposta. Só um instante...",
      "transitions": {
        "approved": "result_approved",
        "pre_approved": "result_pre_approved",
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
      "id": "result_pre_approved",
      "label": "Resultado: Pré-Aprovado Confirmado",
      "type": "terminal",
      "text": "🎉 *Tudo certo, {{lead.first_name}}! Sua oferta PRÉ-APROVADA foi confirmada!*\n\n💳 *Cartão escolhido:* {{lead.product_label}}\n💰 *Limite liberado:* R$ {{decision.limit_fmt}}\n📬 *Próximo passo:* seu cartão digital já será liberado no app e o cartão físico chega em até 10 dias úteis.{{merchant.approved_discount_instruction}}\n\nQualquer dúvida, pode me chamar aqui neste mesmo WhatsApp! 😊"
    },
    {
      "id": "result_denied",
      "label": "Resultado: Recusado",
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
  ]'::jsonb,
  updated_at = now()
WHERE journey_key = 'retail_card_journey_1';
