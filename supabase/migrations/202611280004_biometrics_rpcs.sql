-- Local mirror of remote Migration 0003b (biometrics_and_partial_hnsw)
-- Already applied remotely via supabase_mcp:apply_migration.

CREATE OR REPLACE FUNCTION private.is_trusted_server()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (
        COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
        OR (SELECT auth.uid()) IS NULL AND current_user IN ('postgres', 'supabase_admin')
    );
$$;

CREATE OR REPLACE FUNCTION public.save_student_biometrics(
    p_student_id UUID,
    p_consent_given BOOLEAN,
    p_model_version VARCHAR(50) DEFAULT 'buffalo_sc_mbf_v1',
    p_samples JSONB DEFAULT '[]'::jsonb,
    p_embeddings JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_caller_student UUID;
    v_caller_role public.user_role;
    v_student RECORD;
    v_enrollment_id UUID;
    v_sample JSONB;
    v_emb JSONB;
    v_vec extensions.vector(512);
    v_count INT := 0;
BEGIN
    IF v_uid IS NOT NULL THEN
        v_caller_role := private.current_user_role();
        v_caller_student := private.current_student_id();
        IF NOT private.is_operator_or_admin() AND (v_caller_student IS NULL OR v_caller_student <> p_student_id) THEN
            RAISE EXCEPTION 'Forbidden: cannot save biometrics for another student.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    IF NOT COALESCE(p_consent_given, FALSE) THEN
        RAISE EXCEPTION 'CONSENT_REQUIRED: Biometric consent under Law No. 151/2020 must be explicitly granted.';
    END IF;

    IF p_embeddings IS NULL OR jsonb_typeof(p_embeddings) <> 'array' OR jsonb_array_length(p_embeddings) < 3 THEN
        RAISE EXCEPTION 'MINIMUM_POSES_REQUIRED: At least 3 distinct face pose embeddings are required.';
    END IF;

    SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Target student record does not exist.';
    END IF;

    IF v_student.enrollment_status = 'suspended' AND NOT private.is_admin() THEN
        RAISE EXCEPTION 'STUDENT_SUSPENDED: %', COALESCE(v_student.suspension_reason, 'Suspended by Administration.');
    END IF;

    INSERT INTO public.face_enrollments (
        student_id, consent_given, consent_timestamp, status,
        registered_by_role, registered_by_profile_id, model_version
    )
    VALUES (
        p_student_id, TRUE, now(), 'pending',
        COALESCE(v_caller_role, 'student'), v_uid, p_model_version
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
            p_student_id,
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

        v_count := v_count + 1;
    END LOOP;

    UPDATE public.students
    SET enrollment_status = CASE WHEN enrollment_status = 'suspended' THEN 'suspended'::public.enrollment_status_enum ELSE 'pending'::public.enrollment_status_enum END,
        denial_reason = NULL,
        updated_at = now()
    WHERE id = p_student_id;

    INSERT INTO public.admin_notifications (recipient_role, kind, title, body, entity_type, entity_id)
    VALUES (
        'admin',
        'pending_enrollment',
        'New Biometric Enrollment Pending Review: ' || v_student.full_name,
        format('Student #%s submitted %s poses (%s) for review.', v_student.university_student_number, v_count, p_model_version),
        'face_enrollment',
        v_enrollment_id
    );

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'biometrics_submitted',
        'face_enrollment',
        v_enrollment_id,
        jsonb_build_object('student_id', p_student_id, 'model_version', p_model_version, 'embedding_count', v_count)
    );

    RETURN jsonb_build_object(
        'enrollment_id', v_enrollment_id,
        'student_id', p_student_id,
        'status', 'pending',
        'embedding_count', v_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.save_student_biometrics(UUID, BOOLEAN, VARCHAR, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_student_biometrics(UUID, BOOLEAN, VARCHAR, JSONB, JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.operator_provisional_register(
    p_university_student_number VARCHAR(30),
    p_full_name TEXT,
    p_email TEXT DEFAULT NULL,
    p_faculty TEXT DEFAULT 'Faculty of Business',
    p_department TEXT DEFAULT 'Business Administration',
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
    v_enrollment_id UUID;
    v_provisional_until TIMESTAMPTZ;
    v_sample JSONB;
    v_emb JSONB;
    v_vec extensions.vector(512);
    v_emb_count INT := 0;
    v_cid UUID;
    v_course_res JSONB;
    v_assigned JSONB := '[]'::jsonb;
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
            COALESCE(NULLIF(TRIM(COALESCE(p_faculty, '')), ''), 'Faculty of Business'),
            COALESCE(NULLIF(TRIM(COALESCE(p_department, '')), ''), 'Business Administration'),
            COALESCE(p_academic_year, 1),
            COALESCE(NULLIF(TRIM(COALESCE(p_section_group, '')), ''), 'A'),
            'provisional',
            v_provisional_until
        )
        RETURNING id INTO v_student_id;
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
        'assigned_sessions', v_assigned
    );
END;
$$;

REVOKE ALL ON FUNCTION public.operator_provisional_register(VARCHAR, TEXT, TEXT, TEXT, TEXT, INT, VARCHAR, VARCHAR, JSONB, JSONB, JSONB, UUID[], INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.operator_provisional_register(VARCHAR, TEXT, TEXT, TEXT, TEXT, INT, VARCHAR, VARCHAR, JSONB, JSONB, JSONB, UUID[], INT) TO authenticated, service_role;
