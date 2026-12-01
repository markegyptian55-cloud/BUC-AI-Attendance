-- =============================================================================
-- Migration 0010: BUC v2.5 RPCs — Smart 60-Seat Allocator, Student Auto-Provisioning,
-- Admin 1..5 Year Validity Governance & Membership Expiry Enforcement
-- =============================================================================

-- 1. Smart 60-Seat Auto-Allocator + Sequential Seat Number Assignment
CREATE OR REPLACE FUNCTION public.student_enroll_course_smart(
    p_student_id UUID,
    p_course_id UUID,
    p_preferred_session_id UUID DEFAULT NULL,
    p_academic_term TEXT DEFAULT 'Fall-2026'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_student UUID;
    v_chosen_session RECORD;
    v_found_session BOOLEAN := FALSE;
    v_was_rerouted BOOLEAN := FALSE;
    v_existing_rec RECORD;
    v_assigned_seat INT;
BEGIN
    IF (SELECT auth.uid()) IS NOT NULL THEN
        v_caller_student := private.current_student_id();
        IF NOT private.is_operator_or_admin() AND (v_caller_student IS NULL OR v_caller_student <> p_student_id) THEN
            RAISE EXCEPTION 'Forbidden: cannot enroll another student.';
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(p_course_id::text));

    SELECT ce.assigned_session_id, ce.seat_number INTO v_existing_rec
    FROM public.course_enrollments ce
    WHERE ce.course_id = p_course_id AND ce.student_id = p_student_id AND ce.academic_term = p_academic_term;

    IF FOUND AND v_existing_rec.assigned_session_id IS NOT NULL THEN
        SELECT cs.*, c.room_number INTO v_chosen_session
        FROM public.class_sessions cs
        JOIN public.classrooms c ON c.id = cs.classroom_id
        WHERE cs.id = v_existing_rec.assigned_session_id;
        RETURN jsonb_build_object(
            'already_enrolled', TRUE,
            'rerouted_to_alternate', FALSE,
            'assigned_session_id', v_chosen_session.id,
            'section_label', v_chosen_session.section_label,
            'room_number', v_chosen_session.room_number,
            'seat_number', COALESCE(v_existing_rec.seat_number, 1),
            'scheduled_start', v_chosen_session.scheduled_start,
            'scheduled_end', v_chosen_session.scheduled_end,
            'remaining_seats', GREATEST(0, v_chosen_session.max_capacity - v_chosen_session.enrolled_seat_count)
        );
    END IF;

    IF p_preferred_session_id IS NOT NULL THEN
        SELECT cs.*, c.room_number INTO v_chosen_session
        FROM public.class_sessions cs
        JOIN public.classrooms c ON c.id = cs.classroom_id
        WHERE cs.id = p_preferred_session_id
          AND cs.course_id = p_course_id
          AND cs.status IN ('scheduled', 'active')
          AND cs.enrolled_seat_count < cs.max_capacity
        FOR UPDATE OF cs;
        v_found_session := FOUND;
    END IF;

    IF NOT v_found_session THEN
        IF p_preferred_session_id IS NOT NULL THEN
            v_was_rerouted := TRUE;
        END IF;
        SELECT cs.*, c.room_number INTO v_chosen_session
        FROM public.class_sessions cs
        JOIN public.classrooms c ON c.id = cs.classroom_id
        WHERE cs.course_id = p_course_id
          AND cs.status IN ('scheduled', 'active')
          AND cs.enrolled_seat_count < cs.max_capacity
        ORDER BY cs.scheduled_start ASC
        LIMIT 1
        FOR UPDATE OF cs;
        v_found_session := FOUND;
    END IF;

    IF NOT v_found_session THEN
        RAISE EXCEPTION 'ALL_SECTIONS_FULL: All scheduled sections for this course reached maximum capacity.';
    END IF;

    v_assigned_seat := v_chosen_session.enrolled_seat_count + 1;

    INSERT INTO public.course_enrollments (course_id, student_id, assigned_session_id, academic_term, status, seat_number)
    VALUES (p_course_id, p_student_id, v_chosen_session.id, p_academic_term, 'active', v_assigned_seat)
    ON CONFLICT (course_id, student_id, academic_term) DO UPDATE SET
        assigned_session_id = EXCLUDED.assigned_session_id,
        seat_number = EXCLUDED.seat_number,
        status = 'active';

    UPDATE public.class_sessions
    SET enrolled_seat_count = v_assigned_seat
    WHERE id = v_chosen_session.id;

    RETURN jsonb_build_object(
        'already_enrolled', FALSE,
        'rerouted_to_alternate', v_was_rerouted,
        'assigned_session_id', v_chosen_session.id,
        'section_label', v_chosen_session.section_label,
        'room_number', v_chosen_session.room_number,
        'seat_number', v_assigned_seat,
        'scheduled_start', v_chosen_session.scheduled_start,
        'scheduled_end', v_chosen_session.scheduled_end,
        'remaining_seats', GREATEST(0, v_chosen_session.max_capacity - v_assigned_seat)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_enroll_course_smart(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_enroll_course_smart(UUID, UUID, UUID, TEXT) TO authenticated, service_role;

-- 2. Upgrade operator_provisional_register to auto-create confirmed @buc.edu.eg Student account
CREATE OR REPLACE FUNCTION public.operator_provisional_register(
    p_university_student_number VARCHAR(30),
    p_full_name TEXT,
    p_email TEXT DEFAULT NULL,
    p_faculty TEXT DEFAULT 'School of Business & Economics',
    p_department TEXT DEFAULT 'Business Information Systems (BIS)',
    p_academic_year INT DEFAULT 1,
    p_section_group VARCHAR(20) DEFAULT 'A',
    p_model_version VARCHAR(50) DEFAULT 'buffalo_sc_mbf_v1',
    p_id_card_ocr_payload JSONB DEFAULT '{}'::jsonb,
    p_samples JSONB DEFAULT '[]'::jsonb,
    p_embeddings JSONB DEFAULT '[]'::jsonb,
    p_course_ids UUID[] DEFAULT ARRAY[]::UUID[],
    p_provisional_hours INT DEFAULT 24
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_student RECORD;
    v_student_id UUID;
    v_profile_id UUID;
    v_enrollment_id UUID;
    v_provisional_until TIMESTAMPTZ;
    v_sample JSONB;
    v_emb JSONB;
    v_vec extensions.vector(512);
    v_emb_count INT := 0;
    v_cid UUID;
    v_course_res JSONB;
    v_assigned JSONB := '[]'::jsonb;
    v_slug_name TEXT;
    v_slug_id TEXT;
    v_gen_email TEXT;
    v_gen_pass TEXT;
    v_creds_created BOOLEAN := FALSE;
    v_existing_auth_uid UUID;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_operator_or_admin() THEN
            RAISE EXCEPTION 'Forbidden: only campus operators or administrators may register students at the gate.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF NULLIF(TRIM(COALESCE(p_university_student_number, '')), '') IS NULL OR NULLIF(TRIM(COALESCE(p_full_name, '')), '') IS NULL THEN
        RAISE EXCEPTION 'INVALID_STUDENT_INFO: University student number and full name are required.';
    END IF;

    IF p_embeddings IS NULL OR jsonb_typeof(p_embeddings) <> 'array' OR jsonb_array_length(p_embeddings) < 3 THEN
        RAISE EXCEPTION 'MINIMUM_POSES_REQUIRED: Capture at least 3 face poses for gate provisional registration.';
    END IF;

    SELECT * INTO v_student
    FROM public.students
    WHERE university_student_number = TRIM(p_university_student_number);

    IF FOUND AND v_student.enrollment_status IN ('suspended', 'rejected') THEN
        RAISE EXCEPTION 'STUDENT_BLOCKED: Existing record % is % (%). Admin intervention required.',
            v_student.university_student_number,
            v_student.enrollment_status,
            COALESCE(v_student.suspension_reason, v_student.denial_reason, 'Contact Student Affairs');
    END IF;

    v_provisional_until := now() + make_interval(hours => GREATEST(1, LEAST(72, COALESCE(p_provisional_hours, 24))));

    IF FOUND THEN
        v_student_id := v_student.id;
        v_profile_id := v_student.profile_id;
        UPDATE public.students
        SET full_name = TRIM(p_full_name),
            email = COALESCE(NULLIF(TRIM(COALESCE(p_email, '')), ''), public.students.email),
            faculty = COALESCE(NULLIF(TRIM(COALESCE(p_faculty, '')), ''), public.students.faculty),
            department = COALESCE(NULLIF(TRIM(COALESCE(p_department, '')), ''), public.students.department),
            academic_year = COALESCE(p_academic_year, public.students.academic_year),
            section_group = COALESCE(NULLIF(TRIM(COALESCE(p_section_group, '')), ''), public.students.section_group),
            enrollment_status = 'provisional',
            provisional_until = v_provisional_until,
            denial_reason = NULL,
            updated_at = now()
        WHERE id = v_student_id;
    ELSE
        INSERT INTO public.students (
            university_student_number, full_name, email, faculty, department,
            academic_year, section_group, enrollment_status, provisional_until
        )
        VALUES (
            TRIM(p_university_student_number),
            TRIM(p_full_name),
            NULLIF(TRIM(COALESCE(p_email, '')), ''),
            COALESCE(NULLIF(TRIM(COALESCE(p_faculty, '')), ''), 'School of Business & Economics'),
            COALESCE(NULLIF(TRIM(COALESCE(p_department, '')), ''), 'Business Information Systems (BIS)'),
            COALESCE(p_academic_year, 1),
            COALESCE(NULLIF(TRIM(COALESCE(p_section_group, '')), ''), 'A'),
            'provisional',
            v_provisional_until
        )
        RETURNING id INTO v_student_id;
    END IF;

    IF v_profile_id IS NULL THEN
        v_slug_name := lower(regexp_replace(COALESCE(split_part(TRIM(p_full_name), ' ', 1), 'student'), '[^a-zA-Z0-9]', '', 'g'));
        IF length(v_slug_name) < 2 THEN
            v_slug_name := 'student';
        END IF;
        v_slug_id := regexp_replace(TRIM(p_university_student_number), '[^a-zA-Z0-9]', '', 'g');
        IF length(v_slug_id) < 2 THEN
            v_slug_id := substr(v_student_id::text, 1, 6);
        END IF;

        v_gen_email := COALESCE(
            NULLIF(lower(TRIM(COALESCE(p_email, ''))), ''),
            v_slug_name || '.' || v_slug_id || '@buc.edu.eg'
        );

        SELECT id INTO v_existing_auth_uid FROM auth.users WHERE lower(email) = lower(v_gen_email) LIMIT 1;

        IF v_existing_auth_uid IS NOT NULL THEN
            IF NOT EXISTS (SELECT 1 FROM public.students WHERE profile_id = v_existing_auth_uid AND id <> v_student_id) THEN
                v_profile_id := v_existing_auth_uid;
                UPDATE public.students SET profile_id = v_profile_id, email = v_gen_email, updated_at = now() WHERE id = v_student_id;
            ELSE
                v_gen_email := v_slug_name || '.' || v_slug_id || '.' || substr(encode(extensions.gen_random_bytes(2), 'hex'), 1, 4) || '@buc.edu.eg';
            END IF;
        END IF;

        IF v_profile_id IS NULL THEN
            v_profile_id := gen_random_uuid();
            v_gen_pass := 'Buc#' || substr(encode(extensions.gen_random_bytes(5), 'hex'), 1, 8);

            INSERT INTO auth.users (
                instance_id, id, aud, role, email, encrypted_password,
                email_confirmed_at, confirmation_token, recovery_token,
                email_change_token_new, email_change,
                raw_app_meta_data, raw_user_meta_data,
                created_at, updated_at, is_sso_user, is_anonymous
            ) VALUES (
                '00000000-0000-0000-0000-000000000000',
                v_profile_id,
                'authenticated',
                'authenticated',
                v_gen_email,
                extensions.crypt(v_gen_pass, extensions.gen_salt('bf')),
                now(), '', '', '', '',
                '{"provider":"email","providers":["email"]}'::jsonb,
                jsonb_build_object('sub', v_profile_id::text, 'email', v_gen_email, 'email_verified', true, 'full_name', TRIM(p_full_name)),
                now(), now(), false, false
            );

            INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
            VALUES (
                v_profile_id::text,
                v_profile_id,
                jsonb_build_object('sub', v_profile_id::text, 'email', v_gen_email, 'email_verified', true),
                'email',
                now(),
                now()
            );

            INSERT INTO public.profiles (id, email, full_name, role)
            VALUES (v_profile_id, v_gen_email, TRIM(p_full_name), 'student')
            ON CONFLICT (id) DO NOTHING;

            UPDATE public.students
            SET profile_id = v_profile_id,
                email = v_gen_email,
                updated_at = now()
            WHERE id = v_student_id;

            v_creds_created := TRUE;
        END IF;
    ELSE
        SELECT email INTO v_gen_email FROM public.profiles WHERE id = v_profile_id;
    END IF;

    INSERT INTO public.face_enrollments (
        student_id, consent_given, consent_timestamp, status,
        registered_by_role, registered_by_profile_id, id_card_verified,
        id_card_ocr_payload, model_version
    )
    VALUES (
        v_student_id, TRUE, now(), 'provisional',
        'operator', v_uid, TRUE,
        COALESCE(p_id_card_ocr_payload, '{}'::jsonb), p_model_version
    )
    RETURNING id INTO v_enrollment_id;

    IF p_samples IS NOT NULL AND jsonb_typeof(p_samples) = 'array' THEN
        FOR v_sample IN SELECT value FROM jsonb_array_elements(p_samples)
        LOOP
            INSERT INTO public.face_samples (
                enrollment_id, private_storage_path, pose_label, quality_score, blur_score, liveness_score
            )
            VALUES (
                v_enrollment_id,
                NULLIF(v_sample->>'private_storage_path', ''),
                COALESCE(v_sample->>'pose_label', 'center'),
                COALESCE((v_sample->>'quality_score')::numeric, 0),
                COALESCE((v_sample->>'blur_score')::numeric, 0),
                COALESCE((v_sample->>'liveness_score')::numeric, 1.0)
            );
        END LOOP;
    END IF;

    FOR v_emb IN SELECT value FROM jsonb_array_elements(p_embeddings)
    LOOP
        IF jsonb_typeof(v_emb->'vector') <> 'array' OR jsonb_array_length(v_emb->'vector') <> 512 THEN
            RAISE EXCEPTION 'INVALID_VECTOR_DIM: Each embedding vector must have exactly 512 floats.';
        END IF;

        v_vec := (v_emb->>'vector')::extensions.vector(512);

        INSERT INTO public.face_embeddings (
            student_id, enrollment_id, model_version, pose_label, embedding, is_representative, is_active
        )
        VALUES (
            v_student_id,
            v_enrollment_id,
            p_model_version,
            COALESCE(v_emb->>'pose_label', 'center'),
            v_vec,
            COALESCE((v_emb->>'is_representative')::boolean, FALSE),
            TRUE
        )
        ON CONFLICT (student_id, model_version, pose_label) DO UPDATE SET
            enrollment_id = EXCLUDED.enrollment_id,
            embedding = EXCLUDED.embedding,
            is_representative = EXCLUDED.is_representative,
            is_active = TRUE;

        v_emb_count := v_emb_count + 1;
    END LOOP;

    IF p_course_ids IS NOT NULL THEN
        FOREACH v_cid IN ARRAY p_course_ids
        LOOP
            v_course_res := public.student_enroll_course_smart(v_student_id, v_cid, NULL, 'Fall-2026');
            v_assigned := v_assigned || jsonb_build_array(v_course_res);
        END LOOP;
    END IF;

    INSERT INTO public.admin_notifications (recipient_role, kind, title, body, entity_type, entity_id)
    VALUES (
        'admin',
        'provisional_registration',
        'Gate Provisional Registration Needs Confirmation: ' || TRIM(p_full_name),
        format('Operator registered ID #%s (%s, Year %s) with temporary access until %s. Confirm or reject before tomorrow.',
            TRIM(p_university_student_number), COALESCE(p_department, 'General'), COALESCE(p_academic_year, 1),
            to_char(v_provisional_until AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI UTC')),
        'face_enrollment',
        v_enrollment_id
    );

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'operator_provisional_register',
        'student',
        v_student_id,
        jsonb_build_object(
            'enrollment_id', v_enrollment_id,
            'university_student_number', TRIM(p_university_student_number),
            'provisional_until', v_provisional_until,
            'embedding_count', v_emb_count,
            'credentials_created', v_creds_created,
            'assigned_courses', v_assigned
        )
    );

    RETURN jsonb_build_object(
        'student_id', v_student_id,
        'enrollment_id', v_enrollment_id,
        'university_student_number', TRIM(p_university_student_number),
        'full_name', TRIM(p_full_name),
        'enrollment_status', 'provisional',
        'provisional_until', v_provisional_until,
        'embedding_count', v_emb_count,
        'assigned_sessions', v_assigned,
        'credentials_created', v_creds_created,
        'provisioned_email', v_gen_email,
        'provisioned_password', v_gen_pass
    );
END;
$$;

-- 3. Admin Review with Configurable 1..5 Year Validity + Admin Validity Update RPC
DROP FUNCTION IF EXISTS public.admin_review_enrollment(UUID, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.admin_review_enrollment(
    p_enrollment_id UUID,
    p_decision TEXT,
    p_reason TEXT DEFAULT NULL,
    p_validity_years INT DEFAULT 4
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
    v_years INT := GREATEST(1, LEAST(5, COALESCE(p_validity_years, 4)));
    v_valid_until TIMESTAMPTZ := now() + make_interval(years => GREATEST(1, LEAST(5, COALESCE(p_validity_years, 4))));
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
        valid_from = CASE WHEN p_decision = 'approved' THEN COALESCE(valid_from, now()) ELSE valid_from END,
        membership_years = CASE WHEN p_decision = 'approved' THEN v_years ELSE membership_years END,
        valid_until = CASE WHEN p_decision = 'approved' THEN v_valid_until ELSE NULL END,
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
        jsonb_build_object(
            'student_id', v_enr.student_id,
            'reason', p_reason,
            'validity_years', CASE WHEN p_decision = 'approved' THEN v_years ELSE NULL END,
            'valid_until', CASE WHEN p_decision = 'approved' THEN v_valid_until ELSE NULL END
        )
    );

    RETURN jsonb_build_object(
        'enrollment_id', p_enrollment_id,
        'student_id', v_enr.student_id,
        'decision', p_decision,
        'reason', p_reason,
        'validity_years', CASE WHEN p_decision = 'approved' THEN v_years ELSE NULL END,
        'valid_until', CASE WHEN p_decision = 'approved' THEN v_valid_until ELSE NULL END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_enrollment(UUID, TEXT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_enrollment(UUID, TEXT, TEXT, INT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_student_validity(
    p_student_id UUID,
    p_validity_years INT DEFAULT 4
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_years INT := GREATEST(1, LEAST(5, COALESCE(p_validity_years, 4)));
    v_valid_until TIMESTAMPTZ := now() + make_interval(years => GREATEST(1, LEAST(5, COALESCE(p_validity_years, 4))));
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_admin() THEN
            RAISE EXCEPTION 'Forbidden: administrator privileges required.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    UPDATE public.students
    SET valid_from = COALESCE(valid_from, now()),
        membership_years = v_years,
        valid_until = v_valid_until,
        updated_at = now()
    WHERE id = p_student_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Student record not found.';
    END IF;

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'admin_set_student_validity',
        'student',
        p_student_id,
        jsonb_build_object('membership_years', v_years, 'valid_until', v_valid_until)
    );

    RETURN jsonb_build_object(
        'student_id', p_student_id,
        'membership_years', v_years,
        'valid_until', v_valid_until
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_student_validity(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_student_validity(UUID, INT) TO authenticated, service_role;

-- 4. Upgrade match_and_record_crossing + get_operator_offline_pack
CREATE OR REPLACE FUNCTION public.match_and_record_crossing(
    p_camera_device_id UUID,
    p_query_embedding TEXT DEFAULT NULL,
    p_model_version VARCHAR(50) DEFAULT 'buffalo_sc_mbf_v1',
    p_event_type public.crossing_type_enum DEFAULT 'entry',
    p_track_id INT DEFAULT 0,
    p_quality_score NUMERIC DEFAULT 100,
    p_idempotency_key UUID DEFAULT NULL,
    p_event_timestamp TIMESTAMPTZ DEFAULT now(),
    p_matched_student_id UUID DEFAULT NULL,
    p_offline_similarity NUMERIC DEFAULT NULL,
    p_pose_hint VARCHAR(30) DEFAULT 'center'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_existing_ev RECORD;
    v_camera public.camera_devices%ROWTYPE;
    v_classroom public.classrooms%ROWTYPE;
    v_vec extensions.vector(512);
    v_match RECORD;
    v_student public.students%ROWTYPE;
    v_matched_id UUID;
    v_similarity NUMERIC := 0;
    v_high_thresh NUMERIC := 0.60;
    v_uncertain_floor NUMERIC := 0.50;
    v_recognition_status public.recognition_status_enum := 'unknown';
    v_review_status public.review_status_enum := 'auto_accepted';
    v_access_granted BOOLEAN := FALSE;
    v_denial_reason TEXT := NULL;
    v_session public.class_sessions%ROWTYPE;
    v_course public.courses%ROWTYPE;
    v_enrollment public.course_enrollments%ROWTYPE;
    v_alt_section_label VARCHAR(60);
    v_alt_room_number VARCHAR(50);
    v_alt_start TIMESTAMPTZ;
    v_debounce_ev public.attendance_events%ROWTYPE;
    v_event_id UUID;
    v_current_inside INT := 0;
    v_already_entered BOOLEAN := FALSE;
    v_existing_rec public.attendance_records%ROWTYPE;
    v_raw_delay_mins INT := 0;
    v_over_grace INT := 0;
    v_minutes_late INT := 0;
    v_deduction INT := 0;
    v_att_status public.attendance_status_enum := 'present';
    v_total_duration INT := 0;
    v_out_rec public.attendance_records%ROWTYPE;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_operator_or_admin() THEN
            RAISE EXCEPTION 'Forbidden: only campus operators or administrators can log scanner crossings.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF p_idempotency_key IS NOT NULL THEN
        SELECT ae.*, s.full_name, s.university_student_number, s.enrollment_status, s.valid_until, s.membership_years, s.attendance_points, s.warning_level, s.suspension_reason, s.denial_reason AS student_denial_reason
        INTO v_existing_ev
        FROM public.attendance_events ae
        LEFT JOIN public.students s ON s.id = ae.student_id
        WHERE ae.idempotency_key = p_idempotency_key;

        IF FOUND THEN
            RETURN jsonb_build_object(
                'idempotent_replay', TRUE,
                'debounced', FALSE,
                'event_id', v_existing_ev.id,
                'access_granted', v_existing_ev.access_granted,
                'recognition_status', v_existing_ev.recognition_status,
                'review_status', v_existing_ev.review_status,
                'similarity', v_existing_ev.similarity_score,
                'denial_reason', v_existing_ev.denial_reason,
                'student', CASE WHEN v_existing_ev.student_id IS NOT NULL THEN jsonb_build_object(
                    'id', v_existing_ev.student_id,
                    'full_name', v_existing_ev.full_name,
                    'university_student_number', v_existing_ev.university_student_number,
                    'enrollment_status', v_existing_ev.enrollment_status,
                    'valid_until', v_existing_ev.valid_until,
                    'membership_years', v_existing_ev.membership_years,
                    'attendance_points', v_existing_ev.attendance_points,
                    'warning_level', v_existing_ev.warning_level
                ) ELSE NULL END
            );
        END IF;
    END IF;

    SELECT * INTO v_camera FROM public.camera_devices WHERE id = p_camera_device_id;
    IF NOT FOUND OR v_camera.status <> 'active' THEN
        RAISE EXCEPTION 'CAMERA_UNAVAILABLE: Camera device is missing or inactive.';
    END IF;

    UPDATE public.camera_devices SET last_heartbeat = now() WHERE id = p_camera_device_id;

    IF v_camera.classroom_id IS NOT NULL THEN
        SELECT * INTO v_classroom FROM public.classrooms WHERE id = v_camera.classroom_id;
    END IF;

    IF COALESCE(p_pose_hint, 'center') IN ('left', 'right', 'up', 'down') THEN
        v_high_thresh := 0.55;
    ELSE
        v_high_thresh := 0.60;
    END IF;

    IF p_matched_student_id IS NOT NULL THEN
        v_matched_id := p_matched_student_id;
        v_similarity := COALESCE(p_offline_similarity, 0.72);
    ELSIF NULLIF(TRIM(COALESCE(p_query_embedding, '')), '') IS NOT NULL THEN
        v_vec := p_query_embedding::extensions.vector(512);
        SET LOCAL hnsw.iterative_scan = 'relaxed_order';

        SELECT fe.student_id, (1.0 - (fe.embedding OPERATOR(extensions.<=>) v_vec))::numeric AS sim
        INTO v_match
        FROM public.face_embeddings fe
        JOIN public.students s ON s.id = fe.student_id
        WHERE fe.model_version = p_model_version
          AND fe.is_active = TRUE
        ORDER BY fe.embedding OPERATOR(extensions.<=>) v_vec ASC
        LIMIT 1;

        IF FOUND AND v_match.sim IS NOT NULL AND v_match.sim = v_match.sim THEN
            v_matched_id := v_match.student_id;
            v_similarity := ROUND(v_match.sim, 4);
        END IF;
    END IF;

    IF v_camera.location_type = 'classroom' AND v_camera.classroom_id IS NOT NULL THEN
        IF p_event_type = 'entry' THEN
            SELECT cs.* INTO v_session
            FROM public.class_sessions cs
            WHERE cs.classroom_id = v_camera.classroom_id
              AND cs.status IN ('scheduled', 'active')
              AND p_event_timestamp BETWEEN (cs.scheduled_start - make_interval(mins => cs.early_entry_minutes))
                                        AND (cs.scheduled_end + INTERVAL '15 minutes')
            ORDER BY cs.scheduled_start ASC
            LIMIT 1
            FOR UPDATE OF cs;
        ELSE
            SELECT cs.* INTO v_session
            FROM public.class_sessions cs
            WHERE cs.classroom_id = v_camera.classroom_id
              AND cs.status IN ('scheduled', 'active', 'completed')
              AND p_event_timestamp BETWEEN (cs.scheduled_start - make_interval(mins => cs.early_entry_minutes))
                                        AND (cs.scheduled_end + INTERVAL '2 hours')
            ORDER BY cs.scheduled_start DESC
            LIMIT 1
            FOR UPDATE OF cs;
        END IF;
    END IF;

    IF v_matched_id IS NULL OR v_similarity < v_uncertain_floor THEN
        v_recognition_status := 'unknown';
        v_review_status := 'auto_accepted';
        v_access_granted := FALSE;
        v_denial_reason := 'UNRECOGNIZED_FACE: Identity not found in campus roster. Approach Gate Operator with University ID.';

        INSERT INTO public.attendance_events (
            idempotency_key, class_session_id, camera_device_id, student_id, track_id,
            event_type, event_timestamp, recognition_status, similarity_score, quality_score,
            review_status, access_granted, denial_reason
        )
        VALUES (
            COALESCE(p_idempotency_key, gen_random_uuid()),
            v_session.id, p_camera_device_id, NULL, COALESCE(p_track_id, 0),
            p_event_type, p_event_timestamp, v_recognition_status, v_similarity, p_quality_score,
            v_review_status, v_access_granted, v_denial_reason
        )
        RETURNING id INTO v_event_id;

        RETURN jsonb_build_object(
            'idempotent_replay', FALSE,
            'debounced', FALSE,
            'event_id', v_event_id,
            'access_granted', FALSE,
            'recognition_status', v_recognition_status,
            'review_status', v_review_status,
            'similarity', v_similarity,
            'denial_reason', v_denial_reason,
            'student', NULL
        );
    END IF;

    SELECT * INTO v_student FROM public.students WHERE id = v_matched_id;

    SELECT ae.* INTO v_debounce_ev
    FROM public.attendance_events ae
    WHERE ae.student_id = v_student.id
      AND ae.camera_device_id = p_camera_device_id
      AND ae.event_type = p_event_type
      AND ABS(EXTRACT(EPOCH FROM (p_event_timestamp - ae.event_timestamp))) <= 300
    ORDER BY ae.event_timestamp DESC
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'idempotent_replay', FALSE,
            'debounced', TRUE,
            'event_id', v_debounce_ev.id,
            'access_granted', v_debounce_ev.access_granted,
            'recognition_status', v_debounce_ev.recognition_status,
            'review_status', v_debounce_ev.review_status,
            'similarity', v_debounce_ev.similarity_score,
            'denial_reason', v_debounce_ev.denial_reason,
            'student', jsonb_build_object(
                'id', v_student.id,
                'full_name', v_student.full_name,
                'university_student_number', v_student.university_student_number,
                'enrollment_status', v_student.enrollment_status,
                'provisional_until', v_student.provisional_until,
                'valid_until', v_student.valid_until,
                'membership_years', v_student.membership_years,
                'attendance_points', v_student.attendance_points,
                'warning_level', v_student.warning_level,
                'suspension_reason', v_student.suspension_reason,
                'denial_reason', v_student.denial_reason
            )
        );
    END IF;

    IF v_similarity < v_high_thresh THEN
        v_recognition_status := 'uncertain';
        v_review_status := 'flagged';
    ELSE
        v_recognition_status := 'recognized';
        v_review_status := 'auto_accepted';
    END IF;

    IF v_student.enrollment_status = 'suspended' THEN
        v_access_granted := FALSE;
        v_denial_reason := 'SUSPENDED: ' || COALESCE(NULLIF(TRIM(v_student.suspension_reason), ''), 'Administrative suspension active — contact Student Affairs.');
    ELSIF v_student.enrollment_status = 'rejected' THEN
        v_access_granted := FALSE;
        v_denial_reason := 'REGISTRATION_REJECTED: ' || COALESCE(NULLIF(TRIM(v_student.denial_reason), ''), 'Provisional registration was rejected by Administration.');
    ELSIF v_student.enrollment_status = 'provisional' AND (v_student.provisional_until IS NULL OR p_event_timestamp > v_student.provisional_until) THEN
        v_access_granted := FALSE;
        v_denial_reason := 'PROVISIONAL_EXPIRED: 24-hour temporary pass expired awaiting Admin confirmation.';
    ELSIF v_student.enrollment_status = 'approved' AND v_student.valid_until IS NOT NULL AND p_event_timestamp > v_student.valid_until THEN
        v_access_granted := FALSE;
        v_denial_reason := format('MEMBERSHIP_EXPIRED: Campus validity expired on %s. Contact Administration to renew.', to_char(v_student.valid_until AT TIME ZONE 'UTC', 'YYYY-MM-DD'));
    ELSIF v_student.enrollment_status IN ('unregistered', 'pending') THEN
        v_access_granted := FALSE;
        v_denial_reason := 'PENDING_APPROVAL: Biometric profile has not been approved yet.';
    ELSIF v_recognition_status = 'uncertain' THEN
        v_access_granted := FALSE;
        v_denial_reason := format('LOW_CONFIDENCE_FLAGGED: Similarity %s requires manual face angle retry or staff confirmation.', v_similarity);
    ELSIF v_camera.location_type = 'gate' THEN
        v_access_granted := TRUE;
        v_denial_reason := NULL;
    ELSE
        IF v_session.id IS NULL THEN
            v_access_granted := FALSE;
            v_denial_reason := format('NO_ACTIVE_SESSION: No lecture is open in %s right now (entry opens 15 min before start).', COALESCE(v_classroom.room_number, 'classroom'));
        ELSE
            SELECT * INTO v_course FROM public.courses WHERE id = v_session.course_id;
            IF p_event_type = 'entry' THEN
                SELECT * INTO v_enrollment
                FROM public.course_enrollments ce
                WHERE ce.course_id = v_session.course_id
                  AND ce.student_id = v_student.id
                  AND ce.status = 'active'
                LIMIT 1;

                IF NOT FOUND THEN
                    v_access_granted := FALSE;
                    v_denial_reason := format('NOT_ENROLLED: Student is not registered in %s (%s).', v_course.course_code, v_course.course_name);
                ELSIF v_enrollment.assigned_session_id IS NOT NULL AND v_enrollment.assigned_session_id <> v_session.id THEN
                    SELECT cs.section_label, c.room_number, cs.scheduled_start
                    INTO v_alt_section_label, v_alt_room_number, v_alt_start
                    FROM public.class_sessions cs
                    JOIN public.classrooms c ON c.id = cs.classroom_id
                    WHERE cs.id = v_enrollment.assigned_session_id;

                    v_access_granted := FALSE;
                    v_denial_reason := format(
                        'WRONG_SECTION: Assigned to %s in room %s (%s). Submit an Access Dispute if incorrect.',
                        COALESCE(v_alt_section_label, 'Alternate Section'),
                        COALESCE(v_alt_room_number, 'Alternate Room'),
                        COALESCE(to_char(v_alt_start AT TIME ZONE 'UTC', 'HH24:MI UTC'), 'scheduled time')
                    );
                ELSE
                    SELECT EXISTS (
                        SELECT 1 FROM public.attendance_records ar
                        WHERE ar.student_id = v_student.id AND ar.class_session_id = v_session.id AND ar.first_entry_at IS NOT NULL
                    ) INTO v_already_entered;

                    SELECT COUNT(*) INTO v_current_inside
                    FROM public.attendance_records ar
                    WHERE ar.class_session_id = v_session.id
                      AND ar.first_entry_at IS NOT NULL
                      AND (ar.last_exit_at IS NULL OR ar.last_exit_at < ar.first_entry_at);

                    IF NOT v_already_entered AND v_current_inside >= v_session.max_capacity THEN
                        v_access_granted := FALSE;
                        v_denial_reason := format(
                            'ROOM_FULL: Classroom %s reached maximum capacity (%s/%s seats). Check alternate section.',
                            COALESCE(v_classroom.room_number, 'hall'),
                            v_current_inside,
                            v_session.max_capacity
                        );
                        INSERT INTO public.admin_notifications (recipient_role, kind, title, body, entity_type, entity_id)
                        VALUES (
                            'admin',
                            'room_capacity_reached',
                            format('Room %s Reached Capacity (%s/%s)', COALESCE(v_classroom.room_number, 'Room'), v_current_inside, v_session.max_capacity),
                            format('Student %s (#%s) denied entry due to full room capacity.', v_student.full_name, v_student.university_student_number),
                            'class_session',
                            v_session.id
                        );
                    ELSE
                        v_access_granted := TRUE;
                        v_denial_reason := NULL;
                    END IF;
                END IF;
            ELSE
                v_access_granted := TRUE;
                v_denial_reason := NULL;
            END IF;
        END IF;
    END IF;

    INSERT INTO public.attendance_events (
        idempotency_key, class_session_id, camera_device_id, student_id, track_id,
        event_type, event_timestamp, recognition_status, similarity_score, quality_score,
        review_status, access_granted, denial_reason
    )
    VALUES (
        COALESCE(p_idempotency_key, gen_random_uuid()),
        v_session.id, p_camera_device_id, v_student.id, COALESCE(p_track_id, 0),
        p_event_type, p_event_timestamp, v_recognition_status, v_similarity, p_quality_score,
        v_review_status, v_access_granted, v_denial_reason
    )
    RETURNING id INTO v_event_id;

    IF v_access_granted AND v_camera.location_type = 'classroom' AND v_session.id IS NOT NULL THEN
        SELECT * INTO v_existing_rec
        FROM public.attendance_records ar
        WHERE ar.student_id = v_student.id AND ar.class_session_id = v_session.id;

        IF p_event_type = 'entry' THEN
            IF v_existing_rec.id IS NULL OR NOT v_existing_rec.is_manually_corrected THEN
                IF v_existing_rec.first_entry_at IS NULL OR p_event_timestamp < v_existing_rec.first_entry_at THEN
                    v_raw_delay_mins := FLOOR(EXTRACT(EPOCH FROM (p_event_timestamp - v_session.scheduled_start)) / 60.0)::INT;
                    IF v_raw_delay_mins <= v_session.late_grace_minutes THEN
                        v_minutes_late := 0;
                        v_deduction := 0;
                        v_att_status := 'present';
                    ELSE
                        v_over_grace := v_raw_delay_mins - v_session.late_grace_minutes;
                        v_minutes_late := v_raw_delay_mins;
                        v_deduction := LEAST(8, 2 * CEIL(v_over_grace / 10.0)::INT);
                        v_att_status := 'late';
                    END IF;

                    INSERT INTO public.attendance_records (
                        student_id, class_session_id, first_entry_at, minutes_late, points_deducted, status
                    )
                    VALUES (
                        v_student.id, v_session.id, p_event_timestamp, v_minutes_late, v_deduction, v_att_status
                    )
                    ON CONFLICT (student_id, class_session_id) DO UPDATE SET
                        first_entry_at = LEAST(COALESCE(public.attendance_records.first_entry_at, EXCLUDED.first_entry_at), EXCLUDED.first_entry_at),
                        minutes_late = EXCLUDED.minutes_late,
                        points_deducted = EXCLUDED.points_deducted,
                        status = EXCLUDED.status,
                        updated_at = now();
                END IF;
            END IF;
        ELSE
            IF v_existing_rec.id IS NOT NULL THEN
                v_total_duration := GREATEST(
                    v_existing_rec.total_duration_minutes,
                    FLOOR(EXTRACT(EPOCH FROM (GREATEST(p_event_timestamp, COALESCE(v_existing_rec.first_entry_at, p_event_timestamp)) - COALESCE(v_existing_rec.first_entry_at, p_event_timestamp))) / 60.0)::INT
                );
                UPDATE public.attendance_records
                SET last_exit_at = GREATEST(COALESCE(last_exit_at, p_event_timestamp), p_event_timestamp),
                    total_duration_minutes = v_total_duration,
                    updated_at = now()
                WHERE id = v_existing_rec.id;
            ELSE
                INSERT INTO public.attendance_records (
                    student_id, class_session_id, last_exit_at, total_duration_minutes, status
                )
                VALUES (
                    v_student.id, v_session.id, p_event_timestamp, 0, 'early_departure'
                );
            END IF;
        END IF;

        PERFORM private.refresh_student_ladder(v_student.id);
    END IF;

    SELECT * INTO v_student FROM public.students WHERE id = v_student.id;

    IF v_session.id IS NOT NULL THEN
        SELECT * INTO v_out_rec
        FROM public.attendance_records
        WHERE student_id = v_student.id AND class_session_id = v_session.id;
    END IF;

    RETURN jsonb_build_object(
        'idempotent_replay', FALSE,
        'debounced', FALSE,
        'event_id', v_event_id,
        'access_granted', v_access_granted,
        'recognition_status', v_recognition_status,
        'review_status', v_review_status,
        'similarity', v_similarity,
        'pose_hint', p_pose_hint,
        'denial_reason', v_denial_reason,
        'student', jsonb_build_object(
            'id', v_student.id,
            'full_name', v_student.full_name,
            'university_student_number', v_student.university_student_number,
            'enrollment_status', v_student.enrollment_status,
            'provisional_until', v_student.provisional_until,
            'valid_until', v_student.valid_until,
            'membership_years', v_student.membership_years,
            'attendance_points', v_student.attendance_points,
            'warning_level', v_student.warning_level,
            'suspension_reason', v_student.suspension_reason,
            'denial_reason', v_student.denial_reason
        ),
        'session', CASE WHEN v_session.id IS NOT NULL THEN jsonb_build_object(
            'id', v_session.id,
            'course_code', COALESCE(v_course.course_code, ''),
            'section_label', v_session.section_label,
            'room_number', COALESCE(v_classroom.room_number, '')
        ) ELSE NULL END,
        'attendance', CASE WHEN v_out_rec.id IS NOT NULL THEN jsonb_build_object(
            'status', v_out_rec.status,
            'minutes_late', v_out_rec.minutes_late,
            'points_deducted', v_out_rec.points_deducted,
            'total_duration_minutes', v_out_rec.total_duration_minutes
        ) ELSE NULL END
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_operator_offline_pack(
    p_model_version VARCHAR(50) DEFAULT 'buffalo_sc_mbf_v1'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_students JSONB;
    v_embeddings JSONB;
    v_cameras JSONB;
    v_sessions JSONB;
    v_enrollments JSONB;
    v_courses JSONB;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_operator_or_admin() THEN
            RAISE EXCEPTION 'Forbidden: only campus operators or administrators may download offline gate packs.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', s.id,
        'university_student_number', s.university_student_number,
        'full_name', s.full_name,
        'faculty', s.faculty,
        'department', s.department,
        'academic_year', s.academic_year,
        'section_group', s.section_group,
        'enrollment_status', s.enrollment_status,
        'provisional_until', s.provisional_until,
        'valid_until', s.valid_until,
        'membership_years', s.membership_years,
        'suspension_reason', s.suspension_reason,
        'denial_reason', s.denial_reason,
        'attendance_points', s.attendance_points,
        'warning_level', s.warning_level
    )), '[]'::jsonb) INTO v_students
    FROM public.students s;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'student_id', fe.student_id,
        'pose_label', fe.pose_label,
        'is_representative', fe.is_representative,
        'vector', fe.embedding::real[]
    )), '[]'::jsonb) INTO v_embeddings
    FROM public.face_embeddings fe
    WHERE fe.model_version = p_model_version
      AND fe.is_active = TRUE;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', cd.id,
        'classroom_id', cd.classroom_id,
        'device_name', cd.device_name,
        'location_type', cd.location_type,
        'virtual_line_config', cd.virtual_line_config,
        'room_number', cl.room_number
    )), '[]'::jsonb) INTO v_cameras
    FROM public.camera_devices cd
    LEFT JOIN public.classrooms cl ON cl.id = cd.classroom_id
    WHERE cd.status = 'active';

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', cs.id,
        'course_id', cs.course_id,
        'course_code', co.course_code,
        'course_name', co.course_name,
        'course_name_ar', co.course_name_ar,
        'classroom_id', cs.classroom_id,
        'room_number', cl.room_number,
        'section_label', cs.section_label,
        'lecturer_display_name', cs.lecturer_display_name,
        'lecturer_display_name_ar', cs.lecturer_display_name_ar,
        'schedule_days_en', cs.schedule_days_en,
        'schedule_days_ar', cs.schedule_days_ar,
        'scheduled_start', cs.scheduled_start,
        'scheduled_end', cs.scheduled_end,
        'early_entry_minutes', cs.early_entry_minutes,
        'late_grace_minutes', cs.late_grace_minutes,
        'max_capacity', cs.max_capacity,
        'enrolled_seat_count', cs.enrolled_seat_count,
        'status', cs.status
    )), '[]'::jsonb) INTO v_sessions
    FROM public.class_sessions cs
    JOIN public.courses co ON co.id = cs.course_id
    JOIN public.classrooms cl ON cl.id = cs.classroom_id
    WHERE cs.status IN ('scheduled', 'active');

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'student_id', ce.student_id,
        'course_id', ce.course_id,
        'assigned_session_id', ce.assigned_session_id,
        'seat_number', ce.seat_number
    )), '[]'::jsonb) INTO v_enrollments
    FROM public.course_enrollments ce
    WHERE ce.status = 'active';

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', co.id,
        'course_code', co.course_code,
        'course_name', co.course_name,
        'course_name_ar', co.course_name_ar
    )), '[]'::jsonb) INTO v_courses
    FROM public.courses co;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'model_version', p_model_version,
        'students', v_students,
        'embeddings', v_embeddings,
        'cameras', v_cameras,
        'sessions', v_sessions,
        'enrollments', v_enrollments,
        'courses', v_courses
    );
END;
$$;
