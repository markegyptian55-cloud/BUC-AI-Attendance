-- Initial Academic Seed Data for BUC AI Attendance (Part 2)
-- Safe idempotent inserts using deterministic UUIDs and ON CONFLICT DO NOTHING.

INSERT INTO public.classrooms (id, room_number, building, capacity)
VALUES
    ('11111111-1111-4111-8111-111111111001', 'BUS-101', 'Faculty of Business', 60),
    ('11111111-1111-4111-8111-111111111002', 'BUS-204', 'Faculty of Business', 60),
    ('11111111-1111-4111-8111-111111111003', 'GATE-MAIN', 'BUC Main Campus Entrance', 500)
ON CONFLICT (room_number) DO NOTHING;

INSERT INTO public.courses (id, course_code, course_name, academic_term, department, academic_year)
VALUES
    ('22222222-2222-4222-8222-222222222001', 'CS101', 'Computer Vision & Intelligent Systems', 'Fall-2026', 'Business Informatics', 3),
    ('22222222-2222-4222-8222-222222222002', 'BUS202', 'Enterprise Digital Transformation', 'Fall-2026', 'Business Administration', 2),
    ('22222222-2222-4222-8222-222222222003', 'AI305', 'Applied Machine Learning Lab', 'Fall-2026', 'Business Informatics', 3)
ON CONFLICT (course_code) DO NOTHING;

INSERT INTO public.camera_devices (id, classroom_id, device_name, location_type, status)
VALUES
    ('33333333-3333-4333-8333-333333333001', '11111111-1111-4111-8111-111111111003', 'BUC Main Gate Scanner', 'gate', 'active'),
    ('33333333-3333-4333-8333-333333333002', '11111111-1111-4111-8111-111111111001', 'BUS-101 Section Door', 'classroom', 'active'),
    ('33333333-3333-4333-8333-333333333003', '11111111-1111-4111-8111-111111111002', 'BUS-204 Overflow Section', 'classroom', 'active')
ON CONFLICT (id) DO NOTHING;

-- Active/Scheduled sample lecture slots spanning current window + alternate overflow slot
INSERT INTO public.class_sessions (
    id, course_id, classroom_id, section_label, session_date,
    scheduled_start, scheduled_end, early_entry_minutes, late_grace_minutes, max_capacity, status
)
VALUES
    (
        '44444444-4444-4444-8444-444444444001',
        '22222222-2222-4222-8222-222222222001',
        '11111111-1111-4111-8111-111111111001',
        'Section A',
        CURRENT_DATE,
        date_trunc('hour', now()),
        date_trunc('hour', now()) + INTERVAL '2 hours',
        15, 10, 60, 'active'
    ),
    (
        '44444444-4444-4444-8444-444444444002',
        '22222222-2222-4222-8222-222222222001',
        '11111111-1111-4111-8111-111111111002',
        'Section B (Alt)',
        CURRENT_DATE,
        date_trunc('hour', now()) + INTERVAL '2 hours',
        date_trunc('hour', now()) + INTERVAL '4 hours',
        15, 10, 60, 'scheduled'
    ),
    (
        '44444444-4444-4444-8444-444444444003',
        '22222222-2222-4222-8222-222222222002',
        '11111111-1111-4111-8111-111111111002',
        'Section A',
        CURRENT_DATE,
        date_trunc('hour', now()) + INTERVAL '1 hour',
        date_trunc('hour', now()) + INTERVAL '3 hours',
        15, 10, 60, 'scheduled'
    )
ON CONFLICT (id) DO NOTHING;
