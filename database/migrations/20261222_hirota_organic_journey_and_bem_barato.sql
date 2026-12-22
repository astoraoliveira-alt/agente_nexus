-- ============================================================================
-- Migration: 20261222_hirota_organic_journey_and_bem_barato.sql
-- Purpose:
--   1. Add default_journey_id to public.card_merchants (merchant -> journey binding).
--   2. Add protocol_number to public.card_journey_leads.
--   3. Rename "Supermercado Bom Preço" -> "Bem Barato" (including store/promoter prefill).
--   4. Create the full "Jornada Orgânica Pré-Aprovados — Hirota Food" (12 steps,
--      persona Bia, single Name+CPF form, Programa Você Bem, 5 structured objection
--      handlers, formal LGPD opt-in with protocol, and interactive choice between
--      11a systemic issuance -> Step 12 or 11b transfer to Afinz Consultant).
--   5. Bind Hirota -> Jornada Orgânica Pré-Aprovados, and Bem Barato -> Jornada 1.
-- Zero impact on Edenred/Ticket/Fiserv tables, RPCs, or workflows.
-- ============================================================================

-- 1. Schema additions
ALTER TABLE public.card_merchants
  ADD COLUMN IF NOT EXISTS default_journey_id uuid REFERENCES public.journey_definitions(id) ON DELETE SET NULL;

ALTER TABLE public.card_journey_leads
  ADD COLUMN IF NOT EXISTS protocol_number text;

-- 2. Rename "Supermercado Bom Preço" -> "Bem Barato"
DO $$
DECLARE
  v_afinz_id uuid := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
  v_bp_id uuid;
  v_hirota_id uuid;
  v_j1_id uuid;
  v_j_organic_id uuid;
  v_j1_ai_config jsonb;
  v_organic_steps jsonb;
BEGIN
  -- Rename Bom Preço to Bem Barato
  UPDATE public.card_merchants
  SET name = 'Bem Barato',
      code = 'BEM-BARATO',
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND (code = 'BOM-PRECO' OR name ILIKE '%Bom Preço%')
  RETURNING id INTO v_bp_id;

  IF v_bp_id IS NOT NULL THEN
    UPDATE public.card_stores
    SET whatsapp_prefill_text = replace(whatsapp_prefill_text, 'Supermercado Bom Preço', 'Bem Barato'),
        updated_at = now()
    WHERE tenant_id = v_afinz_id AND merchant_id = v_bp_id;

    UPDATE public.card_promoters
    SET whatsapp_prefill_text = replace(whatsapp_prefill_text, 'Supermercado Bom Preço', 'Bem Barato'),
        updated_at = now()
    WHERE tenant_id = v_afinz_id AND merchant_id = v_bp_id;
  END IF;

  -- Fetch Hirota merchant ID and Jornada 1 ID + AI config (reuse API keys/FAQ)
  SELECT id INTO v_hirota_id
  FROM public.card_merchants
  WHERE tenant_id = v_afinz_id AND code = 'HIROTA'
  LIMIT 1;

  SELECT id, ai_config INTO v_j1_id, v_j1_ai_config
  FROM public.journey_definitions
  WHERE tenant_id = v_afinz_id AND journey_key = 'retail_card_journey_1'
  LIMIT 1;

  -- Build full 12-step organic pre-approved journey (single Name+CPF form + 11a/11b choice)
  v_organic_steps := jsonb_build_array(
    -- Passo 4: Boas-vindas Bia
    jsonb_build_object(
      'id', 'welcome',
      'label', '4. Boas-vindas (Bia)',
      'type', 'buttons',
      'text', E'Olá! 😊 Seja bem-vindo(a) ao atendimento do *{{merchant.name}}* em parceria com a *Afinz*!\n\n'
           || E'Eu sou a *Bia*, assistente virtual. Estou aqui para te ajudar a garantir descontos nas suas próximas compras no {{merchant.name}}. 🛒\n\n'
           || E'Vi que você escaneou o QR Code no caixa — que bom! Clientes selecionados têm uma condição especial *pré-aprovada* para economizar no supermercado, na farmácia e em saúde.\n\n'
           || E'Leva menos de 5 minutinhos. Vamos ver se essa condição está disponível para você?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'start_yes', 'title', 'Sim, quero ver!', 'next', 'registration_form'),
        jsonb_build_object('id', 'start_no', 'title', 'Agora não', 'next', 'closing_declined')
      )
    ),

    -- Recusa passo 4 (retomada com DESCONTO)
    jsonb_build_object(
      'id', 'closing_declined',
      'label', '4b. Agora não (Retomada)',
      'type', 'buttons',
      'text', E'Sem problemas! Quando quiser, é só mandar a palavra *DESCONTO* aqui ou tocar no botão abaixo que eu retomo com você. Boas compras! 🧡',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'resume_desconto', 'title', 'Quero ver o DESCONTO', 'next', 'registration_form')
      )
    ),

    -- Passo 5: Identificação (Formulário Único Nome + CPF)
    jsonb_build_object(
      'id', 'registration_form',
      'label', '5. Identificação (Nome + CPF)',
      'type', 'form',
      'text', E'Oba! Então vamos lá 👇\n\n'
           || E'Para consultar sua condição, preciso de apenas 2 informações rápidas: seu *nome completo* e *CPF*.\n\n'
           || E'🔒 _Seus dados são protegidos conforme a LGPD e usados apenas para esta consulta._',
      'cta_label', 'Informar Nome e CPF',
      'fields', jsonb_build_array(
        jsonb_build_object('key', 'full_name', 'label', 'Nome completo', 'placeholder', 'Ex.: Maria Aparecida Souza', 'validators', jsonb_build_array('full_name')),
        jsonb_build_object('key', 'cpf', 'label', 'CPF (somente números)', 'placeholder', '000.000.000-00', 'validators', jsonb_build_array('cpf'))
      ),
      'pre_approved_next', 'eligibility_pre_approved',
      'denied_next', 'eligibility_not_pre_approved',
      'next', 'eligibility_pre_approved'
    ),

    -- Passo 7 (Pré-aprovado) + Passo 8 (Confirmação de interesse)
    jsonb_build_object(
      'id', 'eligibility_pre_approved',
      'label', '7–8. Elegibilidade Pré-Aprovada & Interesse',
      'type', 'buttons',
      'text', E'{{lead.first_name}}, tenho uma ótima notícia! 🎉\n\n'
           || E'Você tem um *Cartão {{merchant.name}} Afinz Visa Platinum PRÉ-APROVADO*, com limite de *R$ {{decision.limit_fmt}}*. 💳\n\n'
           || E'Com ele você desbloqueia:\n'
           || E'🛒 Descontos e ofertas exclusivas nas lojas {{merchant.name}} e no e-commerce\n'
           || E'💳 Parcelamento das suas compras no {{merchant.name}}\n'
           || E'💊 Até *70% de desconto* em medicamentos genéricos (Você Bem Farmácia)\n'
           || E'🩺 Consultas a partir de *R$ 50* e exames a partir de *R$ 10* para toda a família (Você Bem Saúde)\n'
           || E'🌎 Visa internacional: compre em qualquer loja física ou online\n'
           || E'_*Sujeito à confirmação da análise de crédito._\n\n'
           || E'Posso te explicar em 1 minutinho como funcionam os descontos e o cartão?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'want_explain', 'title', 'Sim, quero saber mais', 'next', 'explain_offer'),
        jsonb_build_object('id', 'want_now', 'title', 'Quero pedir agora', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'want_objections', 'title', 'Tenho dúvidas / Não quero', 'next', 'objection_menu')
      )
    ),

    -- Passo 7b (Não pré-aprovado)
    jsonb_build_object(
      'id', 'eligibility_not_pre_approved',
      'label', '7b. Não Pré-Aprovado (Clube)',
      'type', 'terminal',
      'text', E'{{lead.first_name}}, neste momento não encontrei uma condição pré-aprovada para você.\n\n'
           || E'Mas você ainda pode economizar com o *Clube de Vantagens {{merchant.name}}*: é só informar seu CPF no caixa! Obrigada pelo contato 🧡'
    ),

    -- Passo 9: Explicação completa de produto, desconto e oferta
    jsonb_build_object(
      'id', 'explain_offer',
      'label', '9. Explicação do Produto e Oferta',
      'type', 'buttons',
      'text', E'Ótimo! Te explico rapidinho 👇\n\n'
           || E'1️⃣ Você recebe o *Cartão {{merchant.name}} Afinz Visa Platinum* e, após a aprovação, já pode usar o cartão virtual pelo app Afinz.\n'
           || E'2️⃣ Comprando no {{merchant.name}} com ele, você aproveita descontos, ofertas exclusivas e parcelamento — nas lojas e no site/app.\n'
           || E'3️⃣ Fora do {{merchant.name}}, ele é um Visa completo: compras em qualquer loja e online, saque no Banco24Horas e pagamento de contas de consumo.\n'
           || E'4️⃣ E ainda tem o *Programa Você Bem*, sem custo de adesão: farmácia, saúde, educação (+500 cursos com desconto a partir de 40%) e leitura.\n\n'
           || E'✨ *Sua oferta:* limite de *R$ {{decision.limit_fmt}}*, anuidade *isenta no 1º ano* e vencimento no dia que preferir.\n\n'
           || E'Ficou alguma dúvida? Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'offer_accept', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'offer_doubts', 'title', 'Ainda tenho dúvidas', 'next', 'objection_menu')
      )
    ),

    -- Menu de Objeções (Passo 8b / 9)
    jsonb_build_object(
      'id', 'objection_menu',
      'label', '9b. Menu de Dúvidas e Objeções',
      'type', 'buttons',
      'text', E'Tudo bem, {{lead.first_name}}! Posso perguntar qual é a sua principal dúvida ou motivo? Assim te ajudo melhor 😊\n\n'
           || E'_(Você também pode digitar qualquer pergunta livre aqui embaixo!)_',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj_has_card', 'title', 'Já tenho cartão', 'next', 'objection_has_card'),
        jsonb_build_object('id', 'obj_fee', 'title', 'Anuidade e taxas', 'next', 'objection_fee'),
        jsonb_build_object('id', 'obj_more', 'title', 'Medo / Segurança / Pensar', 'next', 'objection_menu_2')
      )
    ),

    -- Submenu de Objeções (3 botões extras respeitando limite do WhatsApp)
    jsonb_build_object(
      'id', 'objection_menu_2',
      'label', '9c. Outras Objeções',
      'type', 'buttons',
      'text', E'Qual destes pontos você gostaria de esclarecer, {{lead.first_name}}?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj_debt', 'title', 'Medo de me endividar', 'next', 'objection_debt'),
        jsonb_build_object('id', 'obj_security', 'title', 'Segurança dos dados', 'next', 'objection_security'),
        jsonb_build_object('id', 'obj_think', 'title', 'Vou pensar', 'next', 'objection_think')
      )
    ),

    -- Objeção 1: Já tenho cartão
    jsonb_build_object(
      'id', 'objection_has_card',
      'label', '9d. Objeção — Já tenho cartão',
      'type', 'buttons',
      'text', E'Entendo, {{lead.first_name}}! Muita gente usa o *{{merchant.name}} Afinz* como o “cartão do mercado”, justamente para concentrar as compras do mês e aproveitar descontos exclusivos que outros cartões não dão.\n\n'
           || E'E os descontos em farmácia e saúde valem para toda a família. 😉\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj1_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj1_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu')
      )
    ),

    -- Objeção 2: Anuidade / taxas
    jsonb_build_object(
      'id', 'objection_fee',
      'label', '9e. Objeção — Anuidade e taxas',
      'type', 'buttons',
      'text', E'Sua condição especial pré-aprovada tem *anuidade isenta no 1º ano*! 🎉\n\n'
           || E'E lembrando: o *Programa Você Bem* não tem custo de adesão e o *Você Bem Saúde* é gratuito nos 6 primeiros meses.\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj2_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj2_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu')
      )
    ),

    -- Objeção 3: Medo de endividamento
    jsonb_build_object(
      'id', 'objection_debt',
      'label', '9f. Objeção — Medo de endividamento',
      'type', 'buttons',
      'text', E'Super justo! Pelo *app Afinz* você acompanha seus gastos e o limite disponível em tempo real, e pode bloquear o cartão quando quiser.\n\n'
           || E'A ideia é usar nas compras que você já faz no {{merchant.name}} e pagar menos por elas. 💚\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj3_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj3_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu')
      )
    ),

    -- Objeção 4: Segurança dos dados
    jsonb_build_object(
      'id', 'objection_security',
      'label', '9g. Objeção — Segurança dos dados',
      'type', 'buttons',
      'text', E'Sim! Este é o canal oficial *{{merchant.name}} + Afinz* e seus dados são tratados conforme a *LGPD*.\n\n'
           || E'Importante: nunca pedimos senha ou código de segurança pelo WhatsApp. 🔒\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj4_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj4_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu')
      )
    ),

    -- Objeção 5: Vou pensar
    jsonb_build_object(
      'id', 'objection_think',
      'label', '9h. Objeção — Vou pensar',
      'type', 'buttons',
      'text', E'Claro! Só te lembro que essa condição pré-aprovada é válida por *7 dias*.\n\n'
           || E'Quer que eu te mande um lembrete amanhã ou prefere já garantir agora?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj5_yes', 'title', 'Garantir agora!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj5_remind', 'title', 'Me lembre amanhã', 'next', 'closing_reminder')
      )
    ),

    -- Encerramento com lembrete agendado
    jsonb_build_object(
      'id', 'closing_reminder',
      'label', '9i. Lembrete Agendado',
      'type', 'terminal',
      'text', E'Combinado, {{lead.first_name}}! 📅 Vou te enviar um lembrete amanhã aqui pelo WhatsApp.\n\n'
           || E'Se mudar de ideia antes, é só mandar a palavra *DESCONTO* por aqui. Boas compras! 🧡'
    ),

    -- Passo 10: Formalização de Aceitação (Opt-in LGPD + Protocolo)
    jsonb_build_object(
      'id', 'formal_opt_in',
      'label', '10. Formalização de Aceite (Opt-in LGPD)',
      'type', 'lgpd_consent',
      'text', E'Perfeito, {{lead.first_name}}! Antes de seguir, preciso da sua confirmação 📝\n\n'
           || E'*Resumo da sua oferta:*\n'
           || E'💳 Cartão {{merchant.name}} Afinz Visa Platinum\n'
           || E'💰 Limite pré-aprovado: *R$ {{decision.limit_fmt}}*\n'
           || E'📅 Anuidade: *Isenta no 1º ano*\n'
           || E'🎁 Benefícios: descontos e ofertas {{merchant.name}} + Programa Você Bem\n'
           || E'📄 Termos e condições: afinz.com.br/termos\n'
           || E'🔒 Política de privacidade: afinz.com.br/privacidade\n\n'
           || E'Você autoriza a *Afinz* a dar sequência à emissão do seu cartão e ao uso dos seus dados para essa finalidade, conforme a *LGPD*?\n\n'
           || E'_(Toque no botão abaixo ou digite *ACEITO* para confirmar)_',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'lgpd_accept', 'title', '✅ ACEITO', 'next', 'choose_issuance_path'),
        jsonb_build_object('id', 'lgpd_decline', 'title', '❌ NÃO', 'next', 'closing_lgpd_declined')
      )
    ),

    -- Recusa LGPD
    jsonb_build_object(
      'id', 'closing_lgpd_declined',
      'label', '10b. Cancelado sem Opt-in',
      'type', 'terminal',
      'text', E'Tudo bem, {{lead.first_name}}! Respeitamos sua decisão e não daremos sequência à emissão.\n\n'
           || E'Quando quiser retomar, é só mandar *DESCONTO* por aqui. Boas compras! 🧡'
    ),

    -- Escolha de Demonstração entre 11a (Emissão Sistêmica) e 11b (Consultor Afinz)
    jsonb_build_object(
      'id', 'choose_issuance_path',
      'label', '11. Aceite Registrado — Escolha 11a ou 11b',
      'type', 'buttons',
      'text', E'Aceite registrado em *{{lgpd.accepted_at}}* ✔️\n'
           || E'Seu protocolo é *{{lead.protocol}}*.\n\n'
           || E'Como você prefere concluir a emissão do seu cartão agora?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'path_11a', 'title', '⚡ Emitir agora (Automático)', 'next', 'result_issued_12'),
        jsonb_build_object('id', 'path_11b', 'title', '👩‍💼 Finalizar com Consultor', 'next', 'transfer_consultant_11b')
      )
    ),

    -- Passo 11b: Transferência para Consultor Afinz (cria atendimento no Cockpit!)
    jsonb_build_object(
      'id', 'transfer_consultant_11b',
      'label', '11b. Transferência para Consultor Afinz',
      'type', 'terminal',
      'handoff_on_enter', true,
      'text', E'{{lead.first_name}}, agora vou te transferir para um(a) consultor(a) *Afinz*, que vai finalizar seu cadastro com você (confirmação de dados e envio de documento). A análise dos documentos leva poucos minutos. ⏱️\n\n'
           || E'Seu protocolo é *{{lead.protocol}}* e você não precisa repetir nada do que já conversamos. 😉\n\n'
           || E'Foi um prazer te atender! Até já 👋\n\n'
           || E'👩‍💼 *Consultor(a) Afinz:* Olá, {{lead.first_name}}! Já estou com o seu atendimento e o protocolo *{{lead.protocol}}* aqui. Vamos finalizar seu cartão?\n\n'
           || E'_🕒 Atendimento humano: Seg a Sex, 8h às 20h. Fora desse horário, seu pedido fica guardado com o protocolo {{lead.protocol}} e retornamos assim que possível._'
    ),

    -- Passo 11a + 12: Emissão Confirmada & Onboarding Completo
    jsonb_build_object(
      'id', 'result_issued_12',
      'label', '12. Cartão Emitido & Próximos Passos',
      'type', 'terminal',
      'complete_status', 'pre_approved',
      'text', E'{{lead.first_name}}, parabéns! 🎉 Seu *Cartão {{merchant.name}} Afinz Visa Platinum* foi aprovado e emitido!\n'
           || E'📋 Protocolo: *{{lead.protocol}}*\n\n'
           || E'📌 *Próximos passos:*\n'
           || E'1️⃣ Baixe o *app Afinz* e use seu cartão virtual já hoje: afinz.com.br/app\n'
           || E'2️⃣ O cartão físico chega no endereço cadastrado em até *10 dias úteis*\n'
           || E'3️⃣ No app, ative os benefícios do *Programa Você Bem* (farmácia, saúde, educação e leitura)\n\n'
           || E'🛒 Nas suas próximas compras no *{{merchant.name}}*: pague com seu cartão {{merchant.name}} Afinz e aproveite descontos, ofertas exclusivas e parcelamento.\n'
           || E'💡 *Dica:* cadastre-se também no Clube de Vantagens {{merchant.name}} e informe seu CPF no caixa para ofertas de até 50% de desconto.\n'
           || E'📞 Dúvidas: app Afinz ou WhatsApp Afinz *(11) 4090-1730*.\n\n'
           || E'Obrigada pela confiança e boas compras! 🧡'
    )
  );

  -- Upsert the Hirota organic pre-approved journey
  SELECT id INTO v_j_organic_id
  FROM public.journey_definitions
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_hirota_organic'
  LIMIT 1;

  IF v_j_organic_id IS NULL THEN
    INSERT INTO public.journey_definitions (
      tenant_id, journey_key, version, name, is_active, entry_step,
      lgpd_version, lgpd_text, card_types, steps, ai_config
    ) VALUES (
      v_afinz_id,
      'retail_card_journey_hirota_organic',
      1,
      'Jornada Orgânica Pré-Aprovados — Hirota Food',
      true,
      'welcome',
      'LGPD-AFINZ-ORG-V1',
      'Você autoriza a Afinz a dar sequência à emissão do seu cartão e ao uso dos seus dados para essa finalidade, conforme a LGPD?',
      '["open_credit"]'::jsonb,
      v_organic_steps,
      COALESCE(v_j1_ai_config, '{}'::jsonb)
    )
    RETURNING id INTO v_j_organic_id;
  ELSE
    UPDATE public.journey_definitions
    SET name = 'Jornada Orgânica Pré-Aprovados — Hirota Food',
        is_active = true,
        entry_step = 'welcome',
        card_types = '["open_credit"]'::jsonb,
        steps = v_organic_steps,
        updated_at = now()
    WHERE id = v_j_organic_id;
  END IF;

  -- Bind Hirota -> Jornada Orgânica Pré-Aprovados
  IF v_hirota_id IS NOT NULL AND v_j_organic_id IS NOT NULL THEN
    UPDATE public.card_merchants
    SET default_journey_id = v_j_organic_id,
        updated_at = now()
    WHERE id = v_hirota_id;
  END IF;

  -- Bind Bem Barato -> Jornada 1
  IF v_bp_id IS NOT NULL AND v_j1_id IS NOT NULL THEN
    UPDATE public.card_merchants
    SET default_journey_id = v_j1_id,
        updated_at = now()
    WHERE id = v_bp_id;
  END IF;
END $$;
