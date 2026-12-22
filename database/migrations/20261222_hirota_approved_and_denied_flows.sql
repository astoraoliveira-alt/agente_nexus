-- ============================================================================
-- Migration: 20261222_hirota_approved_and_denied_flows.sql
-- Purpose:
--   Update "Jornada 1 — Hirota" (retail_card_journey_hirota_organic) with:
--   1. Full "Aprovado" (customer not found in pre-approved base) flow:
--      registration_form -> not_found_intro -> not_found_income ->
--      not_found_has_card -> not_found_lgpd_consult -> not_found_credit_check
--      (api_call) -> eligibility_approved_after_analysis -> explain_offer /
--      objection_menu (5 handlers) / formal_opt_in (protocol) -> 11a / 11b -> 12.
--   2. Enriched "Recusado" flow (eligibility_not_pre_approved) using spreadsheet
--      assets (Clube de Vantagens até 50% OFF com CPF no caixa, retomada via
--      DESCONTO, e canais oficiais Afinz (11) 4090-1730).
--   3. Dynamic complete_status = 'auto' on result_issued_12 so pre_approved and
--      approved leads are accurately differentiated in Dashboard and Contacts.
-- Strictly scoped to Afinz tenant (ae4baaca-1e6e-486b-a878-2a42a4b27e88).
-- ============================================================================

DO $$
DECLARE
  v_afinz_id uuid := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
  v_steps jsonb;
BEGIN
  v_steps := jsonb_build_array(
    -- Passo 4: Boas-vindas Bia
    jsonb_build_object(
      'id', 'welcome',
      'label', '4. Boas-vindas (Bia)',
      'type', 'buttons',
      'text', E'Olá! 😊 Seja bem-vindo(a) ao atendimento do *{{merchant.name}}* em parceria com a *Afinz*!\n\n'
           || E'Eu sou a *Bia*, assistente virtual. Estou aqui para te ajudar a garantir descontos nas suas próximas compras no {{merchant.name}}. 🛒\n\n'
           || E'Vi que você escaneou o QR Code no caixa — que bom! Clientes selecionados têm condições especiais para economizar no supermercado, na farmácia e em saúde.\n\n'
           || E'Leva menos de 5 minutinhos. Vamos ver qual condição está disponível para você?',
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
    -- Roteamento conforme consulta na base:
    --   pre_approved -> eligibility_pre_approved (direto, sem renda)
    --   approved     -> not_found_intro (não encontrado na base -> coleta renda + cartão + LGPD -> análise -> aprovado!)
    --   denied       -> eligibility_not_pre_approved (recusado revisado com Clube de Vantagens)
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
      'unknown_next', 'not_found_intro',
      'denied_next', 'eligibility_not_pre_approved',
      'next', 'eligibility_pre_approved'
    ),

    -- ─── FLUXO APROVADO (Cliente não encontrado na base de pré-aprovados) ───
    jsonb_build_object(
      'id', 'not_found_intro',
      'label', '6a. Não Encontrado — Coleta Complementar',
      'type', 'buttons',
      'text', E'Obrigada, *{{lead.first_name}}*! 😊\n\n'
           || E'Ainda não encontramos seu CPF na nossa lista de pré-aprovados de hoje, mas podemos fazer uma *análise completa na hora* aqui mesmo pelo WhatsApp para liberar o *Cartão {{merchant.name}} Afinz Visa Platinum*!\n\n'
           || E'Com ele você desbloqueia descontos no {{merchant.name}}, parcelamento, farmácia até 70% OFF e saúde (Programa Você Bem).\n\n'
           || E'Só preciso de *2 perguntinhas rápidas* para consultar seu crédito. Vamos lá?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'nf_start', 'title', 'Sim, fazer análise agora', 'next', 'not_found_income'),
        jsonb_build_object('id', 'nf_later', 'title', 'Agora não', 'next', 'closing_declined')
      )
    ),

    jsonb_build_object(
      'id', 'not_found_income',
      'label', '6b. Análise — Faixa de Renda',
      'type', 'buttons',
      'save_as', 'income_bracket',
      'text', E'Para calcularmos o melhor limite para você, qual é a sua *faixa de renda mensal aproximada*?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'inc_1', 'title', 'Até R$ 1.500', 'value', 'ate_1500', 'next', 'not_found_has_card'),
        jsonb_build_object('id', 'inc_2', 'title', 'R$ 1.501 a R$ 3.000', 'value', '1501_3000', 'next', 'not_found_has_card'),
        jsonb_build_object('id', 'inc_3', 'title', 'Acima de R$ 3.000', 'value', 'acima_3000', 'next', 'not_found_has_card')
      )
    ),

    jsonb_build_object(
      'id', 'not_found_has_card',
      'label', '6c. Análise — Cartão de Crédito Atual',
      'type', 'buttons',
      'save_as', 'has_credit_card',
      'text', E'Perfeito! Última pergunta antes da consulta: você já possui algum *cartão de crédito* hoje?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'card_yes', 'title', 'Sim, já tenho cartão', 'value', true, 'next', 'not_found_lgpd_consult'),
        jsonb_build_object('id', 'card_no', 'title', 'Não tenho cartão', 'value', false, 'next', 'not_found_lgpd_consult')
      )
    ),

    jsonb_build_object(
      'id', 'not_found_lgpd_consult',
      'label', '6d. Análise — Autorização LGPD de Consulta',
      'type', 'lgpd_consent',
      'text', E'Ótimo, *{{lead.first_name}}*! 🔒\n\n'
           || E'Para realizarmos a análise de crédito do seu CPF junto à *Afinz*, precisamos da sua autorização conforme a *LGPD*.\n\n'
           || E'Você autoriza a consulta dos seus dados para verificar seu limite disponível?\n'
           || E'_(Toque no botão abaixo ou digite *ACEITO*)_',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'lgpd_accept', 'title', '✅ Autorizar consulta', 'next', 'not_found_credit_check'),
        jsonb_build_object('id', 'lgpd_decline', 'title', '❌ Não autorizo', 'next', 'closing_lgpd_declined')
      )
    ),

    jsonb_build_object(
      'id', 'not_found_credit_check',
      'label', '6e. Análise — Motor de Crédito Afinz',
      'type', 'api_call',
      'text', E'Obrigada! ⏳ Estou consultando sua análise de crédito junto à *Afinz* — leva apenas alguns segundos...',
      'transitions', jsonb_build_object(
        'approved', 'eligibility_approved_after_analysis',
        'pre_approved', 'eligibility_pre_approved',
        'denied', 'eligibility_not_pre_approved'
      )
    ),

    jsonb_build_object(
      'id', 'eligibility_approved_after_analysis',
      'label', '7a. Aprovado após Análise & Interesse',
      'type', 'buttons',
      'text', E'{{lead.first_name}}, tenho uma ótima notícia! 🎉\n\n'
           || E'Sua análise foi *APROVADA*! Você acaba de conquistar o *Cartão {{merchant.name}} Afinz Visa Platinum*, com limite aprovado de *R$ {{decision.limit_fmt}}*. 💳\n\n'
           || E'Com ele você desbloqueia:\n'
           || E'🛒 Descontos e ofertas exclusivas nas lojas {{merchant.name}} e no e-commerce\n'
           || E'💳 Parcelamento das suas compras no {{merchant.name}}\n'
           || E'💊 Até *70% de desconto* em medicamentos genéricos (Você Bem Farmácia)\n'
           || E'🩺 Consultas a partir de *R$ 50* e exames a partir de *R$ 10* para toda a família (Você Bem Saúde)\n'
           || E'🌎 Visa internacional: compre em qualquer loja física ou online\n\n'
           || E'Posso te explicar em 1 minutinho como funcionam os descontos e o cartão?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'want_explain', 'title', 'Sim, quero saber mais', 'next', 'explain_offer'),
        jsonb_build_object('id', 'want_now', 'title', 'Quero pedir agora', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'want_objections', 'title', 'Tenho dúvidas / Não quero', 'next', 'objection_menu')
      )
    ),

    -- ─── FLUXO PRÉ-APROVADO (Encontrado na base — direto sem renda) ───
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

    -- ─── FLUXO RECUSADO (Revisado com benefícios reais da planilha) ───
    jsonb_build_object(
      'id', 'eligibility_not_pre_approved',
      'label', '7b. Recusado (Clube de Vantagens & Retomada)',
      'type', 'terminal',
      'complete_status', 'denied',
      'text', E'{{lead.first_name}}, obrigada pelo seu interesse no *Cartão {{merchant.name}} Afinz*! 🧡\n\n'
           || E'Neste momento, não encontramos uma oferta de cartão disponível para o seu perfil — nossas análises são atualizadas periodicamente e você poderá consultar novamente em breve aqui mesmo pelo WhatsApp (é só mandar a palavra *DESCONTO*).\n\n'
           || E'💡 *Mas você já pode economizar hoje mesmo!*\n'
           || E'🛒 Cadastre-se gratuitamente no *Clube de Vantagens {{merchant.name}}* e informe seu CPF no caixa para aproveitar ofertas exclusivas de *até 50% de desconto* nas suas compras.\n\n'
           || E'📞 Se precisar de ajuda ou quiser conhecer outros serviços, fale com a Afinz pelo app ou WhatsApp *(11) 4090-1730*.\n\n'
           || E'Obrigada pelo contato e ótimas compras no {{merchant.name}}! 😊'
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

    jsonb_build_object(
      'id', 'objection_fee',
      'label', '9e. Objeção — Anuidade e taxas',
      'type', 'buttons',
      'text', E'Sua condição especial tem *anuidade isenta no 1º ano*! 🎉\n\n'
           || E'E lembrando: o *Programa Você Bem* não tem custo de adesão e o *Você Bem Saúde* é gratuito nos 6 primeiros meses.\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj2_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj2_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu')
      )
    ),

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

    jsonb_build_object(
      'id', 'objection_think',
      'label', '9h. Objeção — Vou pensar',
      'type', 'buttons',
      'text', E'Claro! Só te lembro que essa condição é válida por *7 dias*.\n\n'
           || E'Quer que eu te mande um lembrete amanhã ou prefere já garantir agora?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj5_yes', 'title', 'Garantir agora!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj5_remind', 'title', 'Me lembre amanhã', 'next', 'closing_reminder')
      )
    ),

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
           || E'💰 Limite: *R$ {{decision.limit_fmt}}*\n'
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

    jsonb_build_object(
      'id', 'closing_lgpd_declined',
      'label', '10b. Cancelado sem Opt-in',
      'type', 'terminal',
      'text', E'Tudo bem, {{lead.first_name}}! Respeitamos sua decisão e não daremos sequência à emissão.\n\n'
           || E'Quando quiser retomar, é só mandar *DESCONTO* por aqui. Boas compras! 🧡'
    ),

    -- Escolha 11a ou 11b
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

    -- Passo 11b: Transferência para Consultor Afinz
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
      'complete_status', 'auto',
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

  UPDATE public.journey_definitions
  SET steps = v_steps,
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_hirota_organic';
END $$;
