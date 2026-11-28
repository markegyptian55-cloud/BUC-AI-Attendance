-- Local mirror of remote Migration 0003c (matching_crossing_and_offline_pack)
-- Already applied remotely via supabase_mcp:apply_migration.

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
    v_alt_section_label VARCHAR(20);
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
        SELECT ae.*, s.full_name, s.university_student_number, s.enrollment_status, s.attendance_points, s.warning_level, s.suspension_reason, s.denial_reason AS student_denial_reason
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

REVOKE ALL ON FUNCTION public.match_and_record_crossing(UUID, TEXT, VARCHAR, public.crossing_type_enum, INT, NUMERIC, UUID, TIMESTAMPTZ, UUID, NUMERIC, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_and_record_crossing(UUID, TEXT, VARCHAR, public.crossing_type_enum, INT, NUMERIC, UUID, TIMESTAMPTZ, UUID, NUMERIC, VARCHAR) TO authenticated, service_role;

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
        'classroom_id', cs.classroom_id,
        'room_number', cl.room_number,
        'section_label', cs.section_label,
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
        'assigned_session_id', ce.assigned_session_id
    )), '[]'::jsonb) INTO v_enrollments
    FROM public.course_enrollments ce
    WHERE ce.status = 'active';

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', co.id,
        'course_code', co.course_code,
        'course_name', co.course_name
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

REVOKE ALL ON FUNCTION public.get_operator_offline_pack(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_operator_offline_pack(VARCHAR) TO authenticated, service_role;
