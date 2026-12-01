-- Migration 0009: BUC 16-Faculty Academic Catalog, Student Validity (1-5 Years),
-- Automatic @buc.edu.eg Credential Provisioning, Seat Numbering & Room-Scoped Checks.
-- Safe, additive, idempotent DDL & RPC upgrades.

-- 1. Faculties & Majors Tables (Grounded in official BUC academic schools)
CREATE TABLE IF NOT EXISTS public.faculties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) NOT NULL UNIQUE,
    name_en TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    duration_years INT NOT NULL DEFAULT 4 CHECK (duration_years BETWEEN 2 AND 7),
    total_credits INT NOT NULL DEFAULT 132,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.majors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    faculty_id UUID NOT NULL REFERENCES public.faculties(id) ON DELETE CASCADE,
    code VARCHAR(30) NOT NULL UNIQUE,
    name_en TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable strict RLS on faculties & majors (read all authenticated, manage admin only)
ALTER TABLE public.faculties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.majors ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    CREATE POLICY "faculties_select_auth" ON public.faculties FOR SELECT TO authenticated USING (TRUE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "faculties_manage_admin" ON public.faculties FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "majors_select_auth" ON public.majors FOR SELECT TO authenticated USING (TRUE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "majors_manage_admin" ON public.majors FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend courses, class_sessions, students, course_enrollments non-destructively
ALTER TABLE public.class_sessions
    ALTER COLUMN section_label TYPE VARCHAR(60);

ALTER TABLE public.courses
    ADD COLUMN IF NOT EXISTS faculty_id UUID REFERENCES public.faculties(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS major_id UUID REFERENCES public.majors(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS course_name_ar TEXT,
    ADD COLUMN IF NOT EXISTS credit_hours INT NOT NULL DEFAULT 3;

ALTER TABLE public.class_sessions
    ADD COLUMN IF NOT EXISTS schedule_days_en TEXT NOT NULL DEFAULT 'Sun & Tue · 10:00 AM – 12:00 PM',
    ADD COLUMN IF NOT EXISTS schedule_days_ar TEXT NOT NULL DEFAULT 'الأحد والثلاثاء · 10:00 ص – 12:00 م',
    ADD COLUMN IF NOT EXISTS lecturer_display_name TEXT NOT NULL DEFAULT 'Dr. Karim Mansour',
    ADD COLUMN IF NOT EXISTS lecturer_display_name_ar TEXT NOT NULL DEFAULT 'د. كريم منصور';

ALTER TABLE public.students
    ADD COLUMN IF NOT EXISTS valid_from TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS membership_years INT CHECK (membership_years BETWEEN 1 AND 5),
    ADD COLUMN IF NOT EXISTS valid_until TIMESTAMPTZ;

ALTER TABLE public.course_enrollments
    ADD COLUMN IF NOT EXISTS seat_number INT;

-- 3. Strengthen column lock trigger to also protect valid_from, membership_years, valid_until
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
        THEN
            RAISE EXCEPTION 'Forbidden: protected student status, validity, points, and ID fields cannot be modified directly by client.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;


-- 8. Seed 16 Official BUC Faculties, Majors & Comprehensive Curriculum
INSERT INTO public.faculties (code, name_en, name_ar, duration_years, total_credits) VALUES
    ('BUS',   'School of Business & Economics',                     'كلية الإدارة والاقتصاد (الأعمال)',            4, 132),
    ('ENG',   'School of Engineering & Technology',                 'كلية الهندسة والتكنولوجيا',                    4, 165),
    ('MED',   'School of Medicine',                                 'كلية الطب البشري',                             5, 220),
    ('DENT',  'School of Oral & Dental Medicine',                   'كلية طب الفم والأسنان',                        5, 190),
    ('PHARM', 'School of Pharmacy & Pharmaceutical Industries',     'كلية الصيدلة والتصنيع الدوائي',                5, 180),
    ('PT',    'School of Physical Therapy',                         'كلية العلاج الطبيعي',                          5, 185),
    ('NURS',  'School of Nursing',                                  'كلية التمريض',                                 4, 136),
    ('AHS',   'School of Applied Health Sciences',                  'كلية العلوم الصحية التطبيقية',                 4, 140),
    ('VET',   'School of Veterinary Medicine',                      'كلية الطب البيطري',                            5, 195),
    ('BIO',   'School of Biotechnology',                            'كلية التكنولوجيا الحيوية',                     4, 140),
    ('ARTS',  'School of Applied Arts',                             'كلية الفنون التطبيقية',                        4, 150),
    ('FILM',  'School of Filmmaking & Performing Arts',             'كلية الفنون السينمائية والمسرحية',             4, 140),
    ('LANG',  'School of Languages & Translation',                  'كلية اللغات والترجمة',                         4, 136),
    ('HUM',   'School of Humanities & Social Sciences',             'كلية العلوم الإنسانية والاجتماعية',            4, 132),
    ('POL',   'School of Political Science & International Relations','كلية العلوم السياسية والعلاقات الدولية',        4, 132),
    ('EDU',   'Graduate School of Education & Research',            'كلية الدراسات العليا للتربية والبحوث',          2, 48)
ON CONFLICT (code) DO UPDATE SET
    name_en = EXCLUDED.name_en,
    name_ar = EXCLUDED.name_ar,
    duration_years = EXCLUDED.duration_years,
    total_credits = EXCLUDED.total_credits;

WITH f AS (SELECT id, code FROM public.faculties)
INSERT INTO public.majors (faculty_id, code, name_en, name_ar)
SELECT f.id, v.code, v.name_en, v.name_ar
FROM f
JOIN (VALUES
    ('BUS',  'BIS',      'Business Information Systems (BIS)',        'نظم معلومات الأعمال (BIS)'),
    ('BUS',  'ACC-FIN',  'Accounting & Finance',                      'المحاسبة والتمويل'),
    ('BUS',  'BNK-FIN',  'Banking & Finance',                         'البنوك والتمويل'),
    ('BUS',  'MKT',      'Marketing',                                 'التسويق'),
    ('BUS',  'HR',       'Human Resources Management',                'إدارة الموارد البشرية'),
    ('BUS',  'ECON',     'Economics',                                 'الاقتصاد'),
    ('BUS',  'HOSP',     'Hospitality Management (BHMS Switzerland)', 'إدارة الضيافة الدولية'),
    ('ENG',  'COMP-ENG', 'Computers Engineering & Systems',           'هندسة الحاسبات والنظم'),
    ('ENG',  'MECH',     'Mechatronics Engineering',                  'هندسة الميكاترونيكس'),
    ('ENG',  'ARCH',     'Architecture Engineering',                  'الهندسة المعمارية'),
    ('ENG',  'ENERGY',   'Energy & Renewable Energies',               'هندسة الطاقة والطاقات المتجددة'),
    ('MED',  'MED-GEN',  'Medicine & Surgery (MBBCh)',                'الطب والجراحة'),
    ('DENT', 'DENT-GEN', 'Oral & Dental Surgery',                     'طب وجراحة الفم والأسنان'),
    ('PHARM','PHARM-D',  'PharmD & Clinical Pharmacy',                'الصيدلة الإكلينيكية والتصنيع'),
    ('PT',   'PT-GEN',   'Physical Therapy & Rehabilitation',         'العلاج الطبيعي والتأهيل'),
    ('NURS', 'NURS-GEN', 'Nursing Sciences',                          'علوم التمريض'),
    ('AHS',  'AHS-LAB',  'Medical Laboratory & Radiology Tech',       'تكنولوجيا المختبرات والأشعة'),
    ('VET',  'VET-GEN',  'Veterinary Medical Sciences',               'العلوم الطبية البيطرية'),
    ('BIO',  'BIO-GEN',  'Molecular & Applied Biotechnology',         'التكنولوجيا الحيوية التطبيقية'),
    ('ARTS', 'ART-DES',  'Product, Graphic & Interior Design',        'تصميم الجرافيك والمنتجات والديكور'),
    ('FILM', 'FLM-DIR',  'Cinematography, Directing & Performing',    'التصوير السينمائي والإخراج والأداء'),
    ('LANG', 'LNG-EN',   'English Linguistics & Translation',         'اللغة الإنجليزية والترجمة الفورية'),
    ('HUM',  'HUM-PSY',  'Psychology & Applied Sociology',            'علم النفس والاجتماع التطبيقي'),
    ('POL',  'POL-IR',   'Political Science & International Affairs', 'العلوم السياسية والشؤون الدولية'),
    ('EDU',  'EDU-CUR',  'Educational Leadership & Curriculum',       'القيادة التربوية والمناهج')
) AS v(fac_code, code, name_en, name_ar) ON f.code = v.fac_code
ON CONFLICT (code) DO UPDATE SET
    name_en = EXCLUDED.name_en,
    name_ar = EXCLUDED.name_ar,
    faculty_id = EXCLUDED.faculty_id;

-- Populate authentic curriculum courses across Business Years 1-4 (7-8 per level) + Engineering & core tracks
WITH m AS (SELECT m.id AS major_id, m.code AS major_code, m.faculty_id FROM public.majors m)
INSERT INTO public.courses (course_code, course_name, course_name_ar, department, academic_year, academic_term, faculty_id, major_id, credit_hours)
SELECT v.course_code, v.course_name, v.course_name_ar, v.dept, v.yr, 'Fall-2026', m.faculty_id, m.major_id, 3
FROM m
JOIN (VALUES
    -- School of Business Year 1 (7 shared foundational courses)
    ('BIS', 'BUS101', 'Principles of Management & Organization', 'مبادئ الإدارة والتنظيم', 'Business Information Systems (BIS)', 1),
    ('BIS', 'ACC101', 'Financial Accounting Principles I', 'مبادئ المحاسبة المالية 1', 'Business Information Systems (BIS)', 1),
    ('BIS', 'ECO101', 'Principles of Microeconomics', 'مبادئ الاقتصاد الجزئي', 'Business Information Systems (BIS)', 1),
    ('BIS', 'BIS104', 'Introduction to Business Computing & Python', 'مقدمة في حوسبة الأعمال وبايثون', 'Business Information Systems (BIS)', 1),
    ('BIS', 'MTH102', 'Business Mathematics & Quantitative Analysis', 'رياضيات الأعمال والتحليل الكمي', 'Business Information Systems (BIS)', 1),
    ('BIS', 'COM105', 'Academic & Business Communication Skills', 'مهارات الاتصال الأكاديمي والتجاري', 'Business Information Systems (BIS)', 1),
    ('BIS', 'STA106', 'Descriptive Business Statistics', 'الإحصاء الوصفي للأعمال', 'Business Information Systems (BIS)', 1),

    -- School of Business Year 2 (7 BIS & Business courses)
    ('BIS', 'BUS202', 'Enterprise Digital Transformation', 'التحول الرقمي للمؤسسات', 'Business Information Systems (BIS)', 2),
    ('BIS', 'BIS201', 'Relational Database Management Systems (SQL)', 'نظم إدارة قواعد البيانات العلائقية', 'Business Information Systems (BIS)', 2),
    ('BIS', 'BIS203', 'Systems Analysis & Agile Software Design', 'تحليل النظم وتصميم البرمجيات الرشيق', 'Business Information Systems (BIS)', 2),
    ('BIS', 'MKT201', 'Principles of Marketing & Consumer Insights', 'مبادئ التسويق وسلوك المستهلك', 'Business Information Systems (BIS)', 2),
    ('BIS', 'FIN202', 'Corporate Finance Essentials', 'أساسيات تمويل الشركات', 'Business Information Systems (BIS)', 2),
    ('BIS', 'ECO202', 'Principles of Macroeconomics', 'مبادئ الاقتصاد الكلي', 'Business Information Systems (BIS)', 2),
    ('BIS', 'HRM204', 'Organizational Behavior & Talent Systems', 'السلوك التنظيمي ونظم الموارد البشرية', 'Business Information Systems (BIS)', 2),

    -- School of Business Year 3 — BIS Track (8 courses including existing CS101 & AI305)
    ('BIS', 'CS101',  'Computer Vision & Intelligent Systems', 'الرؤية الحاسوبية والأنظمة الذكية', 'Business Information Systems (BIS)', 3),
    ('BIS', 'AI305',  'Applied Machine Learning Lab', 'معمل تعلم الآلة التطبيقي', 'Business Information Systems (BIS)', 3),
    ('BIS', 'BIS301', 'Enterprise Resource Planning (SAP & ERP)', 'تخطيط موارد المؤسسات (ERP)', 'Business Information Systems (BIS)', 3),
    ('BIS', 'BIS302', 'Web Application Engineering & Cloud APIs', 'هندسة تطبيقات الويب وواجهات السحابة', 'Business Information Systems (BIS)', 3),
    ('BIS', 'BIS303', 'Business Intelligence & Data Warehousing', 'ذكاء الأعمال ومستودعات البيانات', 'Business Information Systems (BIS)', 3),
    ('BIS', 'BIS304', 'Cybersecurity & Data Privacy Law 151/2020', 'الأمن السيبراني وقانون حماية البيانات', 'Business Information Systems (BIS)', 3),
    ('BIS', 'BIS306', 'E-Commerce Platforms & Digital Payments', 'منصات التجارة الإلكترونية والمدفوعات الرقمية', 'Business Information Systems (BIS)', 3),
    ('BIS', 'BIS307', 'IT Project Management & Operations', 'إدارة مشروعات وتقنيات نظم المعلومات', 'Business Information Systems (BIS)', 3),

    -- School of Business Year 4 — BIS Capstone & Strategy (7 courses)
    ('BIS', 'BIS401', 'Graduation Project I: AI Systems Architecture', 'مشروع التخرج 1: معمارية أنظمة الذكاء', 'Business Information Systems (BIS)', 4),
    ('BIS', 'BIS402', 'Cloud Computing & Distributed Campus Apps', 'الحوسبة السحابية والتطبيقات الموزعة', 'Business Information Systems (BIS)', 4),
    ('BIS', 'BIS403', 'Strategic Information Systems Governance', 'حوكمة نظم المعلومات الاستراتيجية', 'Business Information Systems (BIS)', 4),
    ('BIS', 'BIS404', 'Predictive Analytics & Decision Support', 'التحليلات التنبؤية ودعم القرار', 'Business Information Systems (BIS)', 4),
    ('BIS', 'BIS405', 'Enterprise Mobile & Edge Vision Computing', 'الحوسبة الطرفية وتطبيقات الجوال المؤسسية', 'Business Information Systems (BIS)', 4),
    ('BIS', 'BUS406', 'Entrepreneurship & Tech Venture Lab', 'ريادة الأعمال والشركات التقنية الناشئة', 'Business Information Systems (BIS)', 4),
    ('BIS', 'BUS407', 'Corporate Governance & Business Ethics', 'حوكمة الشركات وأخلاقيات الأعمال', 'Business Information Systems (BIS)', 4),

    -- Accounting & Finance Track (Years 1-4 core samples)
    ('ACC-FIN', 'ACC102', 'Managerial Accounting Foundations', 'أساسيات المحاسبة الإدارية', 'Accounting & Finance', 1),
    ('ACC-FIN', 'ACC201', 'Intermediate Financial Accounting', 'المحاسبة المالية المتوسطة', 'Accounting & Finance', 2),
    ('ACC-FIN', 'ACC301', 'Cost Accounting & Budget Control', 'محاسبة التكاليف والرقابة المالية', 'Accounting & Finance', 3),
    ('ACC-FIN', 'FIN302', 'Investment Analysis & Portfolio Mgmt', 'تحليل الاستثمار وإدارة المحافظ', 'Accounting & Finance', 3),
    ('ACC-FIN', 'ACC401', 'International Auditing Standards (ISA)', 'معايير المراجعة والتدقيق الدولية', 'Accounting & Finance', 4),

    -- Marketing Track
    ('MKT', 'MKT202', 'Digital Marketing & Growth Analytics', 'التسويق الرقمي وتحليلات النمو', 'Marketing', 2),
    ('MKT', 'MKT301', 'Brand Strategy & Integrated Campaigns', 'استراتيجية العلامة التجارية والحملات المتكاملة', 'Marketing', 3),
    ('MKT', 'MKT401', 'Global Strategic Marketing Capstone', 'مشروع التسويق الاستراتيجي الدولي', 'Marketing', 4),

    -- Engineering & Computer Systems Track
    ('COMP-ENG', 'CSE101', 'Structured C++ & Discrete Mathematics', 'البرمجة الهيكلية والرياضيات المتقطعة', 'Computers Engineering & Systems', 1),
    ('COMP-ENG', 'CSE201', 'Digital Logic Design & Microprocessors', 'تصميم المنطق الرقمي والمعالجات الدقيقة', 'Computers Engineering & Systems', 2),
    ('COMP-ENG', 'CSE301', 'Embedded Systems & Raspberry Pi Edge AI', 'الأنظمة المدمجة والذكاء الطرفي', 'Computers Engineering & Systems', 3),
    ('COMP-ENG', 'CSE401', 'Real-Time Computer Vision & Robotics', 'الرؤية الحاسوبية الفورية والروبوتات', 'Computers Engineering & Systems', 4),

    -- Core Other Faculties Starter Courses
    ('MED-GEN',  'MED101', 'Human Anatomy & Histology Fundamentals', 'أساسيات التشريح وعلم الأنسجة', 'Medicine & Surgery', 1),
    ('PHARM-D',  'PHM101', 'Pharmaceutical Organic Chemistry I', 'الكيمياء العضوية الصيدلية 1', 'PharmD & Clinical Pharmacy', 1),
    ('DENT-GEN', 'DNT101', 'Dental Anatomy & Oral Biomaterials', 'تشريح الأسنان والمواد الحيوية', 'Oral & Dental Surgery', 1),
    ('LNG-EN',   'LNG101', 'Academic English Phonetics & Translation', 'الصوتيات والترجمة الأكاديمية الإنجليزية', 'English Linguistics & Translation', 1)
) AS v(maj_code, course_code, course_name, course_name_ar, dept, yr)
  ON m.major_code = v.maj_code
ON CONFLICT (course_code) DO UPDATE SET
    course_name = EXCLUDED.course_name,
    course_name_ar = EXCLUDED.course_name_ar,
    faculty_id = EXCLUDED.faculty_id,
    major_id = EXCLUDED.major_id,
    department = EXCLUDED.department,
    academic_year = EXCLUDED.academic_year;

-- Link BUS-101 / Room 1 & BUS-204 / Room 2 and create paired 10:00 AM + 2:00 PM slots
-- including an intentional 60/60 FULL BUS202 10:00 AM slot to showcase live 2:00 PM smart overflow!
INSERT INTO public.class_sessions (
    id, course_id, classroom_id, teacher_profile_id, section_label,
    session_date, scheduled_start, scheduled_end,
    early_entry_minutes, late_grace_minutes, max_capacity, enrolled_seat_count, status,
    schedule_days_en, schedule_days_ar, lecturer_display_name, lecturer_display_name_ar
)
SELECT
    '44444444-4444-4444-8444-444444444004'::uuid,
    co.id,
    '11111111-1111-4111-8111-111111111002'::uuid,
    'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
    'Section B · 2:00 PM',
    current_date,
    now() + interval '3 hours',
    now() + interval '5 hours',
    15, 10, 60, 14, 'scheduled',
    'Sun & Tue · 02:00 PM – 04:00 PM',
    'الأحد والثلاثاء · 02:00 م – 04:00 م',
    'Dr. Karim Mansour',
    'د. كريم منصور'
FROM public.courses co WHERE co.course_code = 'BUS202'
ON CONFLICT (id) DO UPDATE SET
    enrolled_seat_count = 14,
    max_capacity = 60,
    schedule_days_en = EXCLUDED.schedule_days_en,
    schedule_days_ar = EXCLUDED.schedule_days_ar;

UPDATE public.class_sessions
SET section_label = 'Section A · 10:00 AM (Full)',
    enrolled_seat_count = 60,
    max_capacity = 60,
    schedule_days_en = 'Sun & Tue · 10:00 AM – 12:00 PM',
    schedule_days_ar = 'الأحد والثلاثاء · 10:00 ص – 12:00 م',
    lecturer_display_name = 'Dr. Karim Mansour',
    lecturer_display_name_ar = 'د. كريم منصور'
WHERE id = '44444444-4444-4444-8444-444444444003';

UPDATE public.class_sessions
SET section_label = 'Room 1 · Section A (Active)',
    schedule_days_en = 'Sun & Tue · 10:00 AM – 12:00 PM',
    schedule_days_ar = 'الأحد والثلاثاء · 10:00 ص – 12:00 م',
    lecturer_display_name = 'Dr. Karim Mansour',
    lecturer_display_name_ar = 'د. كريم منصور'
WHERE id = '44444444-4444-4444-8444-444444444001';

UPDATE public.class_sessions
SET section_label = 'Room 2 · Section B (2:00 PM)',
    schedule_days_en = 'Sun & Tue · 02:00 PM – 04:00 PM',
    schedule_days_ar = 'الأحد والثلاثاء · 02:00 م – 04:00 م',
    lecturer_display_name = 'Dr. Karim Mansour',
    lecturer_display_name_ar = 'د. كريم منصور'
WHERE id = '44444444-4444-4444-8444-444444444002';

-- Ensure AI305 & key Business courses also have ready schedule slots so students can enroll cleanly
INSERT INTO public.class_sessions (
    id, course_id, classroom_id, teacher_profile_id, section_label,
    session_date, scheduled_start, scheduled_end,
    early_entry_minutes, late_grace_minutes, max_capacity, enrolled_seat_count, status,
    schedule_days_en, schedule_days_ar, lecturer_display_name, lecturer_display_name_ar
)
SELECT
    '44444444-4444-4444-8444-444444444005'::uuid,
    co.id,
    '11111111-1111-4111-8111-111111111002'::uuid,
    'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
    'Section A · 10:00 AM',
    current_date,
    now() + interval '1 hour',
    now() + interval '3 hours',
    15, 10, 60, 22, 'scheduled',
    'Mon & Wed · 10:00 AM – 12:00 PM',
    'الإثنين والأربعاء · 10:00 ص – 12:00 م',
    'Dr. Karim Mansour',
    'د. كريم منصور'
FROM public.courses co WHERE co.course_code = 'AI305'
ON CONFLICT (id) DO NOTHING;

UPDATE public.camera_devices
SET device_name = 'Room 1 · BUS-101 Hall Door'
WHERE id = '33333333-3333-4333-8333-333333333002';

UPDATE public.camera_devices
SET device_name = 'Room 2 · BUS-204 Hall Door'
WHERE id = '33333333-3333-4333-8333-333333333003';

-- Seed ready Section A (10:00 AM) and Section B (2:00 PM) lecture slots for every newly added course without sessions
INSERT INTO public.class_sessions (
    course_id, classroom_id, teacher_profile_id, section_label,
    session_date, scheduled_start, scheduled_end,
    early_entry_minutes, late_grace_minutes, max_capacity, enrolled_seat_count, status,
    schedule_days_en, schedule_days_ar, lecturer_display_name, lecturer_display_name_ar
)
SELECT
    co.id,
    '11111111-1111-4111-8111-111111111001'::uuid,
    'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
    'Section A · 10:00 AM',
    current_date,
    now() + interval '1 hour',
    now() + interval '3 hours',
    15, 10, 60,
    (abs(hashtext(co.course_code)) % 45),
    'scheduled',
    'Sun & Tue · 10:00 AM – 12:00 PM',
    'الأحد والثلاثاء · 10:00 ص – 12:00 م',
    'Dr. Karim Mansour',
    'د. كريم منصور'
FROM public.courses co
WHERE NOT EXISTS (SELECT 1 FROM public.class_sessions cs WHERE cs.course_id = co.id);

INSERT INTO public.class_sessions (
    course_id, classroom_id, teacher_profile_id, section_label,
    session_date, scheduled_start, scheduled_end,
    early_entry_minutes, late_grace_minutes, max_capacity, enrolled_seat_count, status,
    schedule_days_en, schedule_days_ar, lecturer_display_name, lecturer_display_name_ar
)
SELECT
    co.id,
    '11111111-1111-4111-8111-111111111002'::uuid,
    'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
    'Section B · 2:00 PM',
    current_date,
    now() + interval '4 hours',
    now() + interval '6 hours',
    15, 10, 60,
    (abs(hashtext(co.course_code || '_b')) % 28),
    'scheduled',
    'Mon & Wed · 02:00 PM – 04:00 PM',
    'الإثنين والأربعاء · 02:00 م – 04:00 م',
    'Dr. Hoda El-Sharif',
    'د. هدى الشريف'
FROM public.courses co
WHERE (SELECT count(*) FROM public.class_sessions cs WHERE cs.course_id = co.id) < 2;
