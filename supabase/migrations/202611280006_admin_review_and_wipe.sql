-- Local mirror of remote Migration 0003d (admin_review_disputes_and_wipe)
-- Already applied remotely via supabase_mcp:apply_migration.

CREATE OR REPLACE FUNCTION public.admin_review_enrollment(
    p_enrollment_id UUID,
    p_decision TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_enr RECORD;
    v_status public.verification_status_enum;
    v_stu_status public.enrollment_status_enum;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_admin() THEN
            RAISE EXCEPTION 'Forbidden: administrator privileges required.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF p_decision NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION 'INVALID_DECISION: Decision must be approved or rejected.';
    END IF;

    IF p_decision = 'rejected' AND NULLIF(TRIM(COALESCE(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'REJECTION_REASON_REQUIRED: Provide an explicit reason so the student/gate displays why entry is denied.';
    END IF;

    SELECT * INTO v_enr FROM public.face_enrollments WHERE id = p_enrollment_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ENROLLMENT_NOT_FOUND: Target enrollment does not exist.';
    END IF;

    v_status := p_decision::public.verification_status_enum;
    v_stu_status := p_decision::public.enrollment_status_enum;

    UPDATE public.face_enrollments
    SET status = v_status,
        reviewed_by = v_uid,
        reviewed_at = now(),
        rejection_reason = CASE WHEN p_decision = 'rejected' THEN TRIM(p_reason) ELSE NULL END
    WHERE id = p_enrollment_id;

    UPDATE public.face_embeddings
    SET is_active = (p_decision = 'approved')
    WHERE enrollment_id = p_enrollment_id;

    UPDATE public.students
    SET enrollment_status = CASE WHEN enrollment_status = 'suspended' THEN 'suspended' ELSE v_stu_status END,
        provisional_until = NULL,
        denial_reason = CASE WHEN p_decision = 'rejected' THEN TRIM(p_reason) ELSE NULL END,
        updated_at = now()
    WHERE id = v_enr.student_id;

    UPDATE public.admin_notifications
    SET is_read = TRUE
    WHERE entity_id = p_enrollment_id AND entity_type = 'face_enrollment';

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'admin_review_enrollment_' || p_decision,
        'face_enrollment',
        p_enrollment_id,
        jsonb_build_object('student_id', v_enr.student_id, 'reason', p_reason)
    );

    RETURN jsonb_build_object(
        'enrollment_id', p_enrollment_id,
        'student_id', v_enr.student_id,
        'decision', p_decision,
        'reason', p_reason
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_enrollment(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_enrollment(UUID, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_student_suspension(
    p_student_id UUID,
    p_suspended BOOLEAN,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_has_approved BOOLEAN := FALSE;
    v_next_status public.enrollment_status_enum := 'unregistered';
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_admin() THEN
            RAISE EXCEPTION 'Forbidden: administrator privileges required.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF p_suspended AND NULLIF(TRIM(COALESCE(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'SUSPENSION_REASON_REQUIRED: Provide an explicit administrative reason shown if student attempts campus entry.';
    END IF;

    IF p_suspended THEN
        UPDATE public.students
        SET enrollment_status = 'suspended',
            suspension_reason = TRIM(p_reason),
            updated_at = now()
        WHERE id = p_student_id;
        v_next_status := 'suspended';
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.face_enrollments
            WHERE student_id = p_student_id AND status = 'approved'
        ) INTO v_has_approved;

        v_next_status := CASE WHEN v_has_approved THEN 'approved' ELSE 'pending' END;

        UPDATE public.students
        SET enrollment_status = v_next_status,
            suspension_reason = NULL,
            updated_at = now()
        WHERE id = p_student_id;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Student record not found.';
    END IF;

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        CASE WHEN p_suspended THEN 'student_suspended' ELSE 'student_unsuspended' END,
        'student',
        p_student_id,
        jsonb_build_object('reason', p_reason, 'new_status', v_next_status)
    );

    RETURN jsonb_build_object(
        'student_id', p_student_id,
        'suspended', p_suspended,
        'enrollment_status', v_next_status,
        'suspension_reason', CASE WHEN p_suspended THEN TRIM(p_reason) ELSE NULL END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_student_suspension(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_student_suspension(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_access_dispute(
    p_dispute_id UUID,
    p_resolution TEXT,
    p_reviewer_notes TEXT DEFAULT NULL,
    p_reassign_session_id UUID DEFAULT NULL,
    p_excuse_session BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_dispute RECORD;
    v_course_id UUID;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_staff() THEN
            RAISE EXCEPTION 'Forbidden: staff privileges required to resolve disputes.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF p_resolution NOT IN ('confirmed_student_right', 'confirmed_system_correct') THEN
        RAISE EXCEPTION 'INVALID_RESOLUTION: Must be confirmed_student_right or confirmed_system_correct.';
    END IF;

    SELECT * INTO v_dispute FROM public.access_disputes WHERE id = p_dispute_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DISPUTE_NOT_FOUND: Access dispute not found.';
    END IF;

    IF p_resolution = 'confirmed_student_right' THEN
        IF p_reassign_session_id IS NOT NULL THEN
            SELECT course_id INTO v_course_id FROM public.class_sessions WHERE id = p_reassign_session_id;
            IF v_course_id IS NOT NULL THEN
                UPDATE public.course_enrollments
                SET assigned_session_id = p_reassign_session_id
                WHERE student_id = v_dispute.student_id AND course_id = v_course_id;
            END IF;
        END IF;

        IF p_excuse_session AND v_dispute.class_session_id IS NOT NULL THEN
            INSERT INTO public.attendance_records (
                student_id, class_session_id, points_deducted, minutes_late, status,
                is_manually_corrected, correction_reason, corrected_by
            )
            VALUES (
                v_dispute.student_id,
                v_dispute.class_session_id,
                0,
                0,
                'excused',
                TRUE,
                'Dispute upheld: ' || COALESCE(NULLIF(TRIM(COALESCE(p_reviewer_notes, '')), ''), 'Administrative override'),
                v_uid
            )
            ON CONFLICT (student_id, class_session_id) DO UPDATE SET
                points_deducted = 0,
                minutes_late = 0,
                status = 'excused',
                is_manually_corrected = TRUE,
                correction_reason = EXCLUDED.correction_reason,
                corrected_by = v_uid,
                updated_at = now();

            PERFORM private.refresh_student_ladder(v_dispute.student_id);
        END IF;
    END IF;

    UPDATE public.access_disputes
    SET status = p_resolution::public.dispute_status_enum,
        reviewed_by = v_uid,
        reviewer_notes = NULLIF(TRIM(COALESCE(p_reviewer_notes, '')), ''),
        reassigned_session_id = p_reassign_session_id,
        reviewed_at = now()
    WHERE id = p_dispute_id;

    UPDATE public.admin_notifications
    SET is_read = TRUE
    WHERE entity_id = p_dispute_id AND entity_type = 'access_dispute';

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'dispute_' || p_resolution,
        'access_dispute',
        p_dispute_id,
        jsonb_build_object(
            'student_id', v_dispute.student_id,
            'reassign_session_id', p_reassign_session_id,
            'excuse_session', p_excuse_session,
            'notes', p_reviewer_notes
        )
    );

    RETURN jsonb_build_object(
        'dispute_id', p_dispute_id,
        'status', p_resolution,
        'reassigned_session_id', p_reassign_session_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.review_access_dispute(UUID, TEXT, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_access_dispute(UUID, TEXT, TEXT, UUID, BOOLEAN) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_student_biometrics(
    p_student_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_target_student UUID;
    v_paths TEXT[];
    v_zero_vec extensions.vector(512);
BEGIN
    IF v_uid IS NOT NULL THEN
        IF private.is_admin() AND p_student_id IS NOT NULL THEN
            v_target_student := p_student_id;
        ELSE
            v_target_student := private.current_student_id();
            IF p_student_id IS NOT NULL AND p_student_id <> v_target_student AND NOT private.is_admin() THEN
                RAISE EXCEPTION 'Forbidden: cannot erase another student''s biometric data.';
            END IF;
        END IF;
    ELSIF private.is_trusted_server() THEN
        v_target_student := p_student_id;
    ELSE
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF v_target_student IS NULL THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Student record not resolved.';
    END IF;

    SELECT COALESCE(array_agg(fs.private_storage_path) FILTER (WHERE fs.private_storage_path IS NOT NULL), ARRAY[]::TEXT[])
    INTO v_paths
    FROM public.face_samples fs
    JOIN public.face_enrollments fe ON fe.id = fs.enrollment_id
    WHERE fe.student_id = v_target_student;

    SELECT array_fill(0::real, ARRAY[512])::extensions.vector(512) INTO v_zero_vec;

    UPDATE public.face_embeddings
    SET embedding = v_zero_vec,
        is_active = FALSE,
        is_representative = FALSE
    WHERE student_id = v_target_student;

    UPDATE public.face_samples fs
    SET private_storage_path = NULL
    FROM public.face_enrollments fe
    WHERE fs.enrollment_id = fe.id AND fe.student_id = v_target_student;

    UPDATE public.face_enrollments
    SET status = 'rejected',
        rejection_reason = 'Biometric profile erased under Egypt PDP Law No. 151/2020 right to erasure.',
        reviewed_by = v_uid,
        reviewed_at = now()
    WHERE student_id = v_target_student;

    UPDATE public.students
    SET enrollment_status = CASE WHEN enrollment_status = 'suspended' THEN 'suspended'::public.enrollment_status_enum ELSE 'unregistered'::public.enrollment_status_enum END,
        provisional_until = NULL,
        updated_at = now()
    WHERE id = v_target_student;

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'biometrics_erased',
        'student',
        v_target_student,
        jsonb_build_object('cleared_storage_paths', v_paths)
    );

    RETURN jsonb_build_object(
        'student_id', v_target_student,
        'cleared_storage_paths', v_paths,
        'status', 'erased'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_student_biometrics(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_student_biometrics(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.teacher_override_attendance(
    p_student_id UUID,
    p_class_session_id UUID,
    p_new_status public.attendance_status_enum,
    p_correction_reason TEXT,
    p_points_deducted INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_allowed BOOLEAN := FALSE;
    v_deduct INT;
BEGIN
    IF v_uid IS NOT NULL THEN
        SELECT (
            private.is_admin()
            OR EXISTS (
                SELECT 1 FROM public.class_sessions cs
                WHERE cs.id = p_class_session_id
                  AND (
                      cs.teacher_profile_id = v_uid
                      OR EXISTS (
                          SELECT 1 FROM public.teaching_assignments ta
                          WHERE ta.course_id = cs.course_id AND ta.teacher_profile_id = v_uid
                      )
                  )
            )
        ) INTO v_allowed;
        IF NOT v_allowed THEN
            RAISE EXCEPTION 'Forbidden: only the assigned teacher or admin can override attendance for this session.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF NULLIF(TRIM(COALESCE(p_correction_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Manual attendance overrides require a justification reason.';
    END IF;

    v_deduct := CASE
        WHEN p_new_status IN ('present', 'excused') THEN 0
        WHEN p_new_status = 'absent' THEN GREATEST(10, COALESCE(p_points_deducted, 10))
        ELSE GREATEST(0, COALESCE(p_points_deducted, 0))
    END;

    INSERT INTO public.attendance_records (
        student_id, class_session_id, points_deducted, status,
        is_manually_corrected, correction_reason, corrected_by
    )
    VALUES (
        p_student_id, p_class_session_id, v_deduct, p_new_status,
        TRUE, TRIM(p_correction_reason), v_uid
    )
    ON CONFLICT (student_id, class_session_id) DO UPDATE SET
        points_deducted = EXCLUDED.points_deducted,
        status = EXCLUDED.status,
        is_manually_corrected = TRUE,
        correction_reason = EXCLUDED.correction_reason,
        corrected_by = v_uid,
        updated_at = now();

    PERFORM private.refresh_student_ladder(p_student_id);

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'teacher_override_attendance',
        'attendance_record',
        p_class_session_id,
        jsonb_build_object('student_id', p_student_id, 'status', p_new_status, 'points_deducted', v_deduct, 'reason', TRIM(p_correction_reason))
    );

    RETURN jsonb_build_object(
        'student_id', p_student_id,
        'class_session_id', p_class_session_id,
        'status', p_new_status,
        'points_deducted', v_deduct
    );
END;
$$;

REVOKE ALL ON FUNCTION public.teacher_override_attendance(UUID, UUID, public.attendance_status_enum, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teacher_override_attendance(UUID, UUID, public.attendance_status_enum, TEXT, INT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.teacher_finalize_absences(
    p_class_session_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_session RECORD;
    v_allowed BOOLEAN := FALSE;
    v_rec RECORD;
    v_absent_count INT := 0;
BEGIN
    SELECT * INTO v_session FROM public.class_sessions WHERE id = p_class_session_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SESSION_NOT_FOUND: Target class session not found.';
    END IF;

    IF v_uid IS NOT NULL THEN
        SELECT (
            private.is_admin()
            OR v_session.teacher_profile_id = v_uid
            OR EXISTS (
                SELECT 1 FROM public.teaching_assignments ta
                WHERE ta.course_id = v_session.course_id AND ta.teacher_profile_id = v_uid
            )
        ) INTO v_allowed;
        IF NOT v_allowed THEN
            RAISE EXCEPTION 'Forbidden: only the assigned teacher or admin can finalize session absences.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    FOR v_rec IN
        SELECT ce.student_id
        FROM public.course_enrollments ce
        WHERE ce.course_id = v_session.course_id
          AND ce.status = 'active'
          AND (ce.assigned_session_id IS NULL OR ce.assigned_session_id = p_class_session_id)
          AND NOT EXISTS (
              SELECT 1 FROM public.attendance_records ar
              WHERE ar.student_id = ce.student_id AND ar.class_session_id = p_class_session_id
          )
    LOOP
        INSERT INTO public.attendance_records (
            student_id, class_session_id, points_deducted, minutes_late, status
        )
        VALUES (v_rec.student_id, p_class_session_id, 10, 0, 'absent')
        ON CONFLICT (student_id, class_session_id) DO NOTHING;

        PERFORM private.refresh_student_ladder(v_rec.student_id);
        v_absent_count := v_absent_count + 1;
    END LOOP;

    UPDATE public.class_sessions
    SET status = 'completed'
    WHERE id = p_class_session_id;

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'teacher_finalize_absences',
        'class_session',
        p_class_session_id,
        jsonb_build_object('absent_marked', v_absent_count)
    );

    RETURN jsonb_build_object(
        'class_session_id', p_class_session_id,
        'absent_marked', v_absent_count,
        'status', 'completed'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.teacher_finalize_absences(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teacher_finalize_absences(UUID) TO authenticated, service_role;
