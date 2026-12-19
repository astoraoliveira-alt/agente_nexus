-- Migration: 20261218_journey_ai_faq_config.sql
-- Purpose: Add ai_config JSONB to journey_definitions for hybrid AI side-question answering
-- (OpenAI + Gemini keys, auto routing, and editable FAQ knowledge base — zero deploy).

ALTER TABLE public.journey_definitions
  ADD COLUMN IF NOT EXISTS ai_config jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Seed default FAQ knowledge base on Afinz journey (keys left empty for admin to fill in UI)
UPDATE public.journey_definitions
SET ai_config = COALESCE(ai_config, '{}'::jsonb) || jsonb_build_object(
  'enabled', true,
  'routing_strategy', 'auto',
  'openai_model', 'gpt-4o-mini',
  'gemini_model', 'gemini-2.0-flash',
  'knowledge_base', COALESCE(
    NULLIF(ai_config->>'knowledge_base', ''),
    E'- Anuidade: consulte as condições exibidas na aprovação; o Cartão da Loja tem condições especiais para uso no supermercado.\n- Onde usar: o Cartão da Loja (Private Label) é aceito nas lojas do supermercado parceiro; o Cartão de Crédito é aceito em qualquer estabelecimento que aceite a bandeira.\n- Prazo de entrega: após aprovado, o cartão físico chega em até 10 dias úteis no endereço cadastrado e o cartão virtual pode ser ativado no app.\n- Segurança e LGPD: seus dados são usados apenas para análise de crédito mediante sua autorização expressa.\n- Restrição no nome: toda proposta passa por análise individual; você pode prosseguir normalmente para verificarmos se há oferta disponível.\n- Dúvidas complexas ou problemas: você pode pedir para falar com um atendente humano a qualquer momento.'
  )
)
WHERE journey_key = 'retail_card_journey_1';
