-- ============================================================================
-- Migration: 20261221_pre_approved_discounts_and_card_info.sql
-- Adds interactive "Entender os Descontos" and "Entender o Cartão" steps to
-- Afinz's Jornada 1 pre-approved flow so users can inspect product discounts
-- and card benefits before activating their pre-approved credit card.
-- Strictly scoped to Afinz tenant (ae4baaca-1e6e-486b-a878-2a42a4b27e88).
-- ============================================================================

DO $$
DECLARE
  v_afinz_id UUID := 'ae4baaca-1e6e-486b-a878-2a42a4b27e88';
  v_steps JSONB;
  v_new_steps JSONB := '[]'::jsonb;
  v_elem JSONB;
  v_has_discounts BOOLEAN := false;
  v_has_card_info BOOLEAN := false;
  v_discounts_step JSONB := jsonb_build_object(
    'id', 'pre_approved_discounts',
    'label', 'Pré-Aprovado — Entender os Descontos',
    'type', 'buttons',
    'text', E'🏷️ *Confira exemplos de descontos no {{merchant.name}} com o seu cartão:*\n\n'
         || E'• 🥬 *Hortifruti e Feira:* até *15% OFF* toda semana\n'
         || E'• 🥖 *Padaria e Açougue:* até *10% OFF* em itens selecionados\n'
         || E'• 🧴 *Limpeza e Higiene:* até *12% OFF* nas marcas parceiras\n'
         || E'• 🛒 *Mercearia e Bebidas:* preços exclusivos de clube direto no caixa\n'
         || E'• ✨ *Benefício principal:* *{{merchant.discount_rule}}*{{merchant.extra_benefit_block}}\n\n'
         || E'Os descontos entram automaticamente na hora de passar no caixa com o seu cartão. Vamos ativar?',
    'buttons', jsonb_build_array(
      jsonb_build_object(
        'id', 'disc_activate',
        'title', 'Ativar Cartão de Crédito',
        'value', 'open_credit',
        'save_as', 'selected_product',
        'next', 'pre_approved_lgpd'
      ),
      jsonb_build_object(
        'id', 'disc_see_card',
        'title', 'Entender o Cartão',
        'next', 'pre_approved_card_info'
      )
    )
  );
  v_card_info_step JSONB := jsonb_build_object(
    'id', 'pre_approved_card_info',
    'label', 'Pré-Aprovado — Entender o Cartão',
    'type', 'buttons',
    'text', E'💳 *Como funciona o seu Cartão de Crédito Afinz:*\n\n'
         || E'• 💰 *Limite pré-aprovado:* até *R$ {{decision.limit_fmt}}* pronto para liberar agora\n'
         || E'• 🌍 *Aceito em todo lugar:* use no *{{merchant.name}}* e em qualquer loja física ou online\n'
         || E'• 📱 *Tudo pelo celular:* acompanhe fatura, limite e compras no app, com pagamento por Pix ou boleto\n'
         || E'• ⚡ *Ativação rápida:* sem papelada e sem fila — confirmando aqui você já garante seus descontos\n\n'
         || E'Pronto para ativar seu cartão agora?',
    'buttons', jsonb_build_array(
      jsonb_build_object(
        'id', 'card_activate',
        'title', 'Ativar Cartão de Crédito',
        'value', 'open_credit',
        'save_as', 'selected_product',
        'next', 'pre_approved_lgpd'
      ),
      jsonb_build_object(
        'id', 'card_see_discounts',
        'title', 'Entender os Descontos',
        'next', 'pre_approved_discounts'
      )
    )
  );
BEGIN
  SELECT steps INTO v_steps
  FROM public.journey_definitions
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_1'
  LIMIT 1;

  IF v_steps IS NULL THEN
    RETURN;
  END IF;

  -- Check if steps already exist
  SELECT EXISTS(
    SELECT 1 FROM jsonb_array_elements(v_steps) e WHERE e->>'id' = 'pre_approved_discounts'
  ) INTO v_has_discounts;

  SELECT EXISTS(
    SELECT 1 FROM jsonb_array_elements(v_steps) e WHERE e->>'id' = 'pre_approved_card_info'
  ) INTO v_has_card_info;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(v_steps)
  LOOP
    IF v_elem->>'id' = 'pre_approved_offer' THEN
      v_elem := jsonb_set(
        v_elem,
        '{buttons}',
        jsonb_build_array(
          jsonb_build_object(
            'id', 'pre_choose_open',
            'title', 'Ativar Cartão de Crédito',
            'value', 'open_credit',
            'save_as', 'selected_product',
            'next', 'pre_approved_lgpd'
          ),
          jsonb_build_object(
            'id', 'pre_see_discounts',
            'title', 'Entender os Descontos',
            'next', 'pre_approved_discounts'
          ),
          jsonb_build_object(
            'id', 'pre_see_card',
            'title', 'Entender o Cartão',
            'next', 'pre_approved_card_info'
          )
        )
      );
      v_new_steps := v_new_steps || jsonb_build_array(v_elem);
      IF NOT v_has_discounts THEN
        v_new_steps := v_new_steps || jsonb_build_array(v_discounts_step);
      END IF;
      IF NOT v_has_card_info THEN
        v_new_steps := v_new_steps || jsonb_build_array(v_card_info_step);
      END IF;
    ELSIF v_elem->>'id' = 'pre_approved_discounts' THEN
      v_new_steps := v_new_steps || jsonb_build_array(v_discounts_step);
    ELSIF v_elem->>'id' = 'pre_approved_card_info' THEN
      v_new_steps := v_new_steps || jsonb_build_array(v_card_info_step);
    ELSE
      v_new_steps := v_new_steps || jsonb_build_array(v_elem);
    END IF;
  END LOOP;

  UPDATE public.journey_definitions
  SET steps = v_new_steps,
      updated_at = now()
  WHERE tenant_id = v_afinz_id
    AND journey_key = 'retail_card_journey_1';
END $$;
