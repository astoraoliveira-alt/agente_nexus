-- =============================================================================
-- Migration: Dashboard Analytics Timeout Protection & Outbound Queue Index Cleanup
-- Date: 2026-11-30
-- Purpose:
--   1. Prevent PostgREST 8s authenticated statement_timeout (57014) on heavy
--      read-only dashboard RPCs during mass campaign dispatches by setting
--      explicit 30s statement_timeout per analytical RPC.
--   2. Drop strictly redundant duplicate indexes on outbound_queue to reduce
--      write amplification and WAL replication lag during mass dispatches.
-- =============================================================================

-- 1. Set explicit 30s statement_timeout on heavy analytical read-only RPCs
DO $$
DECLARE
    v_fn record;
BEGIN
    FOR v_fn IN
        SELECT p.oid::regprocedure AS fn_sig
        FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace
          AND p.proname IN (
              'get_credit_campaign_funnel_stats',
              'get_edenred_conversion_funnel',
              'get_dashboard_summary',
              'get_campaign_dashboard_stats',
              'get_campaign_metrics_v2',
              'get_sales_cockpit_leads',
              'get_reheating_and_reengagement_analytics'
          )
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET statement_timeout = ''30s''', v_fn.fn_sig);
    END LOOP;
END $$;

-- 2. Drop strictly redundant duplicate indexes on outbound_queue
--    (kept idx_oq_campaign_tenant which covers (campaign_id, tenant_id),
--     kept idx_outbound_queue_conversation_created which covers (conversation_id, created_at DESC))
DROP INDEX IF EXISTS public.idx_outbound_campaign;
DROP INDEX IF EXISTS public.idx_oq_conversation_id;
DROP INDEX IF EXISTS public.idx_outbound_queue_conversation;
DROP INDEX IF EXISTS public.idx_outbound_queue_conv_created_desc;
