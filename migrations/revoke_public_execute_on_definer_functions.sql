-- Applied to production 13 Dec 2026 (Supabase migration
-- revoke_public_execute_on_definer_functions).
--
-- These SECURITY DEFINER functions were callable by anyone through
-- /rest/v1/rpc with the public anon key, which ships in the browser bundle.
-- decrement_credits(user_id, amount) with a NEGATIVE amount added credits to
-- any user id, i.e. unlimited paid checks for free.
--
-- The app only calls them with the service-role key (lib/supabase-admin:
-- app/api/validate/route.ts, lib/services/checkProcessingService.ts).
-- handle_new_user runs as a trigger, and Postgres does not check EXECUTE when
-- a trigger fires. rls_auto_enable is an event trigger.
--
-- Verified after applying: anon/authenticated get "permission denied",
-- service_role reaches the function body, on_auth_user_created stays enabled.

revoke execute on function public.decrement_credits(uuid, integer) from public, anon, authenticated;
revoke execute on function public.cleanup_expired_checks() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

grant execute on function public.decrement_credits(uuid, integer) to service_role;
grant execute on function public.cleanup_expired_checks() to service_role;
