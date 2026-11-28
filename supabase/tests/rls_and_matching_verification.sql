-- Transactional verification test suite for BUC AI Attendance Part 2 (Supabase PG 17.6 + pgvector 0.8.2)
-- Run inside BEGIN ... ROLLBACK so zero synthetic test rows remain in production DB.

BEGIN;

DO $$
DECLARE
    v_rls_disabled INT;
    v_unit_vec JSONB;
    v_vec_str TEXT;
    v_embs JSONB;
    v_prov JSONB;
    v_stu_id UUID;
    v_enr_id UUID;
    v_gate_res JSONB;
    v_class_late JSONB;
    v_class_exit JSONB;
    v_replay JSONB;
    v_susp JSONB;
    v_susp_gate JSONB;
    v_dispute_id UUID;
    v_disp_res JSONB;
    v_wipe JSONB;
    v_pack JSONB;
    v_overflow_stu UUID;
    v_alloc_res JSONB;
    v_session_start TIMESTAMPTZ;
    v_other_vec JSONB;
    v_other_vec_str TEXT;
BEGIN
    -- 1. Verify RLS enabled on all 16 public tables
    SELECT COUNT(*) INTO v_rls_disabled
    FROM pg_tables
    WHERE schemaname = 'public' AND NOT rowsecurity;
    IF v_rls_disabled > 0 THEN
        RAISE EXCEPTION 'TEST_FAIL: Found % public tables without RLS enabled!', v_rls_disabled;
    END IF;

    -- Build deterministic 512-d unit vector [1, 0, 0, ...] and orthogonal [0, 1, 0, ...]
    SELECT jsonb_agg(CASE WHEN i = 1 THEN 1.0 ELSE 0.0 END ORDER BY i) INTO v_unit_vec FROM generate_series(1, 512) AS i;
    v_vec_str := v_unit_vec::text;
    SELECT jsonb_agg(CASE WHEN i = 2 THEN 1.0 ELSE 0.0 END ORDER BY i) INTO v_other_vec FROM generate_series(1, 512) AS i;
    v_other_vec_str := v_other_vec::text;

    v_embs := jsonb_build_array(
        jsonb_build_object('pose_label', 'center', 'vector', v_unit_vec, 'is_representative', true),
        jsonb_build_object('pose_label', 'left',   'vector', v_unit_vec, 'is_representative', false),
        jsonb_build_object('pose_label', 'right',  'vector', v_unit_vec, 'is_representative', false)
    );

    -- 2. Operator Provisional Registration (24h temp entry + smart course enrollment)
    v_prov := public.operator_provisional_register(
        'BUC-TEST-9901',
        'Test Provisional Student',
        'test9901@buc.edu.eg',
        'Faculty of Business',
        'Business Informatics',
        3,
        'A',
        'buffalo_sc_mbf_v1',
        '{"ocr_source":"unit_test"}'::jsonb,
        '[{"pose_label":"center","quality_score":95,"blur_score":180,"liveness_score":0.99}]'::jsonb,
        v_embs,
        ARRAY['22222222-2222-4222-8222-222222222001'::uuid],
        24
    );

    v_stu_id := (v_prov->>'student_id')::uuid;
    v_enr_id := (v_prov->>'enrollment_id')::uuid;
    IF v_stu_id IS NULL OR (v_prov->>'enrollment_status') <> 'provisional' THEN
        RAISE EXCEPTION 'TEST_FAIL: Provisional register failed: %', v_prov;
    END IF;

    -- 3. Unknown face rejected at Main Gate
    v_gate_res := public.match_and_record_crossing(
        '33333333-3333-4333-8333-333333333001'::uuid,
        v_other_vec_str,
        'buffalo_sc_mbf_v1',
        'entry'
    );
    IF (v_gate_res->>'access_granted')::boolean OR (v_gate_res->>'recognition_status') <> 'unknown' THEN
        RAISE EXCEPTION 'TEST_FAIL: Stranger should be unknown and denied: %', v_gate_res;
    END IF;

    -- 4. Provisional student allowed at Main Gate
    v_gate_res := public.match_and_record_crossing(
        '33333333-3333-4333-8333-333333333001'::uuid,
        v_vec_str,
        'buffalo_sc_mbf_v1',
        'entry',
        1,
        96,
        '99999999-9999-4999-8999-999999999001'::uuid
    );
    IF NOT (v_gate_res->>'access_granted')::boolean THEN
        RAISE EXCEPTION 'TEST_FAIL: Provisional student should pass gate: %', v_gate_res;
    END IF;

    -- 5. Idempotency replay check
    v_replay := public.match_and_record_crossing(
        '33333333-3333-4333-8333-333333333001'::uuid,
        v_vec_str,
        'buffalo_sc_mbf_v1',
        'entry',
        1,
        96,
        '99999999-9999-4999-8999-999999999001'::uuid
    );
    IF NOT (v_replay->>'idempotent_replay')::boolean THEN
        RAISE EXCEPTION 'TEST_FAIL: Duplicate idempotency_key was not replayed: %', v_replay;
    END IF;

    -- 6. Model version mismatch isolation check
    v_gate_res := public.match_and_record_crossing(
        '33333333-3333-4333-8333-333333333001'::uuid,
        v_vec_str,
        'incompatible_model_v99',
        'entry'
    );
    IF (v_gate_res->>'access_granted')::boolean THEN
        RAISE EXCEPTION 'TEST_FAIL: Cross-model vector should NOT match!';
    END IF;

    -- 7. Classroom late penalty (>10 min grace) + exit duration + 100pt ladder check
    SELECT scheduled_start INTO v_session_start FROM public.class_sessions WHERE id = '44444444-4444-4444-8444-444444444001'::uuid;
    v_class_late := public.match_and_record_crossing(
        '33333333-3333-4333-8333-333333333002'::uuid,
        v_vec_str,
        'buffalo_sc_mbf_v1',
        'entry',
        2,
        92,
        NULL,
        v_session_start + INTERVAL '15 minutes'
    );
    IF NOT (v_class_late->>'access_granted')::boolean
       OR (v_class_late->'attendance'->>'status') <> 'late'
       OR (v_class_late->'attendance'->>'points_deducted')::int <> 2
       OR (v_class_late->'student'->>'attendance_points')::int <> 98 THEN
        RAISE EXCEPTION 'TEST_FAIL: Late penalty mismatch at +15m: %', v_class_late;
    END IF;

    v_class_exit := public.match_and_record_crossing(
        '33333333-3333-4333-8333-333333333002'::uuid,
        v_vec_str,
        'buffalo_sc_mbf_v1',
        'exit',
        2,
        92,
        NULL,
        v_session_start + INTERVAL '75 minutes'
    );
    IF (v_class_exit->'attendance'->>'total_duration_minutes')::int <> 60 THEN
        RAISE EXCEPTION 'TEST_FAIL: Expected 60 min duration, got: %', v_class_exit;
    END IF;

    -- 8. Offline pack check
    v_pack := public.get_operator_offline_pack('buffalo_sc_mbf_v1');
    IF jsonb_array_length(v_pack->'embeddings') < 3 THEN
        RAISE EXCEPTION 'TEST_FAIL: Offline pack missing active embeddings: %', v_pack;
    END IF;

    -- 9. Suspension explicit denial reason check (skip past 300s debounce using +6 min)
    v_susp := public.admin_set_student_suspension(v_stu_id, TRUE, 'Unpaid tuition hold — contact Bursar.');
    v_susp_gate := public.match_and_record_crossing(
        '33333333-3333-4333-8333-333333333001'::uuid,
        v_vec_str,
        'buffalo_sc_mbf_v1',
        'entry',
        3,
        95,
        NULL,
        now() + INTERVAL '6 minutes'
    );
    IF (v_susp_gate->>'access_granted')::boolean OR position('SUSPENDED' in COALESCE(v_susp_gate->>'denial_reason', '')) = 0 THEN
        RAISE EXCEPTION 'TEST_FAIL: Suspended student should be denied with explicit reason: %', v_susp_gate;
    END IF;

    -- 10. Dispute review restores excused status & 100 pts
    INSERT INTO public.access_disputes (student_id, class_session_id, student_message, system_denial_reason)
    VALUES (v_stu_id, '44444444-4444-4444-8444-444444444001'::uuid, 'Medical delay note', 'late')
    RETURNING id INTO v_dispute_id;

    v_disp_res := public.review_access_dispute(v_dispute_id, 'confirmed_student_right', 'Doctor note verified', NULL, TRUE);
    IF (SELECT attendance_points FROM public.students WHERE id = v_stu_id) <> 100 THEN
        RAISE EXCEPTION 'TEST_FAIL: Excused dispute did not restore 100 points!';
    END IF;

    -- 11. 60-Seat Overflow smart routing check
    UPDATE public.class_sessions SET enrolled_seat_count = 60 WHERE id = '44444444-4444-4444-8444-444444444001'::uuid;
    INSERT INTO public.students (university_student_number, full_name, enrollment_status)
    VALUES ('BUC-OVERFLOW-61', 'Overflow Student 61', 'approved')
    RETURNING id INTO v_overflow_stu;

    v_alloc_res := public.student_enroll_course_smart(
        v_overflow_stu,
        '22222222-2222-4222-8222-222222222001'::uuid,
        '44444444-4444-4444-8444-444444444001'::uuid
    );
    IF NOT (v_alloc_res->>'rerouted_to_alternate')::boolean
       OR (v_alloc_res->>'assigned_session_id')::uuid <> '44444444-4444-4444-8444-444444444002'::uuid THEN
        RAISE EXCEPTION 'TEST_FAIL: 61st student did not reroute to Section B: %', v_alloc_res;
    END IF;

    -- 12. Biometric wipe zeroes embeddings & deactivates active flag
    v_wipe := public.delete_student_biometrics(v_stu_id);
    IF (SELECT count(*) FROM public.face_embeddings WHERE student_id = v_stu_id AND is_active = TRUE) <> 0 THEN
        RAISE EXCEPTION 'TEST_FAIL: Active embeddings still remain after wipe!';
    END IF;

    RAISE NOTICE 'ALL_12_SUPABASE_RPC_AND_RLS_CHECKS_PASSED';
END $$;

ROLLBACK;