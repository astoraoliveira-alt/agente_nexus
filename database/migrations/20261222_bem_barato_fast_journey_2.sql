-- ============================================================================
-- Migration: 20261222_bem_barato_fast_journey_2.sql
-- Purpose:
--   1. Add complementary registration columns to public.card_journey_leads
--      (email, address, due_day, insurance_accepted, document_received, temp_password_issued).
--   2. Create "Jornada 2 — Jornada Rápida no WhatsApp (Bem Barato)" faithfully
--      implementing the 5-page spec:
--      - Common Steps 1–4 (QR with promoter attribution, product presentation +
--        "Quero meu cartão" / "Tenho dúvidas", Name+CPF form, Afinz classification)
--      - Journey A (Pre-approved): Steps 5–10 (complementary form with Address,
--        Email, Due Day, LGPD, Annual Fee, Contract, optional Credit Insurance;
--        RG/CNH document capture; Afinz registration + temp password; exact PDF
--        onboarding message with virtual card + 7 business days physical card)
--      - Journey B (Denied): Step 14 (exact PDF 30-day retry message)
--      - Journey C (Unknown): Step 15 (real-time credit engine check -> Journey A or B)
--   3. Bind Bem Barato (default_journey_id) to Jornada 2.
-- Zero impact on Edenred/Ticket/Fiserv or Hirota's organic journey.
-- ============================================================================

-- 1. Complementary columns on card_journey_leads
ALTER TABLE public.card_journey_leads
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS due_day text,
  ADD COLUMN IF NOT EXISTS insurance_accepted boolean,
  ADD COLUMN IF NOT EXISTS document_received boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS temp_password_issued boolean DEFAULT false;

-- 2. Create Jornada 2 (Bem Barato) and bind to Bem Barato merchant
DO $$
DECLARE
  v_afinz_id uuid := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
  v_bem_barato_id uuid;
  v_ai_config jsonb;
  v_j2_id uuid;
  v_j2_steps jsonb;
BEGIN
  SELECT id INTO v_bem_barato_id
  FROM public.card_merchants
  WHERE tenant_id = v_afinz_id
    AND (code = 'BEM-BARATO' OR name ILIKE '%Bem Barato%')
  LIMIT 1;

  SELECT ai_config INTO v_ai_config
  FROM public.journey_definitions
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_1'
  LIMIT 1;

  v_j2_steps := jsonb_build_array(
    -- Etapa 2: Apresentação do produto
    jsonb_build_object(
      'id', 'welcome',
      'label', '2. Apresentação do Produto',
      'type', 'buttons',
      'text', E'Olá! 😊 Seja bem-vindo(a) ao atendimento do *Cartão {{merchant.name}} Afinz*!\n\n'
           || E'Com ele você aproveita:\n'
           || E'🛒 *Descontos exclusivos* nas suas compras no {{merchant.name}}\n'
           || E'💳 *Parcelamento facilitado* direto no caixa\n'
           || E'⚡ *Cartão virtual liberado na hora* pelo aplicativo Afinz após aprovação\n'
           || E'🌎 *Aceito em todo lugar*, em lojas físicas e online\n\n'
           || E'O processo é 100% pelo WhatsApp e leva poucos minutinhos. Como deseja seguir?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'want_card', 'title', 'Quero meu cartão', 'next', 'registration_form'),
        jsonb_build_object('id', 'have_doubts', 'title', 'Tenho dúvidas', 'next', 'product_faq')
      )
    ),

    -- Etapa 2b: FAQ + Benefícios de exemplo (Glauco)
    jsonb_build_object(
      'id', 'product_faq',
      'label', '2b. Dúvidas e Benefícios (FAQ)',
      'type', 'buttons',
      'text', E'Claro! Veja os principais benefícios e respostas rápidas sobre o *Cartão {{merchant.name}} Afinz*:\n\n'
           || E'🏷️ *Descontos no {{merchant.name}}:* {{merchant.discount_rule}} e ofertas exclusivas semanais no caixa.\n'
           || E'📱 *Cartão virtual imediato:* assim que finalizar o cadastro e validar no app Afinz, já pode comprar hoje mesmo.\n'
           || E'📦 *Cartão físico:* entregue no seu endereço em até *7 dias úteis*.\n'
           || E'🔒 *Segurança:* seus dados são protegidos pela LGPD e o processo é oficial.\n\n'
           || E'_(Se tiver outra pergunta específica, pode digitar aqui embaixo que eu respondo!)_\n\n'
           || E'Vamos consultar seu CPF agora?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'faq_want_card', 'title', 'Quero meu cartão', 'next', 'registration_form'),
        jsonb_build_object('id', 'faq_later', 'title', 'Agora não', 'next', 'closing_declined')
      )
    ),

    jsonb_build_object(
      'id', 'closing_declined',
      'label', 'Encerramento — Agora não',
      'type', 'buttons',
      'text', E'Sem problemas! Quando quiser pedir seu cartão {{merchant.name}} Afinz, é só mandar *DESCONTO* ou tocar abaixo. Boas compras! 😊',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'resume_desconto', 'title', 'Quero meu cartão', 'next', 'registration_form')
      )
    ),

    -- Etapa 3: Identificação do cliente (Formulário único Nome + CPF)
    -- Etapa 4: Consulta e classificação na base Afinz:
    --   pre_approved -> Jornada A (Etapa 5)
    --   denied       -> Jornada B (Etapa 14)
    --   approved     -> Jornada C (Etapa 15 - Não conhecido -> motor de crédito -> Etapa 5)
    jsonb_build_object(
      'id', 'registration_form',
      'label', '3–4. Identificação (Nome + CPF) e Consulta Afinz',
      'type', 'form',
      'text', E'Perfeito! Para consultarmos sua oferta na base da *Afinz*, preencha seu *nome completo* e *CPF* no formulário abaixo 👇',
      'cta_label', 'Preencher Nome e CPF',
      'fields', jsonb_build_array(
        jsonb_build_object('key', 'full_name', 'label', 'Nome completo', 'placeholder', 'Ex.: Maria Aparecida Souza', 'validators', jsonb_build_array('full_name')),
        jsonb_build_object('key', 'cpf', 'label', 'CPF (somente números)', 'placeholder', '000.000.000-00', 'validators', jsonb_build_array('cpf'))
      ),
      'pre_approved_next', 'journey_a_pre_approved_5',
      'denied_next', 'journey_b_denied_14',
      'unknown_next', 'journey_c_credit_engine_15',
      'next', 'journey_a_pre_approved_5'
    ),

    -- JORNADA C — Etapa 15: Cliente não conhecido pela Afinz -> consulta motor de crédito -> Jornada A ou B
    jsonb_build_object(
      'id', 'journey_c_credit_engine_15',
      'label', '15. Jornada C — Motor de Crédito Afinz',
      'type', 'api_call',
      'skip_lgpd_gate', true,
      'text', E'Obrigado, *{{lead.first_name}}*! ⏳ Como este é seu primeiro contato conosco, estou consultando o *motor de crédito da Afinz* em tempo real com seu CPF — não precisa informar mais nada agora...',
      'transitions', jsonb_build_object(
        'approved', 'journey_a_pre_approved_5',
        'pre_approved', 'journey_a_pre_approved_5',
        'denied', 'journey_b_denied_14'
      )
    ),

    -- JORNADA A — Etapa 5: Comunicação da pré-aprovação
    jsonb_build_object(
      'id', 'journey_a_pre_approved_5',
      'label', '5. Jornada A — Pré-Aprovação Comunicada',
      'type', 'buttons',
      'text', E'🎉 *Parabéns, {{lead.first_name}}!*\n\n'
           || E'Você foi *PRÉ-APROVADO(A)* para o *Cartão {{merchant.name}} Afinz* com limite pré-aprovado de *R$ {{decision.limit_fmt}}*! 💳\n\n'
           || E'Para concluir seu cadastro e liberar seu cartão virtual hoje mesmo, basta preencher rapidinho alguns dados complementares e seus aceites.\n\n'
           || E'Podemos continuar?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'go_step_6', 'title', 'Completar cadastro', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'journey_a_complementary_6'),
        jsonb_build_object('id', 'stop_step_5', 'title', 'Agora não', 'next', 'closing_declined')
      )
    ),

    -- JORNADA A — Etapa 6: Complementação cadastral e aceites (Formulário no WhatsApp)
    jsonb_build_object(
      'id', 'journey_a_complementary_6',
      'label', '6. Jornada A — Complementação Cadastral e Aceites',
      'type', 'form',
      'text', E'Ótimo, *{{lead.first_name}}*! Preencha no formulário abaixo seu *endereço completo*, *e-mail*, *melhor dia de vencimento* e confirme os *aceites* para seguirmos 👇\n\n'
           || E'_(O seguro prestamista é opcional — você escolhe se deseja incluir.)_',
      'cta_label', 'Complementar Cadastro e Aceites',
      'fields', jsonb_build_array(
        jsonb_build_object('key', 'address', 'label', 'Endereço completo (Rua, nº, bairro, cidade/UF, CEP)', 'placeholder', 'Ex.: Rua das Flores, 120 - Centro, São Paulo/SP', 'validators', jsonb_build_array('required')),
        jsonb_build_object('key', 'email', 'label', 'E-mail', 'input_type', 'email', 'placeholder', 'seuemail@exemplo.com', 'validators', jsonb_build_array('email')),
        jsonb_build_object('key', 'due_day', 'label', 'Melhor dia de vencimento da fatura', 'input_type', 'select', 'options', jsonb_build_array('Dia 05', 'Dia 10', 'Dia 15', 'Dia 20', 'Dia 25'), 'validators', jsonb_build_array('required')),
        jsonb_build_object('key', 'lgpd_accepted', 'label', 'Autorizo a consulta e uso dos meus dados conforme a LGPD', 'input_type', 'checkbox', 'validators', jsonb_build_array('required_checked')),
        jsonb_build_object('key', 'anuidade_accepted', 'label', 'Li e aceito as condições de anuidade do cartão', 'input_type', 'checkbox', 'validators', jsonb_build_array('required_checked')),
        jsonb_build_object('key', 'contract_accepted', 'label', 'Li e aceito o contrato do Cartão Afinz', 'input_type', 'checkbox', 'validators', jsonb_build_array('required_checked')),
        jsonb_build_object('key', 'insurance_accepted', 'label', 'Desejo contratar o Seguro Prestamista (opcional)', 'input_type', 'checkbox', 'optional', true)
      ),
      'next', 'journey_a_document_7'
    ),

    -- JORNADA A — Etapa 7: Captura do documento de identificação (RG ou CNH)
    jsonb_build_object(
      'id', 'journey_a_document_7',
      'label', '7. Jornada A — Foto do Documento (RG ou CNH)',
      'type', 'buttons',
      'text', E'Dados e aceites registrados com sucesso! ✅\n\n'
           || E'Agora, última etapa: por favor, envie aqui uma *foto legível do seu documento de identificação (RG ou CNH)* frente e verso. 📸\n\n'
           || E'_(No protótipo, toque no botão abaixo para simular o envio da foto do documento.)_',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'send_doc_photo', 'title', '📸 Enviar foto do RG/CNH', 'value', true, 'save_as', 'document_received', 'next', 'journey_a_register_8_10')
      )
    ),

    -- JORNADA A — Etapas 8, 9 e 10: Registro na Afinz, Senha Provisória e Direcionamento ao App
    jsonb_build_object(
      'id', 'journey_a_register_8_10',
      'label', '8–10. Registro Afinz, Senha Provisória e App',
      'type', 'terminal',
      'complete_status', 'pre_approved',
      'issue_temp_password', true,
      'text', E'🎉 *Parabéns, {{lead.first_name}}! Seu cadastro foi realizado com sucesso!*\n\n'
           || E'Agora faltam poucos passos para você começar a utilizar seu novo cartão e aproveitar todos os benefícios:\n\n'
           || E'1. Baixe o aplicativo Afinz pelo link: afinz.com.br/app\n'
           || E'2. Acesse o aplicativo utilizando seu CPF e a senha provisória abaixo.\n'
           || E'3. Cadastre sua nova senha.\n'
           || E'4. Realize a biometria facial seguindo as instruções do aplicativo.\n\n'
           || E'🔑 *Sua senha provisória:* `{{lead.temp_password}}`\n\n'
           || E'Pronto! Assim que concluir essas etapas, seu *cartão virtual estará disponível para você começar a fazer suas compras imediatamente*, sem precisar esperar a chegada do cartão físico.\n\n'
           || E'Seu cartão físico já está sendo preparado e será entregue no endereço cadastrado em até *sete dias úteis*.\n\n'
           || E'Obrigado por escolher nosso cartão! Se precisar de ajuda, estamos à disposição por aqui. 😊'
    ),

    -- JORNADA B — Etapa 14: Cliente recusado (mensagem exata do PDF)
    jsonb_build_object(
      'id', 'journey_b_denied_14',
      'label', '14. Jornada B — Cliente Recusado (30 dias)',
      'type', 'terminal',
      'complete_status', 'denied',
      'text', E'Olá, {{lead.first_name}}!\n\n'
           || E'Agradecemos seu interesse em nosso cartão.\n\n'
           || E'Neste momento, não identificamos uma oferta de cartão disponível para você. Mas você poderá realizar uma nova consulta daqui a *30 dias*, pelo próprio WhatsApp.\n\n'
           || E'Esperamos ter você como nosso cliente em breve!'
    )
  );

  SELECT id INTO v_j2_id
  FROM public.journey_definitions
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_2_fast'
  LIMIT 1;

  IF v_j2_id IS NULL THEN
    INSERT INTO public.journey_definitions (
      tenant_id, journey_key, version, name, is_active, entry_step,
      lgpd_version, lgpd_text, card_types, steps, ai_config
    ) VALUES (
      v_afinz_id,
      'retail_card_journey_2_fast',
      1,
      'Jornada 2 — Jornada Rápida no WhatsApp (Bem Barato)',
      true,
      'welcome',
      'LGPD-AFINZ-FAST-V1',
      'Autorizo a consulta e o uso dos meus dados conforme a LGPD para análise e emissão do Cartão Afinz.',
      '["open_credit"]'::jsonb,
      v_j2_steps,
      COALESCE(v_ai_config, '{}'::jsonb)
    )
    RETURNING id INTO v_j2_id;
  ELSE
    UPDATE public.journey_definitions
    SET name = 'Jornada 2 — Jornada Rápida no WhatsApp (Bem Barato)',
        is_active = true,
        entry_step = 'welcome',
        card_types = '["open_credit"]'::jsonb,
        steps = v_j2_steps,
        updated_at = now()
    WHERE id = v_j2_id;
  END IF;

  -- Bind Bem Barato -> Jornada 2 (Jornada Rápida no WhatsApp)
  IF v_bem_barato_id IS NOT NULL AND v_j2_id IS NOT NULL THEN
    UPDATE public.card_merchants
    SET default_journey_id = v_j2_id,
        updated_at = now()
    WHERE id = v_bem_barato_id;
  END IF;
END $$;
