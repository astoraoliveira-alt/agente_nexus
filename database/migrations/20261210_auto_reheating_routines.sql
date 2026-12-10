-- =============================================================================
-- Migration: Automated Daily (3x/day) + Friday Weekly Super Reheating Routines
-- Date: 2026-12-10
-- Schedule (BRT = UTC-3):
--   - Daily 10:00 BRT (Mon-Fri): 0 13 * * 1-5
--   - Daily 14:30 BRT (Mon-Fri): 30 17 * * 1-5
--   - Daily 18:30 BRT (Mon-Thu): 30 21 * * 1-4
--   - Friday Super 18:30 BRT (Fri): 30 21 * * 5
-- =============================================================================

CREATE OR REPLACE FUNCTION public.run_daily_reheating_routine(
    p_tenant_id uuid DEFAULT 'd290f1ee-6c54-4b01-90e6-d701748f0851'::uuid,
    p_mode text DEFAULT 'daily'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_lookback interval := CASE WHEN lower(coalesce(p_mode, 'daily')) = 'friday_super' THEN interval '7 days' ELSE interval '3 days' END;
    v_cooldown interval := CASE WHEN lower(coalesce(p_mode, 'daily')) = 'friday_super' THEN interval '6 hours' ELSE interval '12 hours' END;
    v_template_id text := '7376be0b-88e1-482b-b017-234aa8992d03';
    v_content text := E'Você pode ter *Capital de Giro* usando seus recebíveis futuros como garantia.\n\n-Taxas competitivas;\n-Valores entre 20 e 500 mil reais;\n-Contratação em 24h.\n\n*Vamos fazer uma simulação sem compromisso?*';
    v_img text := 'https://image.mktticket.com.br/lib/fe8e13727663077a71/m/1/a7c6b4e9-a77d-4d2b-ad4e-960e98c2c275.png';
    v_now timestamptz := now();
    v_batch_id uuid := gen_random_uuid();
    v_total_enqueued int := 0;
    v_camp_row record;
BEGIN
    WITH blocked_phones AS (
        SELECT DISTINCT regexp_replace(al.whatsapp, '\D', '', 'g') AS clean_phone
        FROM public.agent_leads al
        WHERE al.tenant_id = p_tenant_id
          AND (
              al.metadata->>'fiserv_status' IN ('comite_approved', 'approved', 'pre_approved', 'won', 'formalization', 'comite_rejected', 'rejected', 'declined', 'denied', 'lost')
              OR lower(coalesce(al.metadata->>'formalization_status', '')) IN ('formalized', 'formalizado', 'won', 'concluido', 'desistencia', 'cancelled')
          )
        UNION
        SELECT DISTINCT regexp_replace(c.user_identifier, '\D', '', 'g') AS clean_phone
        FROM public.conversations c
        WHERE c.tenant_id = p_tenant_id
          AND (
              c.assigned_operator_id IS NOT NULL
              OR c.status = 'human_active'
              OR c.metadata->>'current_step' IN ('recusa_analise', 'desistencia_cliente', 'optin_recusado', 'finalizacao_sucesso', 'stop_flow')
          )
    ),
    eligible AS (
        SELECT DISTINCT ON (regexp_replace(oq.contact_phone, '\D', '', 'g'))
            oq.id AS oq_id
        FROM public.outbound_queue oq
        JOIN public.campaigns camp ON camp.id = oq.campaign_id
        WHERE oq.tenant_id = p_tenant_id
          AND camp.status = 'active'
          AND camp.start_date >= ((v_now AT TIME ZONE 'America/Sao_Paulo')::date - v_lookback)
          AND camp.start_date <= (v_now AT TIME ZONE 'America/Sao_Paulo')::date
          AND oq.status IN ('sent', 'delivered', 'read')
          AND coalesce(oq.response_detected, false) = false
          AND length(regexp_replace(oq.contact_phone, '\D', '', 'g')) >= 13
          AND (oq.reengagement_last_sent_at IS NULL OR oq.reengagement_last_sent_at < v_now - v_cooldown)
          AND (oq.sent_at IS NULL OR oq.sent_at < v_now - interval '4 hours')
          AND NOT EXISTS (
              SELECT 1 FROM blocked_phones bp
              WHERE bp.clean_phone = regexp_replace(oq.contact_phone, '\D', '', 'g')
          )
        ORDER BY regexp_replace(oq.contact_phone, '\D', '', 'g'), oq.created_at DESC
        LIMIT CASE WHEN lower(coalesce(p_mode, 'daily')) = 'friday_super' THEN 2500 ELSE 1000 END
    ),
    upd AS (
        UPDATE public.outbound_queue oq
        SET
            status = 'pending',
            retry_count = 0,
            scheduled_at = v_now,
            reengagement_attempt_count = coalesce(oq.reengagement_attempt_count, 0) + 1,
            reengagement_last_sent_at = v_now,
            error_message = NULL,
            metadata = coalesce(oq.metadata, '{}'::jsonb) || jsonb_build_object(
                'template_id', v_template_id,
                'content', v_content,
                'zenvia_image_url', v_img,
                'is_reengagement', true,
                'reengagement_batch_id', v_batch_id::text,
                'reengagement_scheduled_at', v_now,
                'auto_routine_mode', p_mode
            )
        FROM eligible e
        WHERE oq.id = e.oq_id
        RETURNING oq.id, oq.campaign_id
    )
    SELECT count(*) INTO v_total_enqueued FROM upd;

    -- Garantir janela noturna aberta caso seja o disparo das 18h30
    UPDATE public.campaigns c
    SET
        end_time = GREATEST(coalesce(c.end_time, '18:00'), '21:00'),
        end_date = COALESCE(GREATEST(c.end_date, (v_now AT TIME ZONE 'America/Sao_Paulo')::date + 2), (v_now AT TIME ZONE 'America/Sao_Paulo')::date + 2)
    WHERE c.id IN (
        SELECT DISTINCT oq.campaign_id
        FROM public.outbound_queue oq
        WHERE oq.tenant_id = p_tenant_id
          AND oq.status = 'pending'
          AND oq.metadata->>'reengagement_batch_id' = v_batch_id::text
    );

    -- Registrar auditoria em campaign_recovery_logs
    FOR v_camp_row IN
        SELECT oq.campaign_id, count(*) AS qtd
        FROM public.outbound_queue oq
        WHERE oq.tenant_id = p_tenant_id
          AND oq.metadata->>'reengagement_batch_id' = v_batch_id::text
        GROUP BY oq.campaign_id
    LOOP
        INSERT INTO public.campaign_recovery_logs (
            tenant_id,
            campaign_id,
            status,
            target_options,
            records_affected,
            started_at,
            completed_at,
            snapshot_before
        ) VALUES (
            p_tenant_id,
            v_camp_row.campaign_id,
            'completed',
            jsonb_build_array('auto_routine', p_mode, 'somente_celular', 'capital_de_giro_v3'),
            v_camp_row.qtd,
            v_now,
            v_now,
            jsonb_build_object(
                'batch_id', v_batch_id::text,
                'mode', p_mode,
                'enqueued', v_camp_row.qtd,
                'template_id', v_template_id
            )
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'mode', p_mode,
        'batch_id', v_batch_id,
        'enqueued', v_total_enqueued,
        'executed_at', v_now
    );
END;
$function$;

-- Agendamento automático via pg_cron (horários em UTC = BRT + 3h)
SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname IN (
    'reheating-daily-10h',
    'reheating-daily-14h30',
    'reheating-daily-18h30',
    'reheating-friday-super-18h30'
);

SELECT cron.schedule('reheating-daily-10h', '0 13 * * 1-5', $$SELECT public.run_daily_reheating_routine('d290f1ee-6c54-4b01-90e6-d701748f0851'::uuid, 'daily');$$);
SELECT cron.schedule('reheating-daily-14h30', '30 17 * * 1-5', $$SELECT public.run_daily_reheating_routine('d290f1ee-6c54-4b01-90e6-d701748f0851'::uuid, 'daily');$$);
SELECT cron.schedule('reheating-daily-18h30', '30 21 * * 1-4', $$SELECT public.run_daily_reheating_routine('d290f1ee-6c54-4b01-90e6-d701748f0851'::uuid, 'daily');$$);
SELECT cron.schedule('reheating-friday-super-18h30', '30 21 * * 5', $$SELECT public.run_daily_reheating_routine('d290f1ee-6c54-4b01-90e6-d701748f0851'::uuid, 'friday_super');$$);
