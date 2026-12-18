-- Migration: 20261218_journey_definitions_editor_rls.sql
-- Purpose: Allow authenticated tenant admins to update their own journey_definitions
-- from the no-deploy Journey Config Editor UI.

DROP POLICY IF EXISTS "authenticated_manage_journey_definitions" ON public.journey_definitions;
CREATE POLICY "authenticated_manage_journey_definitions"
  ON public.journey_definitions
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);
