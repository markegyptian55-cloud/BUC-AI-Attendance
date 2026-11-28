-- Migration 0003: Ladder, Allocator, Biometrics Upsert, pgvector Matching, Offline Pack & Human Review

ALTER TABLE public.face_embeddings
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

DO $$ BEGIN
    ALTER TABLE public.face_embeddings
        ADD CONSTRAINT uq_face_embeddings_student_model_pose UNIQUE (student_id, model_version, pose_label);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_face_embeddings_active_hnsw
    ON public.face_embeddings USING hnsw (embedding extensions.vector_cosine_ops)
    WHERE is_active = TRUE;

CREATE OR REPLACE FUNCTION private.compute_warning_level(p_points INT)
RETURNS VARCHAR(20)
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT CASE
        WHEN p_points <= 50 THEN 'black'
        WHEN p_points <= 70 THEN 'red'
        WHEN p_points <= 90 THEN 'yellow'
        ELSE 'none'
    END;
$$;

CREATE OR REPLACE FUNCTION private.refresh_student_ladder(p_student_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_total_deducted INT;
    v_new_points INT;
BEGIN
    SELECT COALESCE(SUM(
        CASE
            WHEN status = 'absent' THEN GREATEST(points_deducted, 10)
            WHEN status = 'excused' THEN 0
            ELSE points_deducted
        END
    ), 0)
    INTO v_total_deducted
    FROM public.attendance_records
    WHERE student_id = p_student_id;

    v_new_points := GREATEST(0, LEAST(100, 100 - v_total_deducted));

    UPDATE public.students
    SET attendance_points = v_new_points,
        warning_level = private.compute_warning_level(v_new_points),
        updated_at = now()
    WHERE id = p_student_id;
END;
$$;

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
    v_existing_session UUID;
BEGIN
    IF (SELECT auth.uid()) IS NOT NULL THEN
        v_caller_student := private.current_student_id();
        IF NOT private.is_operator_or_admin() AND (v_caller_student IS NULL OR v_caller_student <> p_student_id) THEN
            RAISE EXCEPTION 'Forbidden: cannot enroll another student.';
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(p_course_id::text));

    SELECT assigned_session_id INTO v_existing_session
    FROM public.course_enrollments
    WHERE course_id = p_course_id AND student_id = p_student_id AND academic_term = p_academic_term;

    IF v_existing_session IS NOT NULL THEN
        SELECT cs.*, c.room_number INTO v_chosen_session
        FROM public.class_sessions cs
        JOIN public.classrooms c ON c.id = cs.classroom_id
        WHERE cs.id = v_existing_session;
        RETURN jsonb_build_object(
            'already_enrolled', TRUE,
            'rerouted_to_alternate', FALSE,
            'assigned_session_id', v_chosen_session.id,
            'section_label', v_chosen_session.section_label,
            'room_number', v_chosen_session.room_number,
            'scheduled_start', v_chosen_session.scheduled_start,
            'scheduled_end', v_chosen_session.scheduled_end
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

    INSERT INTO public.course_enrollments (course_id, student_id, assigned_session_id, academic_term, status)
    VALUES (p_course_id, p_student_id, v_chosen_session.id, p_academic_term, 'active')
    ON CONFLICT (course_id, student_id, academic_term) DO UPDATE SET
        assigned_session_id = EXCLUDED.assigned_session_id,
        status = 'active';

    UPDATE public.class_sessions
    SET enrolled_seat_count = enrolled_seat_count + 1
    WHERE id = v_chosen_session.id;

    RETURN jsonb_build_object(
        'already_enrolled', FALSE,
        'rerouted_to_alternate', v_was_rerouted,
        'assigned_session_id', v_chosen_session.id,
        'section_label', v_chosen_session.section_label,
        'room_number', v_chosen_session.room_number,
        'scheduled_start', v_chosen_session.scheduled_start,
        'scheduled_end', v_chosen_session.scheduled_end,
        'remaining_seats', GREATEST(0, v_chosen_session.max_capacity - (v_chosen_session.enrolled_seat_count + 1))
    );
END;
$$;
