-- Local mirror of remote Migrations 0003e + 0003f (harden RPC grants & crossing debounce)
-- Already applied remotely via supabase_mcp:apply_migration.

REVOKE ALL ON FUNCTION public.ensure_user_profile(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_user_profile(TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.student_enroll_course_smart(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_enroll_course_smart(UUID, UUID, UUID, TEXT) TO authenticated, service_role;
