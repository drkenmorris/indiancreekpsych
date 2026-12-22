-- Require MFA for administrator-wide profile and newsletter reads.
-- Preserve each authenticated account's existing own-row policies.
DO $guard$
BEGIN
  IF (SELECT count(*) FROM pg_policies
      WHERE schemaname = 'public'
        AND (tablename,policyname) IN (('profiles','profiles_admin_select'),
          ('newsletter_subscriptions','newsletter_admin_select'))
        AND cmd = 'SELECT' AND permissive = 'PERMISSIVE'
        AND roles = ARRAY['authenticated'::name]
        AND qual = '( SELECT private.current_user_is_admin() AS current_user_is_admin)'
        AND with_check IS NULL) <> 2 THEN
    RAISE EXCEPTION 'Unexpected baseline administrator policies; stop and reconcile';
  END IF;
  IF (SELECT count(*) FROM pg_policies
      WHERE schemaname = 'public'
        AND (tablename,policyname) IN (('profiles','profiles_select_own'),
          ('newsletter_subscriptions','newsletter_select_own'))
        AND cmd = 'SELECT' AND permissive = 'PERMISSIVE'
        AND roles = ARRAY['authenticated'::name]) <> 2 THEN
    RAISE EXCEPTION 'Expected own-row policies missing; stop and reconcile';
  END IF;
  ALTER POLICY profiles_admin_select ON public.profiles
    USING ((SELECT private.current_user_is_admin())
           AND (SELECT auth.jwt()->>'aal') = 'aal2');
  ALTER POLICY newsletter_admin_select ON public.newsletter_subscriptions
    USING ((SELECT private.current_user_is_admin())
           AND (SELECT auth.jwt()->>'aal') = 'aal2');
END;
$guard$;
