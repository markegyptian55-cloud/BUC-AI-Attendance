-- Migration 0002: Zero-Trust RLS Policies, Profile Bootstrap RPC, Private Storage & Realtime
-- Safe non-destructive DDL (no DROP statements, no auth.users system trigger).

CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT role FROM public.profiles WHERE id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION private.current_student_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT id FROM public.students WHERE profile_id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE((SELECT role = 'admin' FROM public.profiles WHERE id = (SELECT auth.uid())), FALSE);
$$;

CREATE OR REPLACE FUNCTION private.is_operator_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE((SELECT role IN ('operator', 'admin') FROM public.profiles WHERE id = (SELECT auth.uid())), FALSE);
$$;

CREATE OR REPLACE FUNCTION private.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE((SELECT role IN ('teacher', 'operator', 'admin') FROM public.profiles WHERE id = (SELECT auth.uid())), FALSE);
$$;

-- Lock profiles.role against client self-escalation
CREATE OR REPLACE FUNCTION private.prevent_role_self_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
        IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_admin() THEN
            RAISE EXCEPTION 'Forbidden: role changes require administrator privileges.';
        END IF;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DO $$ BEGIN
    CREATE TRIGGER trg_profiles_lock_role
        BEFORE UPDATE ON public.profiles
        FOR EACH ROW
        EXECUTE FUNCTION private.prevent_role_self_escalation();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Idempotent authenticated user profile & gate-student claim RPC (called on sign-in/callback)
CREATE OR REPLACE FUNCTION public.ensure_user_profile(
    p_full_name TEXT DEFAULT NULL,
    p_avatar_url TEXT DEFAULT NULL,
    p_university_student_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT;
    v_name TEXT;
    v_role public.user_role;
    v_student RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    v_email := COALESCE(v_email, v_uid::text || '@buc.local');
    v_name := COALESCE(NULLIF(TRIM(COALESCE(p_full_name, '')), ''), split_part(v_email, '@', 1));

    INSERT INTO public.profiles (id, full_name, email, role, avatar_url)
    VALUES (v_uid, v_name, v_email, 'student', p_avatar_url)
    ON CONFLICT (id) DO UPDATE SET
        full_name = COALESCE(NULLIF(TRIM(COALESCE(p_full_name, '')), ''), public.profiles.full_name),
        avatar_url = COALESCE(p_avatar_url, public.profiles.avatar_url),
        updated_at = now();

    SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

    UPDATE public.students
    SET profile_id = v_uid,
        email = COALESCE(public.students.email, v_email),
        updated_at = now()
    WHERE profile_id IS NULL
      AND (
          lower(email) = lower(v_email)
          OR (NULLIF(TRIM(COALESCE(p_university_student_number, '')), '') IS NOT NULL
              AND university_student_number = TRIM(p_university_student_number))
      );

    SELECT id, university_student_number, enrollment_status, attendance_points, warning_level
    INTO v_student
    FROM public.students
    WHERE profile_id = v_uid;

    RETURN jsonb_build_object(
        'id', v_uid,
        'email', v_email,
        'full_name', v_name,
        'role', v_role,
        'student', CASE WHEN v_student IS NOT NULL THEN to_jsonb(v_student) ELSE NULL END
    );
END;
$$;

-- Enable RLS across ALL 16 public tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_samples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classrooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teaching_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.camera_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    CREATE POLICY "profiles_select" ON public.profiles
        FOR SELECT TO authenticated
        USING (id = (SELECT auth.uid()) OR private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "profiles_update_self" ON public.profiles
        FOR UPDATE TO authenticated
        USING (id = (SELECT auth.uid()) OR private.is_admin())
        WITH CHECK (id = (SELECT auth.uid()) OR private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "students_select" ON public.students
        FOR SELECT TO authenticated
        USING (profile_id = (SELECT auth.uid()) OR private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "students_insert_self_or_staff" ON public.students
        FOR INSERT TO authenticated
        WITH CHECK (
            (profile_id = (SELECT auth.uid()) AND enrollment_status IN ('unregistered', 'pending'))
            OR private.is_operator_or_admin()
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "students_update_staff_or_self" ON public.students
        FOR UPDATE TO authenticated
        USING (profile_id = (SELECT auth.uid()) OR private.is_admin())
        WITH CHECK (
            private.is_admin()
            OR (profile_id = (SELECT auth.uid()) AND enrollment_status IN ('unregistered', 'pending'))
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "face_enrollments_select" ON public.face_enrollments
        FOR SELECT TO authenticated
        USING (student_id = private.current_student_id() OR private.is_operator_or_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "face_enrollments_insert" ON public.face_enrollments
        FOR INSERT TO authenticated
        WITH CHECK (student_id = private.current_student_id() OR private.is_operator_or_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "face_enrollments_update_admin" ON public.face_enrollments
        FOR UPDATE TO authenticated
        USING (private.is_admin())
        WITH CHECK (private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "face_samples_select" ON public.face_samples
        FOR SELECT TO authenticated
        USING (
            EXISTS (
                SELECT 1 FROM public.face_enrollments fe
                WHERE fe.id = enrollment_id
                  AND (fe.student_id = private.current_student_id() OR private.is_operator_or_admin())
            )
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "face_samples_insert" ON public.face_samples
        FOR INSERT TO authenticated
        WITH CHECK (
            EXISTS (
                SELECT 1 FROM public.face_enrollments fe
                WHERE fe.id = enrollment_id
                  AND (fe.student_id = private.current_student_id() OR private.is_operator_or_admin())
            )
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "face_embeddings_deny_select" ON public.face_embeddings
        FOR SELECT TO authenticated USING (FALSE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "face_embeddings_deny_write" ON public.face_embeddings
        FOR ALL TO authenticated USING (FALSE) WITH CHECK (FALSE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "courses_select_auth" ON public.courses FOR SELECT TO authenticated USING (TRUE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "courses_manage_admin" ON public.courses FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "classrooms_select_auth" ON public.classrooms FOR SELECT TO authenticated USING (TRUE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "classrooms_manage_admin" ON public.classrooms FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "class_sessions_select_auth" ON public.class_sessions FOR SELECT TO authenticated USING (TRUE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "class_sessions_manage_staff" ON public.class_sessions
        FOR ALL TO authenticated USING (private.is_admin() OR teacher_profile_id = (SELECT auth.uid()))
        WITH CHECK (private.is_admin() OR teacher_profile_id = (SELECT auth.uid()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "course_enrollments_select" ON public.course_enrollments
        FOR SELECT TO authenticated USING (student_id = private.current_student_id() OR private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "course_enrollments_write" ON public.course_enrollments
        FOR ALL TO authenticated
        USING (student_id = private.current_student_id() OR private.is_operator_or_admin())
        WITH CHECK (student_id = private.current_student_id() OR private.is_operator_or_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "teaching_assignments_select" ON public.teaching_assignments FOR SELECT TO authenticated USING (TRUE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "teaching_assignments_admin" ON public.teaching_assignments
        FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "camera_devices_select" ON public.camera_devices
        FOR SELECT TO authenticated USING (private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "camera_devices_manage" ON public.camera_devices
        FOR ALL TO authenticated USING (private.is_operator_or_admin()) WITH CHECK (private.is_operator_or_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "attendance_events_select" ON public.attendance_events
        FOR SELECT TO authenticated USING (student_id = private.current_student_id() OR private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "attendance_events_staff_insert" ON public.attendance_events
        FOR INSERT TO authenticated WITH CHECK (private.is_operator_or_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "attendance_records_select" ON public.attendance_records
        FOR SELECT TO authenticated USING (student_id = private.current_student_id() OR private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "attendance_records_teacher_update" ON public.attendance_records
        FOR UPDATE TO authenticated
        USING (
            private.is_admin()
            OR EXISTS (
                SELECT 1 FROM public.class_sessions cs
                WHERE cs.id = class_session_id AND cs.teacher_profile_id = (SELECT auth.uid())
            )
        )
        WITH CHECK (
            private.is_admin()
            OR EXISTS (
                SELECT 1 FROM public.class_sessions cs
                WHERE cs.id = class_session_id AND cs.teacher_profile_id = (SELECT auth.uid())
            )
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "access_disputes_select" ON public.access_disputes
        FOR SELECT TO authenticated USING (student_id = private.current_student_id() OR private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "access_disputes_insert" ON public.access_disputes
        FOR INSERT TO authenticated WITH CHECK (student_id = private.current_student_id() OR private.is_operator_or_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "access_disputes_update_staff" ON public.access_disputes
        FOR UPDATE TO authenticated USING (private.is_staff()) WITH CHECK (private.is_staff());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "admin_notifications_staff" ON public.admin_notifications
        FOR ALL TO authenticated USING (private.is_staff()) WITH CHECK (private.is_admin() OR private.is_operator_or_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "audit_logs_admin" ON public.audit_logs
        FOR SELECT TO authenticated USING (private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('enrollment-images', 'enrollment-images', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
    CREATE POLICY "enrollment_images_select" ON storage.objects
        FOR SELECT TO authenticated
        USING (
            bucket_id = 'enrollment-images'
            AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR private.is_operator_or_admin())
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "enrollment_images_insert" ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (
            bucket_id = 'enrollment-images'
            AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR private.is_operator_or_admin())
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "enrollment_images_update" ON storage.objects
        FOR UPDATE TO authenticated
        USING (
            bucket_id = 'enrollment-images'
            AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR private.is_admin())
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "enrollment_images_delete" ON storage.objects
        FOR DELETE TO authenticated
        USING (
            bucket_id = 'enrollment-images'
            AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR private.is_admin())
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['attendance_events', 'attendance_records', 'admin_notifications', 'access_disputes']
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        END IF;
    END LOOP;
END $$;
