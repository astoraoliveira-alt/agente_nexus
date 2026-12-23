-- ============================================================================
-- Migration: 20261223_hirota_journey1_hira_consultive_flow.sql
-- Purpose:
--   Update ONLY "Jornada 1 — Hirota" (retail_card_journey_hirota_organic):
--   1. Rename assistant persona from Bia -> Hira.
--   2. On Welcome -> "Agora não", ask the customer for the best day/time to
--      contact them (accepting quick buttons OR free text).
--   3. On Pre-Approved (and Approved after analysis), do NOT mention credit card
--      first: present the discount/benefits hook and ask if it makes sense.
--      Remove the "Quero pedir agora" shortcut button so benefits are always seen.
--   4. Split Step 9 into 2 consultive stages:
--      - Part 1 (Question 1): Supermarket + Você Bem discounts/benefits + objection handling.
--      - Part 2 (Questions 2 & 3 together): Card as benefit enabler + concrete offer
--        (limit, annual fee, due date) + full 5-objection handling.
--   5. Handle every "Não" path gracefully with targeted objections or rescheduling.
-- Strictly scoped to Jornada 1 — Hirota (Afinz). Zero impact on Jornada 2 or Edenred.
-- ============================================================================

DO $$
DECLARE
  v_afinz_id uuid := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
  v_steps jsonb;
BEGIN
  v_steps := jsonb_build_array(
    -- Passo 4: Boas-vindas Hira
    jsonb_build_object(
      'id', 'welcome',
      'label', '4. Boas-vindas (Hira)',
      'type', 'buttons',
      'text', E'Olá! 😊 Seja bem-vindo(a) ao atendimento do *{{merchant.name}}*!\n\n'
           || E'Eu sou a *Hira*, assistente virtual. Estou aqui para te ajudar a desbloquear descontos exclusivos nas suas próximas compras no {{merchant.name}}. 🛒\n\n'
           || E'Vi que você escaneou o QR Code no caixa — que bom! Clientes selecionados têm condições especiais para economizar no supermercado, na farmácia e em saúde.\n\n'
           || E'Leva menos de 5 minutinhos. Vamos ver qual condição está liberada para você?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'start_yes', 'title', 'Sim, quero ver!', 'next', 'registration_form'),
        jsonb_build_object('id', 'start_no', 'title', 'Agora não', 'next', 'schedule_best_time')
      )
    ),

    -- Passo 4b: Se clicar em "Agora não" -> pede melhor dia ou horário para contato
    jsonb_build_object(
      'id', 'schedule_best_time',
      'label', '4b. Agendar Melhor Dia/Horário',
      'type', 'buttons',
      'save_as', 'preferred_contact_time',
      'accept_free_text_next', 'closing_scheduled',
      'text', E'Sem problemas! 😊 Para eu não te atrapalhar agora, qual *dia ou horário* seria melhor para eu falar com você por aqui?\n\n'
           || E'Você pode escolher uma opção abaixo ou *digitar o dia e horário* que preferir:',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'time_tonight', 'title', 'Hoje à noite', 'value', 'Hoje à noite', 'next', 'closing_scheduled'),
        jsonb_build_object('id', 'time_tomorrow', 'title', 'Amanhã de manhã', 'value', 'Amanhã de manhã', 'next', 'closing_scheduled'),
        jsonb_build_object('id', 'time_weekend', 'title', 'No fim de semana', 'value', 'No fim de semana', 'next', 'closing_scheduled')
      )
    ),

    -- Confirmação de agendamento de melhor horário
    jsonb_build_object(
      'id', 'closing_scheduled',
      'label', '4c. Contato Agendado',
      'type', 'buttons',
      'text', E'Combinado! 📅 Anotei aqui para retomar com você em: *{{lead.preferred_contact_time}}*.\n\n'
           || E'Se quiser ver seus descontos antes disso, é só mandar a palavra *DESCONTO* aqui ou tocar no botão abaixo. Boas compras no {{merchant.name}}! 🧡',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'resume_desconto', 'title', 'Quero ver o DESCONTO agora', 'next', 'registration_form')
      )
    ),

    -- Passo 5: Identificação (Formulário Único Nome + CPF)
    jsonb_build_object(
      'id', 'registration_form',
      'label', '5. Identificação (Nome + CPF)',
      'type', 'form',
      'text', E'Oba! Então vamos lá 👇\n\n'
           || E'Para consultar os benefícios liberados para você, preciso de apenas 2 informações rápidas: seu *nome completo* e *CPF*.\n\n'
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

    -- ─── FLUXO NÃO CONHECIDO (Cliente não encontrado na base -> análise) ───
    jsonb_build_object(
      'id', 'not_found_intro',
      'label', '6a. Não Conhecido — Coleta Complementar',
      'type', 'buttons',
      'text', E'Obrigada, *{{lead.first_name}}*! 😊\n\n'
           || E'Ainda não encontramos seu CPF na nossa lista de benefícios pré-liberados de hoje, mas podemos fazer uma *análise rápida na hora* aqui mesmo pelo WhatsApp para liberar descontos exclusivos no *{{merchant.name}}*, farmácia e saúde!\n\n'
           || E'Só preciso de *2 perguntinhas rápidas*. Faz sentido fazermos agora?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'nf_start', 'title', 'Sim, fazer análise agora', 'next', 'not_found_income'),
        jsonb_build_object('id', 'nf_later', 'title', 'Agora não', 'next', 'schedule_best_time')
      )
    ),

    jsonb_build_object(
      'id', 'not_found_income',
      'label', '6b. Análise — Faixa de Renda',
      'type', 'buttons',
      'save_as', 'income_bracket',
      'text', E'Para encontrarmos a melhor condição para você, qual é a sua *faixa de renda mensal aproximada*?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'inc_1', 'title', 'Até R$ 1.500', 'value', 'ate_1500', 'next', 'not_found_has_card'),
        jsonb_build_object('id', 'inc_2', 'title', 'R$ 1.501 a R$ 3.000', 'value', '1501_3000', 'next', 'not_found_has_card'),
        jsonb_build_object('id', 'inc_3', 'title', 'Acima de R$ 3.000', 'value', 'acima_3000', 'next', 'not_found_has_card')
      )
    ),

    jsonb_build_object(
      'id', 'not_found_has_card',
      'label', '6c. Análise — Cartão Atual',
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
      'label', '6d. Análise — Autorização LGPD',
      'type', 'lgpd_consent',
      'text', E'Ótimo, *{{lead.first_name}}*! 🔒\n\n'
           || E'Para realizarmos a consulta do seu CPF junto à *Afinz* e verificar quais benefícios estão disponíveis para você, precisamos da sua autorização conforme a *LGPD*.\n\n'
           || E'Você autoriza essa consulta?\n_(Toque no botão abaixo ou digite *ACEITO*)_',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'lgpd_accept', 'title', '✅ Autorizar consulta', 'next', 'not_found_credit_check'),
        jsonb_build_object('id', 'lgpd_decline', 'title', '❌ Não autorizo', 'next', 'objection_lgpd_hesitation')
      )
    ),

    jsonb_build_object(
      'id', 'not_found_credit_check',
      'label', '6e. Análise — Motor de Crédito',
      'type', 'api_call',
      'text', E'Obrigada! ⏳ Estou consultando as condições disponíveis para você — leva apenas alguns segundos...',
      'transitions', jsonb_build_object(
        'approved', 'eligibility_approved_after_analysis',
        'pre_approved', 'eligibility_pre_approved',
        'denied', 'eligibility_not_pre_approved'
      )
    ),

    -- ─── PASSO 7 (PRÉ-APROVADO): Foco 100% em BENEFÍCIOS/DESCONTOS (sem falar em cartão ainda e SEM botão "Quero pedir agora") ───
    jsonb_build_object(
      'id', 'eligibility_pre_approved',
      'label', '7. Pré-Aprovado — Gancho de Benefícios',
      'type', 'buttons',
      'text', E'{{lead.first_name}}, tenho uma ótima notícia! 🎉\n\n'
           || E'Encontrei uma *condição especial pré-liberada* para você economizar nas suas próximas compras no *{{merchant.name}}* — com descontos exclusivos no supermercado e benefícios extras para o seu dia a dia (inclusive em farmácia e saúde para toda a família). 🛒💚\n\n'
           || E'Faz sentido eu te mostrar rapidinho como funcionam esses descontos?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'benefit_yes', 'title', 'Sim, faz sentido!', 'next', 'explain_step9_part1'),
        jsonb_build_object('id', 'benefit_no', 'title', 'Não tenho interesse', 'next', 'objection_initial_benefit')
      )
    ),

    -- Passo 7a (Aprovado após análise): também foca primeiro em benefícios sem pular
    jsonb_build_object(
      'id', 'eligibility_approved_after_analysis',
      'label', '7a. Aprovado — Gancho de Benefícios',
      'type', 'buttons',
      'text', E'{{lead.first_name}}, tenho uma ótima notícia! 🎉\n\n'
           || E'Sua consulta foi *aprovada* e liberamos uma *condição especial* para você economizar nas suas próximas compras no *{{merchant.name}}*, com descontos exclusivos no supermercado e benefícios extras em farmácia e saúde para toda a família. 🛒💚\n\n'
           || E'Faz sentido eu te mostrar rapidinho como funcionam esses descontos?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'benefit_yes', 'title', 'Sim, faz sentido!', 'next', 'explain_step9_part1'),
        jsonb_build_object('id', 'benefit_no', 'title', 'Não tenho interesse', 'next', 'objection_initial_benefit')
      )
    ),

    -- Tratativa de Objeção quando clica "Não tenho interesse" logo no gancho de benefícios
    jsonb_build_object(
      'id', 'objection_initial_benefit',
      'label', '7b. Objeção — Não tenho interesse inicial',
      'type', 'buttons',
      'text', E'Entendo perfeitamente, {{lead.first_name}}! 😊 Só para eu te ajudar melhor: você não tem interesse porque acha que vai dar trabalho, não quer custo extra ou está sem tempo agora?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'init_obj_cost', 'title', 'Não quero custo/taxas', 'next', 'objection_init_cost_reply'),
        jsonb_build_object('id', 'init_obj_time', 'title', 'Estou sem tempo agora', 'next', 'schedule_best_time'),
        jsonb_build_object('id', 'init_obj_see', 'title', 'Pode me mostrar rapidinho', 'next', 'explain_step9_part1')
      )
    ),

    jsonb_build_object(
      'id', 'objection_init_cost_reply',
      'label', '7c. Contorno — Sem custo de adesão',
      'type', 'buttons',
      'text', E'Super justo perguntar isso! 💚 Conhecer os descontos não gera nenhum compromisso, o *Programa Você Bem* não tem custo de adesão e a sua condição especial tem *anuidade isenta no 1º ano*.\n\n'
           || E'Posso te mostrar em 30 segundos quais são os descontos liberados para você?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'init_cost_yes', 'title', 'Sim, pode mostrar!', 'next', 'explain_step9_part1'),
        jsonb_build_object('id', 'init_cost_later', 'title', 'Prefiro ver outro dia', 'next', 'schedule_best_time')
      )
    ),

    -- ─── PASSO 9 — PERGUNTA 1: Explicação dos Descontos e Benefícios (+ Objeção) ───
    jsonb_build_object(
      'id', 'explain_step9_part1',
      'label', '9.1. Benefícios e Descontos (Pergunta 1)',
      'type', 'buttons',
      'text', E'Ótimo, {{lead.first_name}}! Olha tudo o que essa condição desbloqueia para você economizar no dia a dia 👇\n\n'
           || E'🛒 *No {{merchant.name}}:* descontos e ofertas exclusivas nas lojas físicas e no e-commerce, além de parcelamento facilitado nas suas compras.\n'
           || E'💊 *Você Bem Farmácia:* até *70% de desconto* em medicamentos genéricos.\n'
           || E'🩺 *Você Bem Saúde:* consultas a partir de *R$ 50* e exames a partir de *R$ 10* para toda a família (gratuito nos 6 primeiros meses).\n'
           || E'📚 *Educação e Leitura:* mais de 500 cursos com desconto a partir de 40%, sem custo de adesão.\n\n'
           || E'Esses descontos e benefícios fazem sentido para a sua rotina?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'p1_yes', 'title', 'Sim, faz muito sentido!', 'next', 'explain_step9_part2'),
        jsonb_build_object('id', 'p1_no', 'title', 'Não faz sentido / Dúvida', 'next', 'objection_part1_menu')
      )
    ),

    -- Tratativa de Objeção da Pergunta 1 (Benefícios)
    jsonb_build_object(
      'id', 'objection_part1_menu',
      'label', '9.1b. Objeção — Benefícios',
      'type', 'buttons',
      'text', E'Tudo bem, {{lead.first_name}}! Qual desses pontos te deixou em dúvida sobre os benefícios?\n\n_(Você também pode digitar qualquer dúvida livre aqui embaixo!)_',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'p1_obj_rare', 'title', 'Compro pouco no mercado', 'next', 'objection_part1_rare'),
        jsonb_build_object('id', 'p1_obj_health', 'title', 'Já tenho plano/farmácia', 'next', 'objection_part1_health'),
        jsonb_build_object('id', 'p1_obj_time', 'title', 'Prefiro ver depois', 'next', 'schedule_best_time')
      )
    ),

    jsonb_build_object(
      'id', 'objection_part1_rare',
      'label', '9.1c. Contorno — Compra pouco',
      'type', 'buttons',
      'text', E'Mesmo comprando só de vez em quando no *{{merchant.name}}*, você aproveita os descontos sempre que passar por lá — e fora do mercado ainda tem economia em farmácia, saúde e uso em qualquer estabelecimento. 😉\n\n'
           || E'Posso te mostrar agora como funciona a ativação e qual é a sua oferta?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'p1_rare_yes', 'title', 'Sim, pode mostrar!', 'next', 'explain_step9_part2'),
        jsonb_build_object('id', 'p1_rare_no', 'title', 'Ver outro dia', 'next', 'schedule_best_time')
      )
    ),

    jsonb_build_object(
      'id', 'objection_part1_health',
      'label', '9.1d. Contorno — Já tem plano/farmácia',
      'type', 'buttons',
      'text', E'Que bom que você já tem! O legal é que o *Programa Você Bem* não tem custo de adesão e pode ser usado também por familiares ou para descontos extras em genéricos e cursos — além das ofertas exclusivas direto no caixa do *{{merchant.name}}*. 💚\n\n'
           || E'Quer ver agora como funciona para habilitar esses descontos e qual é a sua oferta?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'p1_health_yes', 'title', 'Sim, quero ver a oferta!', 'next', 'explain_step9_part2'),
        jsonb_build_object('id', 'p1_health_no', 'title', 'Ver outro dia', 'next', 'schedule_best_time')
      )
    ),

    -- ─── PASSO 9 — PERGUNTAS 2 E 3 JUNTAS: Produto Habilitador (Cartão) + Oferta Efetiva (+ Objeções) ───
    jsonb_build_object(
      'id', 'explain_step9_part2',
      'label', '9.2. Cartão Habilitador + Oferta (Perguntas 2 e 3)',
      'type', 'buttons',
      'text', E'Perfeito! Agora te explico como você habilita esses descontos e qual é a sua oferta exclusiva 👇\n\n'
           || E'💳 *Como funciona o produto:* todos esses descontos são liberados através do *Cartão {{merchant.name}} Afinz Visa Platinum*. Assim que aprovado, você já pode usar o cartão virtual pelo app Afinz, pagar suas compras no {{merchant.name}} com descontos e parcelamento, e fora do mercado ele é um Visa internacional completo (qualquer loja física ou online, Banco24Horas e pagamento de contas).\n\n'
           || E'✨ *Sua oferta efetiva:*\n'
           || E'• 💰 Limite liberado de *R$ {{decision.limit_fmt}}*\n'
           || E'• 📅 Anuidade *isenta no 1º ano*\n'
           || E'• 🗓️ Vencimento no dia que você preferir\n'
           || E'• 🎁 Programa Você Bem sem custo de adesão\n\n'
           || E'Ficou alguma dúvida ou podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'offer_accept', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'offer_doubts', 'title', 'Não / Tenho dúvidas', 'next', 'objection_menu')
      )
    ),

    -- Menu de Objeções das Perguntas 2 e 3 (todas as 5 objeções da planilha)
    jsonb_build_object(
      'id', 'objection_menu',
      'label', '9.2b. Menu de Objeções (Cartão e Oferta)',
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
      'label', '9.2c. Outras Objeções',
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
      'label', '9.2d. Objeção — Já tenho cartão',
      'type', 'buttons',
      'text', E'Entendo, {{lead.first_name}}! Muita gente usa o *{{merchant.name}} Afinz* como o “cartão do mercado”, justamente para concentrar as compras do mês e aproveitar descontos exclusivos que outros cartões não dão.\n\n'
           || E'E os descontos em farmácia e saúde valem para toda a família. 😉\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj1_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj1_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu'),
        jsonb_build_object('id', 'obj1_later', 'title', 'Prefiro ver outro dia', 'next', 'schedule_best_time')
      )
    ),

    jsonb_build_object(
      'id', 'objection_fee',
      'label', '9.2e. Objeção — Anuidade e taxas',
      'type', 'buttons',
      'text', E'Sua condição especial tem *anuidade isenta no 1º ano*! 🎉\n\n'
           || E'E lembrando: o *Programa Você Bem* não tem custo de adesão e o *Você Bem Saúde* é gratuito nos 6 primeiros meses.\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj2_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj2_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu'),
        jsonb_build_object('id', 'obj2_later', 'title', 'Prefiro ver outro dia', 'next', 'schedule_best_time')
      )
    ),

    jsonb_build_object(
      'id', 'objection_debt',
      'label', '9.2f. Objeção — Medo de endividamento',
      'type', 'buttons',
      'text', E'Super justo! Pelo *app Afinz* você acompanha seus gastos e o limite disponível em tempo real, e pode bloquear o cartão quando quiser.\n\n'
           || E'A ideia é usar nas compras que você já faz no {{merchant.name}} e pagar menos por elas. 💚\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj3_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj3_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu'),
        jsonb_build_object('id', 'obj3_later', 'title', 'Prefiro ver outro dia', 'next', 'schedule_best_time')
      )
    ),

    jsonb_build_object(
      'id', 'objection_security',
      'label', '9.2g. Objeção — Segurança dos dados',
      'type', 'buttons',
      'text', E'Sim! Este é o canal oficial *{{merchant.name}} + Afinz* e seus dados são tratados conforme a *LGPD*.\n\n'
           || E'Importante: nunca pedimos senha ou código de segurança pelo WhatsApp. 🔒\n\n'
           || E'Podemos seguir com o seu pedido?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj4_yes', 'title', 'Sim, quero meu cartão!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj4_other', 'title', 'Tenho outra dúvida', 'next', 'objection_menu'),
        jsonb_build_object('id', 'obj4_later', 'title', 'Prefiro ver outro dia', 'next', 'schedule_best_time')
      )
    ),

    jsonb_build_object(
      'id', 'objection_think',
      'label', '9.2h. Objeção — Vou pensar',
      'type', 'buttons',
      'text', E'Claro! Só te lembro que essa condição é válida por *7 dias*.\n\n'
           || E'Quer escolher um dia/horário para eu te lembrar ou prefere já garantir agora?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'obj5_yes', 'title', 'Garantir agora!', 'value', 'open_credit', 'save_as', 'selected_product', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'obj5_schedule', 'title', 'Escolher dia/horário', 'next', 'schedule_best_time')
      )
    ),

    -- ─── FLUXO RECUSADO (Revisado com benefícios reais da planilha) ───
    jsonb_build_object(
      'id', 'eligibility_not_pre_approved',
      'label', '7d. Recusado (Clube de Vantagens & Retomada)',
      'type', 'terminal',
      'complete_status', 'denied',
      'text', E'{{lead.first_name}}, obrigada pelo seu interesse nos benefícios do *{{merchant.name}}*! 🧡\n\n'
           || E'Neste momento, não encontramos uma oferta de cartão disponível para o seu perfil — nossas análises são atualizadas periodicamente e você poderá consultar novamente em breve aqui mesmo pelo WhatsApp (é só mandar a palavra *DESCONTO*).\n\n'
           || E'💡 *Mas você já pode economizar hoje mesmo!*\n'
           || E'🛒 Cadastre-se gratuitamente no *Clube de Vantagens {{merchant.name}}* e informe seu CPF no caixa para aproveitar ofertas exclusivas de *até 50% de desconto* nas suas compras.\n\n'
           || E'📞 Se precisar de ajuda ou quiser conhecer outros serviços, fale com a Afinz pelo app ou WhatsApp *(11) 4090-1730*.\n\n'
           || E'Obrigada pelo contato e ótimas compras no {{merchant.name}}! 😊'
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
        jsonb_build_object('id', 'lgpd_decline', 'title', '❌ NÃO', 'next', 'objection_lgpd_hesitation')
      )
    ),

    -- Tratativa de Objeção quando clica em NÃO no Opt-in LGPD (antes de cancelar definitivamente)
    jsonb_build_object(
      'id', 'objection_lgpd_hesitation',
      'label', '10b. Objeção — Recusa no Opt-in LGPD',
      'type', 'buttons',
      'text', E'Sem problemas, {{lead.first_name}}! 🔒 Fique tranquilo(a): este é o canal oficial *{{merchant.name}} + Afinz* e seus dados só são usados com sua autorização, conforme a LGPD — nunca pedimos senha ou código de segurança.\n\n'
           || E'Você prefere tirar alguma dúvida, ver em outro horário ou cancelar mesmo por enquanto?',
      'buttons', jsonb_build_array(
        jsonb_build_object('id', 'lgpd_hes_back', 'title', 'Voltar e aceitar', 'next', 'formal_opt_in'),
        jsonb_build_object('id', 'lgpd_hes_time', 'title', 'Falar em outro horário', 'next', 'schedule_best_time'),
        jsonb_build_object('id', 'lgpd_hes_cancel', 'title', 'Cancelar por enquanto', 'next', 'closing_lgpd_declined')
      )
    ),

    jsonb_build_object(
      'id', 'closing_lgpd_declined',
      'label', '10c. Cancelado sem Opt-in',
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
           || E'Foi um prazer te atender! Aqui é a *Hira*, até já 👋\n\n'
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
           || E'Obrigada pela confiança e boas compras! — *Hira* 🧡'
    )
  );

  UPDATE public.journey_definitions
  SET steps = v_steps,
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_hirota_organic';
END $$;
