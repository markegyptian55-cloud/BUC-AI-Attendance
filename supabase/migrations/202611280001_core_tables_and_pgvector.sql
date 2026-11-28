-- Migration 0001: Core 16-Table Schema, Enums, Constraints, and pgvector HNSW Index
-- Project: BUC AI Attendance (Part 2 SaaS & Edge Vision)

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "vector" WITH SCHEMA extensions;

-- Enum Types
DO $$ BEGIN
    CREATE TYPE public.user_role AS ENUM ('student', 'teacher', 'operator', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.enrollment_status_enum AS ENUM ('unregistered', 'provisional', 'pending', 'approved', 'rejected', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.verification_status_enum AS ENUM ('pending', 'provisional', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.session_status_enum AS ENUM ('scheduled', 'active', 'completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.crossing_type_enum AS ENUM ('entry', 'exit');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.recognition_status_enum AS ENUM ('recognized', 'uncertain', 'unknown');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.review_status_enum AS ENUM ('auto_accepted', 'flagged', 'manual_approved', 'manual_rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.attendance_status_enum AS ENUM ('present', 'late', 'early_departure', 'absent', 'excused');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.dispute_status_enum AS ENUM ('open', 'confirmed_student_right', 'confirmed_system_correct');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. PROFILES (Linked 1:1 to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    role public.user_role NOT NULL DEFAULT 'student',
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. STUDENTS (Academic & Access Control Ledger)
CREATE TABLE IF NOT EXISTS public.students (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id UUID UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
    university_student_number VARCHAR(30) NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE,
    faculty TEXT NOT NULL DEFAULT 'Faculty of Business',
    department TEXT NOT NULL DEFAULT 'Business Administration',
    academic_year INT NOT NULL DEFAULT 1 CHECK (academic_year BETWEEN 1 AND 5),
    section_group VARCHAR(20) NOT NULL DEFAULT 'A',
    enrollment_status public.enrollment_status_enum NOT NULL DEFAULT 'unregistered',
    provisional_until TIMESTAMPTZ,
    suspension_reason TEXT,
    denial_reason TEXT,
    attendance_points INT NOT NULL DEFAULT 100 CHECK (attendance_points BETWEEN 0 AND 100),
    warning_level VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (warning_level IN ('none', 'yellow', 'red', 'black')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. FACE_ENROLLMENTS (Biometric Consent & Operator/Admin Audit)
CREATE TABLE IF NOT EXISTS public.face_enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    consent_given BOOLEAN NOT NULL DEFAULT FALSE,
    consent_timestamp TIMESTAMPTZ,
    consent_version VARCHAR(30) NOT NULL DEFAULT 'egypt-pdp-151-2020-v1',
    status public.verification_status_enum NOT NULL DEFAULT 'pending',
    registered_by_role public.user_role NOT NULL DEFAULT 'student',
    registered_by_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    id_card_verified BOOLEAN NOT NULL DEFAULT FALSE,
    id_card_ocr_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    model_version VARCHAR(50) NOT NULL DEFAULT 'buffalo_sc_mbf_v1',
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. FACE_SAMPLES (Private Bucket References + Quality/Liveness Metadata)
CREATE TABLE IF NOT EXISTS public.face_samples (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES public.face_enrollments(id) ON DELETE CASCADE,
    private_storage_path TEXT,
    pose_label VARCHAR(30) NOT NULL CHECK (pose_label IN ('center', 'left', 'right', 'up', 'down', 'id_card')),
    quality_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    blur_score NUMERIC(7,2) NOT NULL DEFAULT 0,
    liveness_score NUMERIC(5,4) NOT NULL DEFAULT 1.0000,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. FACE_EMBEDDINGS (Zero-Client-Read 512-d Biometric Vectors)
CREATE TABLE IF NOT EXISTS public.face_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES public.face_enrollments(id) ON DELETE CASCADE,
    model_version VARCHAR(50) NOT NULL DEFAULT 'buffalo_sc_mbf_v1',
    pose_label VARCHAR(30) NOT NULL DEFAULT 'center',
    embedding extensions.vector(512) NOT NULL,
    is_representative BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. COURSES
CREATE TABLE IF NOT EXISTS public.courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_code VARCHAR(20) NOT NULL UNIQUE,
    course_name TEXT NOT NULL,
    academic_term VARCHAR(30) NOT NULL DEFAULT 'Fall-2026',
    department TEXT NOT NULL DEFAULT 'Business Administration',
    academic_year INT NOT NULL DEFAULT 1 CHECK (academic_year BETWEEN 1 AND 5),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. CLASSROOMS
CREATE TABLE IF NOT EXISTS public.classrooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_number VARCHAR(50) NOT NULL UNIQUE,
    building TEXT NOT NULL DEFAULT 'Faculty of Business',
    capacity INT NOT NULL DEFAULT 60 CHECK (capacity > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. CLASS_SESSIONS (Scheduled Slots + 60-Seat Overflow Tracking)
CREATE TABLE IF NOT EXISTS public.class_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    classroom_id UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
    teacher_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    section_label VARCHAR(20) NOT NULL DEFAULT 'A',
    session_date DATE NOT NULL DEFAULT CURRENT_DATE,
    scheduled_start TIMESTAMPTZ NOT NULL,
    scheduled_end TIMESTAMPTZ NOT NULL,
    early_entry_minutes INT NOT NULL DEFAULT 15 CHECK (early_entry_minutes BETWEEN 0 AND 60),
    late_grace_minutes INT NOT NULL DEFAULT 10 CHECK (late_grace_minutes BETWEEN 0 AND 60),
    max_capacity INT NOT NULL DEFAULT 60 CHECK (max_capacity > 0),
    enrolled_seat_count INT NOT NULL DEFAULT 0 CHECK (enrolled_seat_count >= 0),
    status public.session_status_enum NOT NULL DEFAULT 'scheduled',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. COURSE_ENROLLMENTS (Course Registration + Assigned Section Slot)
CREATE TABLE IF NOT EXISTS public.course_enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    assigned_session_id UUID REFERENCES public.class_sessions(id) ON DELETE SET NULL,
    academic_term VARCHAR(30) NOT NULL DEFAULT 'Fall-2026',
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dropped')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(course_id, student_id, academic_term)
);

-- 10. TEACHING_ASSIGNMENTS
CREATE TABLE IF NOT EXISTS public.teaching_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    teacher_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    academic_term VARCHAR(30) NOT NULL DEFAULT 'Fall-2026',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(course_id, teacher_profile_id, academic_term)
);

-- 11. CAMERA_DEVICES (University Gates & Classroom Doors)
CREATE TABLE IF NOT EXISTS public.camera_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    classroom_id UUID REFERENCES public.classrooms(id) ON DELETE SET NULL,
    device_name VARCHAR(100) NOT NULL,
    location_type VARCHAR(20) NOT NULL CHECK (location_type IN ('gate', 'classroom')),
    virtual_line_config JSONB NOT NULL DEFAULT '{"p1": [0.1, 0.5], "p2": [0.9, 0.5], "entry_vector": [0, 1]}'::jsonb,
    operator_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    last_heartbeat TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. ATTENDANCE_EVENTS (Raw Debounced Gate/Door Crossings)
CREATE TABLE IF NOT EXISTS public.attendance_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key UUID UNIQUE DEFAULT gen_random_uuid(),
    class_session_id UUID REFERENCES public.class_sessions(id) ON DELETE SET NULL,
    camera_device_id UUID NOT NULL REFERENCES public.camera_devices(id) ON DELETE CASCADE,
    student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
    track_id INT NOT NULL DEFAULT 0,
    event_type public.crossing_type_enum NOT NULL DEFAULT 'entry',
    event_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
    recognition_status public.recognition_status_enum NOT NULL,
    similarity_score NUMERIC(5,4),
    quality_score NUMERIC(5,2),
    review_status public.review_status_enum NOT NULL DEFAULT 'auto_accepted',
    access_granted BOOLEAN NOT NULL DEFAULT TRUE,
    denial_reason TEXT,
    snapshot_storage_path TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 13. ATTENDANCE_RECORDS (Derived Duration, Lateness & Penalty Ledger)
CREATE TABLE IF NOT EXISTS public.attendance_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    class_session_id UUID NOT NULL REFERENCES public.class_sessions(id) ON DELETE CASCADE,
    first_entry_at TIMESTAMPTZ,
    last_exit_at TIMESTAMPTZ,
    total_duration_minutes INT NOT NULL DEFAULT 0,
    minutes_late INT NOT NULL DEFAULT 0,
    points_deducted INT NOT NULL DEFAULT 0,
    status public.attendance_status_enum NOT NULL DEFAULT 'absent',
    calculation_version INT NOT NULL DEFAULT 1,
    is_manually_corrected BOOLEAN NOT NULL DEFAULT FALSE,
    correction_reason TEXT,
    corrected_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(student_id, class_session_id)
);

-- 14. ACCESS_DISPUTES (Human-in-the-Loop Student Access/Schedule Complaints)
CREATE TABLE IF NOT EXISTS public.access_disputes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    class_session_id UUID REFERENCES public.class_sessions(id) ON DELETE SET NULL,
    camera_device_id UUID REFERENCES public.camera_devices(id) ON DELETE SET NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempted_action TEXT NOT NULL DEFAULT 'classroom_entry',
    system_denial_reason TEXT,
    student_message TEXT NOT NULL,
    evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
    status public.dispute_status_enum NOT NULL DEFAULT 'open',
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewer_notes TEXT,
    reassigned_session_id UUID REFERENCES public.class_sessions(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 15. ADMIN_NOTIFICATIONS (Provisional Registrations, Disputes, Full Rooms)
CREATE TABLE IF NOT EXISTS public.admin_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_role public.user_role NOT NULL DEFAULT 'admin',
    kind VARCHAR(50) NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    entity_type VARCHAR(50),
    entity_id UUID,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 16. AUDIT_LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id UUID,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Performance & RLS Lookup Indexes
CREATE INDEX IF NOT EXISTS idx_students_profile_id ON public.students(profile_id);
CREATE INDEX IF NOT EXISTS idx_students_email ON public.students(email);
CREATE INDEX IF NOT EXISTS idx_face_enrollments_student ON public.face_enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_face_embeddings_student_model ON public.face_embeddings(student_id, model_version);
CREATE INDEX IF NOT EXISTS idx_face_embeddings_hnsw ON public.face_embeddings USING hnsw (embedding extensions.vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_class_sessions_course_window ON public.class_sessions(course_id, scheduled_start, scheduled_end);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_student ON public.course_enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_session ON public.course_enrollments(assigned_session_id);
CREATE INDEX IF NOT EXISTS idx_teaching_assignments_teacher ON public.teaching_assignments(teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_attendance_events_session ON public.attendance_events(class_session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_events_debounce ON public.attendance_events(student_id, camera_device_id, event_type, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_records_student ON public.attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_session ON public.attendance_records(class_session_id);
CREATE INDEX IF NOT EXISTS idx_access_disputes_status ON public.access_disputes(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_unread ON public.admin_notifications(is_read, created_at DESC);
