-- Local mirror of remote Migration 0003g (security_and_concurrency_hardening)
-- Enforces student column locks, strict RLS policies, crossing concurrency locks, distinct 3-pose checks, and uncertain review RPC.

CREATE OR REPLACE FUNCTION private.protect_student_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') AND NOT private.is_admin() THEN
        IF NEW.enrollment_status IS DISTINCT FROM OLD.enrollment_status
           OR NEW.provisional_until IS DISTINCT FROM OLD.provisional_until
           OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
           OR NEW.denial_reason IS DISTINCT FROM OLD.denial_reason
           OR NEW.attendance_points IS DISTINCT FROM OLD.attendance_points
           OR NEW.warning_level IS DISTINCT FROM OLD.warning_level
           OR (OLD.university_student_number IS NOT NULL AND NEW.university_student_number IS DISTINCT FROM OLD.university_student_number)
        THEN
            RAISE EXCEPTION 'Forbidden: protected student status, points, and ID fields cannot be modified directly by client.';
        END IF;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DO $$ BEGIN
    CREATE TRIGGER trg_students_protect_columns
        BEFORE UPDATE ON public.students
        FOR EACH ROW
        EXECUTE FUNCTION private.protect_student_columns();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE public.face_embeddings
        ADD CONSTRAINT chk_face_embeddings_pose_label CHECK (pose_label IN ('center', 'left', 'right', 'up', 'down'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER POLICY "students_insert_self_or_staff" ON public.students
    WITH CHECK (
        (
            profile_id = (SELECT auth.uid())
            AND enrollment_status = 'unregistered'
            AND attendance_points = 100
            AND warning_level = 'none'
            AND suspension_reason IS NULL
            AND denial_reason IS NULL
        )
        OR private.is_operator_or_admin()
    );

ALTER POLICY "students_update_staff_or_self" ON public.students
    USING (profile_id = (SELECT auth.uid()) OR private.is_admin())
    WITH CHECK (
        private.is_admin()
        OR (profile_id = (SELECT auth.uid()) AND enrollment_status IN ('unregistered', 'pending'))
    );

ALTER POLICY "face_enrollments_insert" ON public.face_enrollments
    WITH CHECK (
        (
            student_id = private.current_student_id()
            AND status = 'pending'
            AND registered_by_role = 'student'
            AND id_card_verified = FALSE
            AND reviewed_by IS NULL
        )
        OR private.is_operator_or_admin()
    );

ALTER POLICY "course_enrollments_write" ON public.course_enrollments
    USING (private.is_admin())
    WITH CHECK (private.is_admin());

ALTER POLICY "attendance_records_teacher_update" ON public.attendance_records
    USING (private.is_admin())
    WITH CHECK (private.is_admin());

ALTER POLICY "access_disputes_update_staff" ON public.access_disputes
    USING (private.is_admin())
    WITH CHECK (private.is_admin());

ALTER POLICY "admin_notifications_staff" ON public.admin_notifications
    USING (private.is_operator_or_admin())
    WITH CHECK (private.is_operator_or_admin());

ALTER POLICY "enrollment_images_delete" ON storage.objects
    USING (
        bucket_id = 'enrollment-images'
        AND (
            (storage.foldername(name))[1] = (SELECT auth.uid())::text
            OR private.is_admin()
            OR EXISTS (
                SELECT 1
                FROM public.face_samples fs
                JOIN public.face_enrollments fe ON fe.id = fs.enrollment_id
                WHERE fs.private_storage_path = name
                  AND fe.student_id = private.current_student_id()
            )
        )
    );

CREATE OR REPLACE FUNCTION public.teacher_review_uncertain_event(
    p_event_id UUID,
    p_decision TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_ev RECORD;
    v_allowed BOOLEAN := FALSE;
BEGIN
    IF p_decision NOT IN ('manual_approved', 'manual_rejected') THEN
        RAISE EXCEPTION 'INVALID_DECISION: Must be manual_approved or manual_rejected.';
    END IF;

    SELECT ae.*, cs.course_id, cs.teacher_profile_id
    INTO v_ev
    FROM public.attendance_events ae
    LEFT JOIN public.class_sessions cs ON cs.id = ae.class_session_id
    WHERE ae.id = p_event_id
    FOR UPDATE OF ae;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_NOT_FOUND: Attendance crossing event does not exist.';
    END IF;

    IF v_uid IS NOT NULL THEN
        SELECT (
            private.is_admin()
            OR (
                private.current_user_role() = 'teacher'
                AND v_ev.class_session_id IS NOT NULL
                AND (
                    v_ev.teacher_profile_id = v_uid
                    OR EXISTS (
                        SELECT 1 FROM public.teaching_assignments ta
                        WHERE ta.course_id = v_ev.course_id AND ta.teacher_profile_id = v_uid
                    )
                )
            )
        ) INTO v_allowed;
        IF NOT v_allowed THEN
            RAISE EXCEPTION 'Forbidden: only assigned lecturer or admin can verify uncertain crossings.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    UPDATE public.attendance_events
    SET review_status = p_decision::public.review_status_enum,
        access_granted = (p_decision = 'manual_approved'),
        denial_reason = CASE WHEN p_decision = 'manual_approved' THEN NULL ELSE COALESCE(denial_reason, 'Rejected by Lecturer audit') END
    WHERE id = p_event_id;

    IF p_decision = 'manual_approved' AND v_ev.student_id IS NOT NULL AND v_ev.class_session_id IS NOT NULL THEN
        PERFORM public.teacher_override_attendance(
            v_ev.student_id,
            v_ev.class_session_id,
            'present',
            'Lecturer verified uncertain face crossing',
            0
        );
        UPDATE public.attendance_records
        SET first_entry_at = LEAST(COALESCE(first_entry_at, v_ev.event_timestamp), v_ev.event_timestamp)
        WHERE student_id = v_ev.student_id AND class_session_id = v_ev.class_session_id;
    END IF;

    RETURN jsonb_build_object(
        'event_id', p_event_id,
        'review_status', p_decision
    );
END;
$$;

REVOKE ALL ON FUNCTION public.teacher_review_uncertain_event(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teacher_review_uncertain_event(UUID, TEXT) TO authenticated, service_role;
