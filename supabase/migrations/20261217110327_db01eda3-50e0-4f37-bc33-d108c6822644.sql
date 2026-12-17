REVOKE ALL ON FUNCTION public.handle_owner_email_confirmed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_owner_email_confirmed() TO service_role;