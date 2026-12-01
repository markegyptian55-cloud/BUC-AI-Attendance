-- =============================================================================
-- Migration 0011: Official BUC Faculty Durations (2..7 Years incl. Prep/Internship),
-- Strict Student Faculty Lock, Major Assignment RPC, Cross-Faculty Enrollment Guard,
-- Faculty Transfer Workflow (Student Request -> Admin/Operator Approval) & 1..7Y Pass.
-- Safe, additive, idempotent DDL & RPC upgrades.
-- =============================================================================

-- 1. Relax year & validity bounds from 1..5 to 1..7 (e.g. Medicine 5+2 = 7Y, Dent/Pharm/PT = 6Y)
ALTER TABLE public.students
    DROP CONSTRAINT IF EXISTS students_academic_year_check;
ALTER TABLE public.students
    ADD CONSTRAINT students_academic_year_check CHECK (academic_year BETWEEN 1 AND 7);

ALTER TABLE public.students
    DROP CONSTRAINT IF EXISTS students_membership_years_check;
ALTER TABLE public.students
    ADD CONSTRAINT students_membership_years_check CHECK (membership_years BETWEEN 1 AND 7);

ALTER TABLE public.courses
    DROP CONSTRAINT IF EXISTS courses_academic_year_check;
ALTER TABLE public.courses
    ADD CONSTRAINT courses_academic_year_check CHECK (academic_year BETWEEN 1 AND 7);

-- 2. Extend faculties with official study vs prep/internship breakdown
ALTER TABLE public.faculties
    ADD COLUMN IF NOT EXISTS study_years INT NOT NULL DEFAULT 4,
    ADD COLUMN IF NOT EXISTS internship_years INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS has_prep_year BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS credit_system_en TEXT NOT NULL DEFAULT 'Credit Hours System',
    ADD COLUMN IF NOT EXISTS credit_system_ar TEXT NOT NULL DEFAULT 'نظام الساعات المعتمدة';

-- 3. Add FK references faculty_id & major_id to students for strict relational enforcement
ALTER TABLE public.students
    ADD COLUMN IF NOT EXISTS faculty_id UUID REFERENCES public.faculties(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS major_id UUID REFERENCES public.majors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_students_faculty_id ON public.students(faculty_id);
CREATE INDEX IF NOT EXISTS idx_courses_faculty_year_term ON public.courses(faculty_id, academic_year, academic_term);

-- 4. Backfill existing students cleanly to BUS / BIS if not yet linked
UPDATE public.students s
SET faculty_id = f.id,
    faculty = f.name_en
FROM public.faculties f
WHERE s.faculty_id IS NULL
  AND (
      lower(s.faculty) LIKE '%business%'
      OR lower(s.faculty) = lower(f.name_en)
      OR lower(s.faculty) = lower(f.code)
  )
  AND f.code = 'BUS';

UPDATE public.students s
SET faculty_id = f.id,
    faculty = f.name_en
FROM public.faculties f
WHERE s.faculty_id IS NULL
  AND lower(s.faculty) = lower(f.name_en);

UPDATE public.students s
SET major_id = m.id,
    department = m.name_en
FROM public.majors m
WHERE s.major_id IS NULL
  AND s.faculty_id = m.faculty_id
  AND m.code = 'BIS'
  AND (lower(s.department) LIKE '%bis%' OR lower(s.department) LIKE '%informatics%');

-- 5. Strengthen student column lock trigger: lock faculty_id & faculty once set!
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
           OR NEW.valid_from IS DISTINCT FROM OLD.valid_from
           OR NEW.membership_years IS DISTINCT FROM OLD.membership_years
           OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
           OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
           OR NEW.denial_reason IS DISTINCT FROM OLD.denial_reason
           OR NEW.attendance_points IS DISTINCT FROM OLD.attendance_points
           OR NEW.warning_level IS DISTINCT FROM OLD.warning_level
           OR (OLD.university_student_number IS NOT NULL AND NEW.university_student_number IS DISTINCT FROM OLD.university_student_number)
           OR (OLD.faculty_id IS NOT NULL AND NEW.faculty_id IS DISTINCT FROM OLD.faculty_id)
           OR (OLD.faculty_id IS NOT NULL AND NEW.faculty IS DISTINCT FROM OLD.faculty)
        THEN
            RAISE EXCEPTION 'Forbidden: protected student status, validity, points, faculty, and ID fields cannot be modified directly by client.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 6. Upgrade student_enroll_course_smart: enforce student.faculty_id == course.faculty_id + honor term
CREATE OR REPLACE FUNCTION public.student_enroll_course_smart(
    p_student_id UUID,
    p_course_id UUID,
    p_preferred_session_id UUID DEFAULT NULL,
    p_academic_term TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_student UUID;
    v_student RECORD;
    v_course RECORD;
    v_term TEXT;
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

    SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Student record does not exist.';
    END IF;

    SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'COURSE_NOT_FOUND: Target course does not exist.';
    END IF;

    -- Hard Faculty Integrity Enforcement (prevents Business students from enrolling in Med/AHS/etc.)
    IF v_student.faculty_id IS NOT NULL AND v_course.faculty_id IS NOT NULL AND v_student.faculty_id <> v_course.faculty_id THEN
        RAISE EXCEPTION 'FACULTY_MISMATCH: This course belongs to another BUC Faculty. Submit a Faculty Transfer request to Admin/Operator first.';
    END IF;

    v_term := COALESCE(NULLIF(TRIM(COALESCE(p_academic_term, '')), ''), v_course.academic_term, 'Fall-2026');

    PERFORM pg_advisory_xact_lock(hashtext(p_course_id::text));

    SELECT ce.assigned_session_id, ce.seat_number INTO v_existing_rec
    FROM public.course_enrollments ce
    WHERE ce.course_id = p_course_id AND ce.student_id = p_student_id AND ce.academic_term = v_term;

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
            'academic_term', v_term,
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
    VALUES (p_course_id, p_student_id, v_chosen_session.id, v_term, 'active', v_assigned_seat)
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
        'academic_term', v_term,
        'scheduled_start', v_chosen_session.scheduled_start,
        'scheduled_end', v_chosen_session.scheduled_end,
        'remaining_seats', GREATEST(0, v_chosen_session.max_capacity - v_assigned_seat)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_enroll_course_smart(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_enroll_course_smart(UUID, UUID, UUID, TEXT) TO authenticated, service_role;

-- 7. Student Major Selector RPC (allows selecting Major/Year strictly inside locked Faculty)
CREATE OR REPLACE FUNCTION public.student_set_major(
    p_student_id UUID,
    p_major_id UUID,
    p_academic_year INT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_caller_student UUID;
    v_stu RECORD;
    v_fac RECORD;
    v_maj RECORD;
    v_year INT;
BEGIN
    IF v_uid IS NOT NULL THEN
        v_caller_student := private.current_student_id();
        IF NOT private.is_operator_or_admin() AND (v_caller_student IS NULL OR v_caller_student <> p_student_id) THEN
            RAISE EXCEPTION 'Forbidden: cannot modify another student academic major.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    SELECT * INTO v_stu FROM public.students WHERE id = p_student_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Student record not found.';
    END IF;

    SELECT * INTO v_maj FROM public.majors WHERE id = p_major_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MAJOR_NOT_FOUND: Selected major does not exist.';
    END IF;

    IF v_stu.faculty_id IS NOT NULL AND v_stu.faculty_id <> v_maj.faculty_id THEN
        RAISE EXCEPTION 'MAJOR_FACULTY_MISMATCH: Selected major belongs to a different faculty than your locked BUC faculty.';
    END IF;

    SELECT * INTO v_fac FROM public.faculties WHERE id = v_maj.faculty_id;
    v_year := COALESCE(p_academic_year, v_stu.academic_year, 1);
    IF v_year < 1 OR v_year > v_fac.duration_years THEN
        RAISE EXCEPTION 'INVALID_ACADEMIC_YEAR: Year % exceeds official % duration (% years).',
            v_year, v_fac.name_en, v_fac.duration_years;
    END IF;

    UPDATE public.students
    SET faculty_id = COALESCE(faculty_id, v_fac.id),
        faculty = COALESCE(NULLIF(faculty, ''), v_fac.name_en),
        major_id = v_maj.id,
        department = v_maj.name_en,
        academic_year = v_year,
        updated_at = now()
    WHERE id = p_student_id;

    RETURN jsonb_build_object(
        'student_id', p_student_id,
        'faculty_id', v_fac.id,
        'faculty', v_fac.name_en,
        'major_id', v_maj.id,
        'department', v_maj.name_en,
        'academic_year', v_year
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_set_major(UUID, UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_set_major(UUID, UUID, INT) TO authenticated, service_role;

-- 8. Staff Faculty Transfer RPC (Admin or Operator reviewing transfer requests)
CREATE OR REPLACE FUNCTION public.staff_transfer_student_faculty(
    p_student_id UUID,
    p_target_faculty_id UUID,
    p_target_major_id UUID DEFAULT NULL,
    p_academic_year INT DEFAULT NULL,
    p_dispute_id UUID DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_fac RECORD;
    v_maj RECORD;
    v_year INT;
    v_dept TEXT;
    v_major_uuid UUID;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT private.is_operator_or_admin() THEN
            RAISE EXCEPTION 'Forbidden: only campus Admin or Operations staff may transfer student faculties.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    SELECT * INTO v_fac FROM public.faculties WHERE id = p_target_faculty_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FACULTY_NOT_FOUND: Target BUC faculty does not exist.';
    END IF;

    IF p_target_major_id IS NOT NULL THEN
        SELECT * INTO v_maj FROM public.majors WHERE id = p_target_major_id AND faculty_id = v_fac.id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'MAJOR_FACULTY_MISMATCH: Selected major does not belong to target faculty.';
        END IF;
        v_major_uuid := v_maj.id;
        v_dept := v_maj.name_en;
    ELSE
        SELECT * INTO v_maj FROM public.majors WHERE faculty_id = v_fac.id ORDER BY code LIMIT 1;
        IF FOUND THEN
            v_major_uuid := v_maj.id;
            v_dept := v_maj.name_en;
        ELSE
            v_major_uuid := NULL;
            v_dept := v_fac.name_en;
        END IF;
    END IF;

    v_year := GREATEST(1, LEAST(v_fac.duration_years, COALESCE(p_academic_year, 1)));

    UPDATE public.students
    SET faculty_id = v_fac.id,
        faculty = v_fac.name_en,
        major_id = v_major_uuid,
        department = v_dept,
        academic_year = v_year,
        updated_at = now()
    WHERE id = p_student_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Student record not found.';
    END IF;

    IF p_dispute_id IS NOT NULL THEN
        UPDATE public.access_disputes
        SET status = 'confirmed_student_right',
            reviewed_by = v_uid,
            reviewer_notes = COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'Faculty transferred to ' || v_fac.name_en),
            reviewed_at = now()
        WHERE id = p_dispute_id;
    END IF;

    INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
    VALUES (
        v_uid,
        'staff_transfer_student_faculty',
        'student',
        p_student_id,
        jsonb_build_object(
            'faculty_id', v_fac.id,
            'faculty', v_fac.name_en,
            'major_id', v_major_uuid,
            'department', v_dept,
            'academic_year', v_year,
            'dispute_id', p_dispute_id
        )
    );

    RETURN jsonb_build_object(
        'student_id', p_student_id,
        'faculty_id', v_fac.id,
        'faculty', v_fac.name_en,
        'major_id', v_major_uuid,
        'department', v_dept,
        'academic_year', v_year
    );
END;
$$;

REVOKE ALL ON FUNCTION public.staff_transfer_student_faculty(UUID, UUID, UUID, INT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_transfer_student_faculty(UUID, UUID, UUID, INT, UUID, TEXT) TO authenticated, service_role;

-- 9. Upgrade operator_provisional_register to bind exact faculty_id + valid year (1..faculty.duration_years)
DROP FUNCTION IF EXISTS public.operator_provisional_register(
    VARCHAR, TEXT, TEXT, TEXT, TEXT, INT, VARCHAR, VARCHAR, JSONB, JSONB, JSONB, UUID[], INT
);

CREATE OR REPLACE FUNCTION public.operator_provisional_register(
    p_university_student_number VARCHAR(30),
    p_full_name TEXT,
    p_email TEXT DEFAULT NULL,
    p_faculty TEXT DEFAULT NULL,
    p_department TEXT DEFAULT NULL,
    p_academic_year INT DEFAULT 1,
    p_section_group VARCHAR(20) DEFAULT 'A',
    p_model_version VARCHAR(50) DEFAULT 'buffalo_sc_mbf_v1',
    p_id_card_ocr_payload JSONB DEFAULT '{}'::jsonb,
    p_samples JSONB DEFAULT '[]'::jsonb,
    p_embeddings JSONB DEFAULT '[]'::jsonb,
    p_course_ids UUID[] DEFAULT ARRAY[]::UUID[],
    p_provisional_hours INT DEFAULT 24,
    p_faculty_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_student public.students%ROWTYPE;
    v_fac public.faculties%ROWTYPE;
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
    v_bounded_year INT;
    v_dept_label TEXT;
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

    IF p_faculty_id IS NOT NULL THEN
        SELECT * INTO v_fac FROM public.faculties WHERE id = p_faculty_id;
    ELSIF NULLIF(TRIM(COALESCE(p_faculty, '')), '') IS NOT NULL THEN
        SELECT * INTO v_fac FROM public.faculties
        WHERE lower(name_en) = lower(TRIM(p_faculty))
           OR lower(code) = lower(TRIM(p_faculty))
           OR lower(name_ar) = lower(TRIM(p_faculty))
        LIMIT 1;
    END IF;

    IF v_fac.id IS NULL THEN
        SELECT * INTO v_fac FROM public.faculties WHERE code = 'BUS' LIMIT 1;
    END IF;

    v_bounded_year := GREATEST(1, LEAST(COALESCE(v_fac.duration_years, 7), COALESCE(p_academic_year, 1)));
    v_dept_label := COALESCE(NULLIF(TRIM(COALESCE(p_department, '')), ''), v_fac.name_en, 'General Track');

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
            faculty_id = COALESCE(v_fac.id, public.students.faculty_id),
            faculty = COALESCE(v_fac.name_en, public.students.faculty),
            department = COALESCE(NULLIF(TRIM(COALESCE(p_department, '')), ''), v_fac.name_en, public.students.department),
            academic_year = v_bounded_year,
            section_group = COALESCE(NULLIF(TRIM(COALESCE(p_section_group, '')), ''), public.students.section_group),
            enrollment_status = 'provisional',
            provisional_until = v_provisional_until,
            denial_reason = NULL,
            updated_at = now()
        WHERE id = v_student_id;
    ELSE
        INSERT INTO public.students (
            university_student_number, full_name, email, faculty_id, faculty, department,
            academic_year, section_group, enrollment_status, provisional_until
        )
        VALUES (
            TRIM(p_university_student_number),
            TRIM(p_full_name),
            NULLIF(TRIM(COALESCE(p_email, '')), ''),
            v_fac.id,
            COALESCE(v_fac.name_en, 'School of Business & Economics'),
            v_dept_label,
            v_bounded_year,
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
            v_course_res := public.student_enroll_course_smart(v_student_id, v_cid, NULL, NULL);
            v_assigned := v_assigned || jsonb_build_array(v_course_res);
        END LOOP;
    END IF;

    INSERT INTO public.admin_notifications (recipient_role, kind, title, body, entity_type, entity_id)
    VALUES (
        'admin',
        'provisional_registration',
        'Gate Provisional Registration Needs Confirmation: ' || TRIM(p_full_name),
        format('Operator registered ID #%s (%s, Year %s) with temporary access until %s. Confirm or reject before tomorrow.',
            TRIM(p_university_student_number), COALESCE(v_fac.name_en, 'General'), v_bounded_year,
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
            'faculty_id', v_fac.id,
            'faculty', v_fac.name_en,
            'academic_year', v_bounded_year,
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
        'faculty_id', v_fac.id,
        'faculty', v_fac.name_en,
        'academic_year', v_bounded_year,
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

REVOKE ALL ON FUNCTION public.operator_provisional_register(
    VARCHAR, TEXT, TEXT, TEXT, TEXT, INT, VARCHAR, VARCHAR, JSONB, JSONB, JSONB, UUID[], INT, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.operator_provisional_register(
    VARCHAR, TEXT, TEXT, TEXT, TEXT, INT, VARCHAR, VARCHAR, JSONB, JSONB, JSONB, UUID[], INT, UUID
) TO authenticated, service_role;

-- 10. Expand admin pass validity RPC bounds from 1..5 to 1..7 years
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
    v_years INT := GREATEST(1, LEAST(7, COALESCE(p_validity_years, 4)));
    v_valid_until TIMESTAMPTZ := now() + make_interval(years => GREATEST(1, LEAST(7, COALESCE(p_validity_years, 4))));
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
    v_years INT := GREATEST(1, LEAST(7, COALESCE(p_validity_years, 4)));
    v_valid_until TIMESTAMPTZ := now() + make_interval(years => GREATEST(1, LEAST(7, COALESCE(p_validity_years, 4))));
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

-- 11. Student Faculty Transfer Request RPC (notifies Admin & Operations safely)
CREATE OR REPLACE FUNCTION public.student_request_faculty_transfer(
    p_student_id UUID,
    p_target_faculty_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_caller_student UUID;
    v_stu RECORD;
    v_target_fac RECORD;
    v_dispute_id UUID;
BEGIN
    IF v_uid IS NOT NULL THEN
        v_caller_student := private.current_student_id();
        IF NOT private.is_operator_or_admin() AND (v_caller_student IS NULL OR v_caller_student <> p_student_id) THEN
            RAISE EXCEPTION 'Forbidden: cannot request a faculty transfer for another student.';
        END IF;
    ELSIF NOT private.is_trusted_server() THEN
        RAISE EXCEPTION 'Unauthorized: valid session required.';
    END IF;

    SELECT * INTO v_stu FROM public.students WHERE id = p_student_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'STUDENT_NOT_FOUND: Student record not found.';
    END IF;

    SELECT * INTO v_target_fac FROM public.faculties WHERE id = p_target_faculty_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FACULTY_NOT_FOUND: Target BUC faculty does not exist.';
    END IF;

    IF v_stu.faculty_id = v_target_fac.id THEN
        RAISE EXCEPTION 'SAME_FACULTY: Student is already registered in this BUC faculty.';
    END IF;

    IF NULLIF(TRIM(COALESCE(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Please enter a clear reason for your faculty transfer request.';
    END IF;

    INSERT INTO public.access_disputes (
        student_id,
        attempted_action,
        system_denial_reason,
        student_message,
        evidence
    )
    VALUES (
        p_student_id,
        'faculty_transfer_request',
        'faculty_transfer_request',
        TRIM(p_reason),
        jsonb_build_object(
            'current_faculty_id', v_stu.faculty_id,
            'current_faculty_name', v_stu.faculty,
            'target_faculty_id', v_target_fac.id,
            'target_faculty_name_en', v_target_fac.name_en,
            'target_faculty_name_ar', v_target_fac.name_ar
        )
    )
    RETURNING id INTO v_dispute_id;

    INSERT INTO public.admin_notifications (recipient_role, kind, title, body, entity_type, entity_id)
    VALUES (
        'admin',
        'faculty_transfer_request',
        'Faculty Transfer Request: ' || v_stu.full_name,
        format('Student #%s requested transfer from %s to %s. Reason: %s',
            v_stu.university_student_number,
            COALESCE(v_stu.faculty, 'Unassigned'),
            v_target_fac.name_en,
            TRIM(p_reason)),
        'access_dispute',
        v_dispute_id
    );

    RETURN jsonb_build_object(
        'dispute_id', v_dispute_id,
        'target_faculty_id', v_target_fac.id,
        'target_faculty_name_en', v_target_fac.name_en,
        'target_faculty_name_ar', v_target_fac.name_ar,
        'status', 'open'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_request_faculty_transfer(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_request_faculty_transfer(UUID, UUID, TEXT) TO authenticated, service_role;
