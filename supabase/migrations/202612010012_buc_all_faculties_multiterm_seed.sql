-- =============================================================================
-- Migration 0012: Complete 17-Faculty BUC Catalog, Authentic Study/Internship Durations,
-- All Official Majors (incl. 6 Applied Health Sciences & Engineering tracks),
-- Multi-Term Curriculum (Fall-2026, Spring-2027, Summer-2027) & Lecture Sessions.
-- =============================================================================

-- 1. Upsert all 17 BUC Schools with authentic study + prep/internship breakdowns
INSERT INTO public.faculties (
    code, name_en, name_ar, duration_years, study_years, internship_years, has_prep_year,
    total_credits, credit_system_en, credit_system_ar
) VALUES
    ('MED',   'School of Medicine',                                 'كلية الطب البشري',                             7, 5, 2, FALSE, 220, 'Integrated Credit Points (5 Study + 2 Internship)', 'النقاط المعتمدة التكاملية (5 دراسة + سنتا امتياز)'),
    ('DENT',  'School of Oral & Dental Medicine',                   'كلية طب الفم والأسنان',                        6, 5, 1, FALSE, 190, 'Credit Hours (5 Study + 1 Internship)',            'الساعات المعتمدة (5 دراسة + سنة امتياز)'),
    ('PHARM', 'School of Pharmacy & Pharmaceutical Industries',     'كلية الصيدلة والتصنيع الدوائي',                6, 5, 1, FALSE, 178, 'PharmD Credit Hours (5 Study + 1 Training)',      'الساعات المعتمدة فارم دي (5 دراسة + سنة تدريب)'),
    ('PT',    'School of Physical Therapy',                         'كلية العلاج الطبيعي',                          6, 5, 1, FALSE, 196, 'Credit Hours (5 Study + 1 Clinical Training)',    'الساعات المعتمدة (5 دراسة + امتياز إكلينيكي)'),
    ('VET',   'School of Veterinary Medicine',                      'كلية الطب البيطري',                            5, 5, 0, FALSE, 190, 'Credit Hours (5 Academic Levels)',                'الساعات المعتمدة (5 سنوات دراسية)'),
    ('ENG',   'School of Engineering & Technology',                 'كلية الهندسة والتكنولوجيا',                    5, 4, 0, TRUE,  165, 'Credit Hours (Prep Year + 4 Levels)',             'الساعات المعتمدة (سنة إعدادية + 4 فرق تخصصية)'),
    ('ARTS',  'School of Applied Arts',                             'كلية الفنون التطبيقية',                        5, 4, 0, TRUE,  150, 'Credit Hours (Prep Year + 4 Levels)',             'الساعات المعتمدة (سنة إعدادية + 4 فرق تخصصية)'),
    ('NURS',  'School of Nursing',                                  'كلية التمريض',                                 5, 4, 1, FALSE, 155, 'Credit Hours (4 Study + 1 Internship)',           'الساعات المعتمدة (4 دراسة + سنة امتياز)'),
    ('BUS',   'School of Business & Economics',                     'كلية الإدارة والاقتصاد (الأعمال)',            4, 4, 0, FALSE, 132, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('AHS',   'School of Applied Health Sciences Technology',       'كلية تكنولوجيا العلوم الصحية التطبيقية',      4, 4, 0, FALSE, 130, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('BIO',   'School of Biotechnology',                            'كلية التكنولوجيا الحيوية',                     4, 4, 0, FALSE, 150, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('LAW',   'School of Law',                                      'كلية الحقوق',                                  4, 4, 0, FALSE, 144, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('LANG',  'School of Linguistics & Translation',                'كلية اللغات والترجمة',                         4, 4, 0, FALSE, 144, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('HUM',   'School of Humanities & Social Sciences',             'كلية العلوم الإنسانية والاجتماعية',            4, 4, 0, FALSE, 144, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('POL',   'School of Political Science & International Relations','كلية العلوم السياسية والعلاقات الدولية',        4, 4, 0, FALSE, 137, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('FILM',  'School of Filmmaking & Performing Arts',             'كلية الفنون السينمائية والمسرحية',             4, 4, 0, FALSE, 144, 'Credit Hours System (4 Levels)',                  'نظام الساعات المعتمدة (4 فرق)'),
    ('EDU',   'Graduate School of Education & Research',            'كلية الدراسات العليا للتربية والبحوث',          2, 2, 0, FALSE, 48,  'Graduate Credit Hours (2 Years)',                 'دراسات عليا بالساعات المعتمدة (سنتان)')
ON CONFLICT (code) DO UPDATE SET
    name_en = EXCLUDED.name_en,
    name_ar = EXCLUDED.name_ar,
    duration_years = EXCLUDED.duration_years,
    study_years = EXCLUDED.study_years,
    internship_years = EXCLUDED.internship_years,
    has_prep_year = EXCLUDED.has_prep_year,
    total_credits = EXCLUDED.total_credits,
    credit_system_en = EXCLUDED.credit_system_en,
    credit_system_ar = EXCLUDED.credit_system_ar;

-- 2. Upsert complete Majors across all 17 BUC Schools
WITH f AS (SELECT id, code FROM public.faculties)
INSERT INTO public.majors (faculty_id, code, name_en, name_ar)
SELECT f.id, v.code, v.name_en, v.name_ar
FROM f
JOIN (VALUES
    -- Applied Health Sciences (All 6 Official BUC Departments)
    ('AHS',   'AHS-LAB',  'Medical Laboratory Technology',               'تكنولوجيا المختبرات الطبية'),
    ('AHS',   'AHS-RAD',  'Radiology & Medical Imaging Technology',      'تكنولوجيا الأشعة والتصوير الطبي'),
    ('AHS',   'AHS-OPT',  'Optics Technology',                           'تكنولوجيا البصريات'),
    ('AHS',   'AHS-ICU',  'Critical Case Care Technology',               'تكنولوجيا الرعاية الحرجة'),
    ('AHS',   'AHS-DNT',  'Dental Laboratory Technology',                'تكنولوجيا صناعة الأسنان'),
    ('AHS',   'AHS-HIT',  'Health Administration & Informatics Tech',    'تكنولوجيا الإدارة الصحية والمعلوماتية'),
    -- Engineering & Technology (Official BUC Tracks)
    ('ENG',   'COMP-ENG', 'Computers Engineering & Systems',             'هندسة الحاسبات والنظم'),
    ('ENG',   'MECH',     'Mechatronics Engineering',                    'هندسة الميكاترونيكس'),
    ('ENG',   'ARCH',     'Architecture Engineering',                    'الهندسة المعمارية'),
    ('ENG',   'ENERGY',   'Energy & Renewable Energies',                 'هندسة الطاقة والطاقات المتجددة'),
    ('ENG',   'CIV-STR',  'Structural Engineering',                      'الهندسة الإنشائية'),
    ('ENG',   'ECE',      'Electronics & Electrical Communications',     'هندسة الإلكترونيات والاتصالات'),
    ('ENG',   'CHEM-PET', 'Chemical & Petrochemical Engineering',        'الهندسة الكيميائية والبتروكيماويات'),
    -- Medical, Dental, Pharmacy, PT, Nursing, Vet
    ('MED',   'MED-GEN',  'Medicine & Surgery (MB.B.Ch 5+2)',            'الطب والجراحة (نظام 5+2)'),
    ('DENT',  'DENT-GEN', 'Oral & Dental Surgery',                       'طب وجراحة الفم والأسنان'),
    ('PHARM', 'PHARM-D',  'PharmD — Clinical Pharmacy Track',            'بكالوريوس فارم دي — الصيدلة الإكلينيكية'),
    ('PHARM', 'PHARM-IND','PharmD — Drug Manufacturing Track',           'بكالوريوس فارم دي — التصنيع الدوائي'),
    ('PT',    'PT-GEN',   'Physical Therapy & Rehabilitation',           'العلاج الطبيعي والتأهيل'),
    ('NURS',  'NURS-GEN', 'Nursing Sciences & Clinical Care',            'علوم التمريض والرعاية الإكلينيكية'),
    ('VET',   'VET-GEN',  'Veterinary Medicine & Food Safety',           'الطب البيطري وسلامة الغذاء'),
    -- Biotech, Law, Languages, Humanities, Political Science, Arts, Film, Education
    ('BIO',   'BIO-GEN',  'Molecular & Applied Biotechnology',           'التكنولوجيا الحيوية التطبيقية'),
    ('LAW',   'LAW-GEN',  'Comparative & Corporate Law',                 'الدراسات القانونية وقانون الشركات'),
    ('LANG',  'LNG-EN',   'English Linguistics & Translation',           'اللغة الإنجليزية والترجمة الفورية'),
    ('LANG',  'LNG-GER',  'German Linguistics & Translation',            'اللغة الألمانية والترجمة'),
    ('HUM',   'HUM-PSY',  'Clinical Psychology & Mass Media',            'علم النفس الإكلينيكي والإعلام'),
    ('POL',   'POL-IR',   'International Relations & Strategic Studies', 'العلاقات الدولية والدراسات الاستراتيجية'),
    ('ARTS',  'ART-DES',  'Product, Graphic & Interior Design',          'تصميم الجرافيك والمنتجات والديكور'),
    ('FILM',  'FLM-DIR',  'Cinematography, Directing & Performing',      'التصوير السينمائي والإخراج والأداء'),
    ('EDU',   'EDU-CUR',  'Educational Leadership & Curriculum',         'القيادة التربوية والمناهج')
) AS v(fac_code, code, name_en, name_ar) ON f.code = v.fac_code
ON CONFLICT (code) DO UPDATE SET
    name_en = EXCLUDED.name_en,
    name_ar = EXCLUDED.name_ar,
    faculty_id = EXCLUDED.faculty_id;

-- 3. Seed Multi-Term Curricula across ALL 17 Faculties & Levels (Fall-2026, Spring-2027, Summer-2027)
WITH m AS (SELECT m.id AS major_id, m.code AS major_code, m.faculty_id FROM public.majors m)
INSERT INTO public.courses (
    course_code, course_name, course_name_ar, department, academic_year, academic_term,
    faculty_id, major_id, credit_hours
)
SELECT v.course_code, v.course_name, v.course_name_ar, v.dept, v.yr, v.term, m.faculty_id, m.major_id, v.cr
FROM m
JOIN (VALUES
    -- === SCHOOL OF BUSINESS (BUS) — Spring & Summer Multi-Term Additions ===
    ('BIS',     'BUS108', 'Introduction to Entrepreneurship (Spring)', 'مقدمة ريادة الأعمال', 'Business Information Systems (BIS)', 1, 'Spring-2027', 3),
    ('BIS',     'BIS109', 'Web Foundations & UI Logic (Spring)', 'أساسيات تصميم الويب والواجهات', 'Business Information Systems (BIS)', 1, 'Spring-2027', 3),
    ('BIS',     'BUS110', 'Commercial Law Essentials (Summer)', 'مبادئ القانون التجاري (صيفي)', 'Business Information Systems (BIS)', 1, 'Summer-2027', 2),
    ('BIS',     'BIS208', 'Object-Oriented Java & APIs (Spring)', 'البرمجة كائنية التوجه والربط', 'Business Information Systems (BIS)', 2, 'Spring-2027', 3),
    ('BIS',     'BIS209', 'Supply Chain & Operations Systems (Summer)', 'نظم سلاسل الإمداد والعمليات (صيفي)', 'Business Information Systems (BIS)', 2, 'Summer-2027', 3),
    ('BIS',     'BIS308', 'Enterprise Data Engineering (Spring)', 'هندسة بيانات المؤسسات', 'Business Information Systems (BIS)', 3, 'Spring-2027', 3),
    ('BIS',     'BIS309', 'Applied AI Workshop (Summer)', 'ورشة الذكاء الاصطناعي التطبيقي (صيفي)', 'Business Information Systems (BIS)', 3, 'Summer-2027', 3),
    ('BIS',     'BIS408', 'Graduation Project II: Campus Scale-Out (Spring)', 'مشروع التخرج 2: النشر الحرمي', 'Business Information Systems (BIS)', 4, 'Spring-2027', 3),
    ('ACC-FIN', 'ACC208', 'Tax Accounting & Compliance (Spring)', 'محاسبة الضرائب والامتثال', 'Accounting & Finance', 2, 'Spring-2027', 3),
    ('ACC-FIN', 'FIN308', 'Islamic Banking & FinTech (Summer)', 'الصيرفة الإسلامية والتقنية المالية (صيفي)', 'Accounting & Finance', 3, 'Summer-2027', 3),
    ('BNK-FIN', 'BNK201', 'Commercial Bank Operations', 'عمليات البنوك التجارية', 'Banking & Finance', 2, 'Fall-2026', 3),
    ('BNK-FIN', 'BNK301', 'Credit Risk & Capital Markets (Spring)', 'مخاطر الائتمان وأسواق المال', 'Banking & Finance', 3, 'Spring-2027', 3),
    ('HR',      'HRM301', 'Strategic Talent Acquisition & KPIs', 'استقطاب الكفاءات ومؤشرات الأداء', 'Human Resources Management', 3, 'Fall-2026', 3),
    ('HR',      'HRM302', 'Compensation & Labor Law (Spring)', 'التعويضات وقانون العمل', 'Human Resources Management', 3, 'Spring-2027', 3),
    ('ECON',    'ECO301', 'Econometrics & Quantitative Modeling', 'الاقتصاد القياسي والنمذجة الكمية', 'Economics', 3, 'Fall-2026', 3),
    ('HOSP',    'HSP201', 'Swiss Hospitality & Hotel Ops (BHMS)', 'إدارة الضيافة الدولية والفنادق', 'Hospitality Management (BHMS Switzerland)', 2, 'Fall-2026', 3),

    -- === SCHOOL OF APPLIED HEALTH SCIENCES TECHNOLOGY (AHS — Years 1-4, Multi-Term) ===
    ('AHS-LAB', 'AHS101', 'Medical Microbiology & Lab Safety', 'الأحياء الدقيقة الطبية وسلامة المعامل', 'Medical Laboratory Technology', 1, 'Fall-2026', 3),
    ('AHS-LAB', 'AHS102', 'Clinical Biochemistry Foundations (Spring)', 'أساسيات الكيمياء الحيوية الإكلينيكية', 'Medical Laboratory Technology', 1, 'Spring-2027', 3),
    ('AHS-RAD', 'AHS103', 'Radiation Physics & Protection', 'فيزياء الإشعاع والوقاية الإشعاعية', 'Radiology & Medical Imaging Technology', 1, 'Fall-2026', 3),
    ('AHS-LAB', 'AHS201', 'Clinical Hematology & Blood Banking', 'أمراض الدم الإكلينيكية وبنك الدم', 'Medical Laboratory Technology', 2, 'Fall-2026', 3),
    ('AHS-LAB', 'AHS202', 'Diagnostic Immunology & Serology (Spring)', 'المناعة التشخيصية والأمصال', 'Medical Laboratory Technology', 2, 'Spring-2027', 3),
    ('AHS-RAD', 'AHS203', 'CT & MRI Cross-Sectional Imaging', 'التصوير المقطعي والرنين المغناطيسي', 'Radiology & Medical Imaging Technology', 2, 'Fall-2026', 3),
    ('AHS-OPT', 'AHS204', 'Ophthalmic Optics & Refraction Tech (Spring)', 'بصريات العيون وتقنيات الانكسار', 'Optics Technology', 2, 'Spring-2027', 3),
    ('AHS-ICU', 'AHS301', 'Ventilator & ICU Monitoring Equipment', 'أجهزة التنفس الصناعي ومراقبة العناية', 'Critical Case Care Technology', 3, 'Fall-2026', 3),
    ('AHS-DNT', 'AHS302', 'CAD/CAM Digital Dental Prosthetics (Spring)', 'التركيبات السنية الرقمية CAD/CAM', 'Dental Laboratory Technology', 3, 'Spring-2027', 3),
    ('AHS-HIT', 'AHS303', 'Hospital Information Systems & HL7/FHIR', 'نظم معلومات المستشفيات وتبادل البيانات', 'Health Administration & Informatics Tech', 3, 'Summer-2027', 3),
    ('AHS-LAB', 'AHS401', 'Molecular PCR Diagnostics & Internship', 'التشخيص الجزيئي PCR والتدريب الميداني', 'Medical Laboratory Technology', 4, 'Fall-2026', 4),
    ('AHS-RAD', 'AHS402', 'Interventional Radiology Tech (Spring)', 'تكنولوجيا الأشعة التداخلية', 'Radiology & Medical Imaging Technology', 4, 'Spring-2027', 4),

    -- === SCHOOL OF MEDICINE (MED — 5 Study + 2 Internship Years, Multi-Term) ===
    ('MED-GEN', 'MED102', 'Medical Physiology & Cell Biology (Spring)', 'علم وظائف الأعضاء وبيولوجيا الخلية', 'Medicine & Surgery (MB.B.Ch 5+2)', 1, 'Spring-2027', 4),
    ('MED-GEN', 'MED201', 'Clinical Pharmacology & Pathology', 'الفارماكولوجي والباثولوجيا الإكلينيكية', 'Medicine & Surgery (MB.B.Ch 5+2)', 2, 'Fall-2026', 4),
    ('MED-GEN', 'MED202', 'Neuroscience & Behavioral Medicine (Spring)', 'علوم الأعصاب والطب السلوكي', 'Medicine & Surgery (MB.B.Ch 5+2)', 2, 'Spring-2027', 4),
    ('MED-GEN', 'MED301', 'Cardiopulmonary & Renal Integrated Block', 'وحدة أمراض القلب والتنفس والكلى', 'Medicine & Surgery (MB.B.Ch 5+2)', 3, 'Fall-2026', 5),
    ('MED-GEN', 'MED401', 'Internal Medicine & Diagnostic Clerkship', 'التدريب السريري للباطنة والتشخيص', 'Medicine & Surgery (MB.B.Ch 5+2)', 4, 'Fall-2026', 5),
    ('MED-GEN', 'MED402', 'General Surgery & Trauma Care (Spring)', 'الجراحة العامة ورعاية الطوارئ', 'Medicine & Surgery (MB.B.Ch 5+2)', 4, 'Spring-2027', 5),
    ('MED-GEN', 'MED501', 'Pediatrics, OB/GYN & Community Health', 'طب الأطفال والنساء والتوليد وصحة المجتمع', 'Medicine & Surgery (MB.B.Ch 5+2)', 5, 'Fall-2026', 5),
    ('MED-GEN', 'MED601', 'Internship I — Medicine & ER Hospital Rotation', 'امتياز سنة 1 — مناوبات الباطنة والطوارئ', 'Medicine & Surgery (MB.B.Ch 5+2)', 6, 'Fall-2026', 6),
    ('MED-GEN', 'MED701', 'Internship II — Surgery & Primary Care Licensure', 'امتياز سنة 2 — مناوبات الجراحة والتأهيل للمزاولة', 'Medicine & Surgery (MB.B.Ch 5+2)', 7, 'Spring-2027', 6),

    -- === ORAL & DENTAL MEDICINE (DENT — Years 1-6) ===
    ('DENT-GEN', 'DNT102', 'Oral Histology & Embryology (Spring)', 'أنسجة وأجنة الفم والأسنان', 'Oral & Dental Surgery', 1, 'Spring-2027', 3),
    ('DENT-GEN', 'DNT201', 'Operative Preclinical Dentistry', 'العلاج التحفظي قبل السريري للأسنان', 'Oral & Dental Surgery', 2, 'Fall-2026', 4),
    ('DENT-GEN', 'DNT301', 'Fixed & Removable Prosthodontics', 'الاستعاضة السنية الثابتة والمتحركة', 'Oral & Dental Surgery', 3, 'Fall-2026', 4),
    ('DENT-GEN', 'DNT401', 'Endodontics & Periodontology Clinics (Spring)', 'عيادات علاج الجذور وأمراض اللثة', 'Oral & Dental Surgery', 4, 'Spring-2027', 4),
    ('DENT-GEN', 'DNT501', 'Maxillofacial Surgery & Implantology', 'جراحة الوجه والفكين وزراعة الأسنان', 'Oral & Dental Surgery', 5, 'Fall-2026', 4),
    ('DENT-GEN', 'DNT601', 'Dental Hospital Clinical Internship Year', 'سنة الامتياز الإكلينيكية بمستشفيات طب الأسنان', 'Oral & Dental Surgery', 6, 'Fall-2026', 6),

    -- === PHARMACY & PHARMD (PHARM — Years 1-6) ===
    ('PHARM-D',   'PHM102', 'Analytical Pharmaceutical Chemistry (Spring)', 'الكيمياء الصيدلية التحليلية', 'PharmD — Clinical Pharmacy Track', 1, 'Spring-2027', 3),
    ('PHARM-D',   'PHM201', 'Pharmaceutics & Dosage Formulation', 'الصيدلانيات وتركيب الأشكال الدوائية', 'PharmD — Clinical Pharmacy Track', 2, 'Fall-2026', 3),
    ('PHARM-IND', 'PHM301', 'GMP Industrial Drug Production & QA', 'التصنيع الدوائي الجيد GMP وضمان الجودة', 'PharmD — Drug Manufacturing Track', 3, 'Fall-2026', 3),
    ('PHARM-D',   'PHM401', 'Clinical Pharmacokinetics & Therapeutics', 'حركية الدواء والعلاجيات الإكلينيكية', 'PharmD — Clinical Pharmacy Track', 4, 'Spring-2027', 4),
    ('PHARM-D',   'PHM501', 'Oncology & ICU Clinical Pharmacotherapy', 'العلاج الدوائي للأورام والعناية المركزة', 'PharmD — Clinical Pharmacy Track', 5, 'Fall-2026', 4),
    ('PHARM-D',   'PHM601', 'PharmD Hospital Pharmacy Practice Year', 'سنة التدريب الصيدلي الميداني بالمستشفيات', 'PharmD — Clinical Pharmacy Track', 6, 'Spring-2027', 6),

    -- === PHYSICAL THERAPY (PT — Years 1-6) ===
    ('PT-GEN', 'PHT101', 'Kinesiology & Musculoskeletal Biomechanics', 'علم الحركة والميكانيكا الحيوية', 'Physical Therapy & Rehabilitation', 1, 'Fall-2026', 3),
    ('PT-GEN', 'PHT201', 'Electrotherapy & Therapeutic Modalities (Spring)', 'العلاج الكهربائي والوسائل العلاجية', 'Physical Therapy & Rehabilitation', 2, 'Spring-2027', 3),
    ('PT-GEN', 'PHT301', 'Orthopedic Physical Therapy Rehab', 'العلاج الطبيعي لأمراض وإصابات العظام', 'Physical Therapy & Rehabilitation', 3, 'Fall-2026', 4),
    ('PT-GEN', 'PHT401', 'Neurological & Pediatric Rehabilitation (Spring)', 'تأهيل الأعصاب وطب الأطفال', 'Physical Therapy & Rehabilitation', 4, 'Spring-2027', 4),
    ('PT-GEN', 'PHT501', 'Cardiopulmonary & Sports Injury Rehab', 'تأهيل القلب والرئة وإصابات الملاعب', 'Physical Therapy & Rehabilitation', 5, 'Fall-2026', 4),
    ('PT-GEN', 'PHT601', 'Physical Therapy Clinical Internship Year', 'سنة الامتياز التدريبية للعلاج الطبيعي', 'Physical Therapy & Rehabilitation', 6, 'Fall-2026', 6),

    -- === ENGINEERING & TECHNOLOGY (ENG — Prep + 4 Levels = 5 Years) ===
    ('COMP-ENG', 'CSE102', 'Engineering Calculus & Physics II (Spring)', 'تفاضل وتكامل وفيزياء هندسية 2 (إعدادي)', 'Computers Engineering & Systems', 1, 'Spring-2027', 3),
    ('MECH',     'MEC201', 'Dynamics, Kinematics & Solid Mechanics', 'الديناميكا وميكانيكا الجوامد', 'Mechatronics Engineering', 2, 'Fall-2026', 3),
    ('ARCH',     'ARC201', 'Architectural Design & Environmental BIM (Spring)', 'التصميم المعماري والنمذجة البيئية BIM', 'Architecture Engineering', 2, 'Spring-2027', 3),
    ('ENERGY',   'ERG301', 'Solar PV & Wind Power Grid Systems', 'أنظمة الطاقة الشمسية والرياح والشبكات', 'Energy & Renewable Energies', 3, 'Fall-2026', 3),
    ('CIV-STR',  'STR301', 'Reinforced Concrete & Steel Structures (Spring)', 'الخرسانة المسلحة والمنشآت المعدنية', 'Structural Engineering', 3, 'Spring-2027', 3),
    ('ECE',      'ECE401', '5G Wireless & Optical Fiber Networks', 'شبكات الجيل الخامس والألياف الضوئية', 'Electronics & Electrical Communications', 4, 'Fall-2026', 3),
    ('CHEM-PET', 'CHE501', 'Petrochemical Process Control & Design (Yr 5)', 'تصميم والتحكم في عمليات البتروكيماويات', 'Chemical & Petrochemical Engineering', 5, 'Fall-2026', 4),
    ('COMP-ENG', 'CSE502', 'Senior Capstone: Autonomous Campus Systems (Yr 5)', 'مشروع التخرج النهائي: الأنظمة الذاتية', 'Computers Engineering & Systems', 5, 'Spring-2027', 4),

    -- === NURSING (NURS — Years 1-5), VETERINARY (VET — Years 1-5), BIOTECH (BIO), APPLIED ARTS (ARTS) ===
    ('NURS-GEN', 'NUR101', 'Fundamentals of Nursing & Patient Safety', 'أساسيات التمريض وسلامة المرضى', 'Nursing Sciences & Clinical Care', 1, 'Fall-2026', 3),
    ('NURS-GEN', 'NUR201', 'Medical-Surgical Nursing Practice (Spring)', 'تمريض الباطنة والجراحة الإكلينيكي', 'Nursing Sciences & Clinical Care', 2, 'Spring-2027', 3),
    ('NURS-GEN', 'NUR401', 'Emergency, Trauma & Critical Care Nursing', 'تمريض الطوارئ والرعاية الحرجة', 'Nursing Sciences & Clinical Care', 4, 'Fall-2026', 4),
    ('NURS-GEN', 'NUR501', 'Compulsory Nursing Hospital Internship', 'سنة الامتياز التدريبية لعلوم التمريض', 'Nursing Sciences & Clinical Care', 5, 'Fall-2026', 6),

    ('VET-GEN',  'VET101', 'Veterinary Anatomy & Histology', 'التشريح البيطري وعلم الأنسجة', 'Veterinary Medicine & Food Safety', 1, 'Fall-2026', 3),
    ('VET-GEN',  'VET301', 'Veterinary Pharmacology & Food Hygiene (Spring)', 'الأدوية البيطرية وسلامة الأغذية', 'Veterinary Medicine & Food Safety', 3, 'Spring-2027', 3),
    ('VET-GEN',  'VET501', 'Zoonotic Diseases & Clinical Fieldwork', 'الأمراض المشتركة والتدريب الإكلينيكي', 'Veterinary Medicine & Food Safety', 5, 'Fall-2026', 4),

    ('BIO-GEN',  'BIO101', 'Cellular Biochemistry & Lab Genomics', 'الكيمياء الحيوية الخلوية والجينوم', 'Molecular & Applied Biotechnology', 1, 'Fall-2026', 3),
    ('BIO-GEN',  'BIO201', 'Genetic Engineering & CRISPR Design (Spring)', 'الهندسة الوراثية وتقنيات التعديل الجيني', 'Molecular & Applied Biotechnology', 2, 'Spring-2027', 3),
    ('BIO-GEN',  'BIO301', 'Bioinformatics & Protein Folding Analysis', 'المعلوماتية الحيوية وتحليل البروتينات', 'Molecular & Applied Biotechnology', 3, 'Summer-2027', 3),
    ('BIO-GEN',  'BIO401', 'Bioprocess Engineering & Vaccines Capstone', 'هندسة العمليات الحيوية واللقاحات', 'Molecular & Applied Biotechnology', 4, 'Spring-2027', 4),

    ('ART-DES',  'ART101', 'Freehand Drawing & Color Theory (Prep Year)', 'الرسم الحر ونظريات اللون (إعدادي)', 'Product, Graphic & Interior Design', 1, 'Fall-2026', 3),
    ('ART-DES',  'ART301', 'Brand Identity & Digital Typography (Spring)', 'الهوية البصرية والتايبوغرافي الرقمي', 'Product, Graphic & Interior Design', 3, 'Spring-2027', 3),
    ('ART-DES',  'ART501', 'Senior Industrial & Interior Studio (Yr 5)', 'ستوديو التخرج للتصميم الصناعي والداخلي', 'Product, Graphic & Interior Design', 5, 'Spring-2027', 4),

    -- === LAW, LANGUAGES, HUMANITIES, POLITICAL SCIENCE, FILMMAKING, EDUCATION ===
    ('LAW-GEN', 'LAW101', 'Introduction to Legal Sciences & Constitutional Law', 'المدخل للعلوم القانونية والقانون الدستوري', 'Comparative & Corporate Law', 1, 'Fall-2026', 3),
    ('LAW-GEN', 'LAW201', 'Egyptian Civil Obligations & Contracts (Spring)', 'القانون المدني — الالتزامات والعقود', 'Comparative & Corporate Law', 2, 'Spring-2027', 3),
    ('LAW-GEN', 'LAW301', 'Commercial & Digital Privacy Law (Law 151/2020)', 'القانون التجاري وحماية البيانات الشخصية', 'Comparative & Corporate Law', 3, 'Fall-2026', 3),
    ('LAW-GEN', 'LAW401', 'International Commercial Arbitration (Spring)', 'التحكيم التجاري الدولي', 'Comparative & Corporate Law', 4, 'Spring-2027', 3),

    ('LNG-EN',  'LNG201', 'Simultaneous Interpreting & Media Translation', 'الترجمة الفورية والترجمة الإعلامية', 'English Linguistics & Translation', 2, 'Spring-2027', 3),
    ('LNG-GER', 'LNG301', 'German Technical & Business Translation', 'الترجمة التقنية والتجارية الألمانية', 'German Linguistics & Translation', 3, 'Fall-2026', 3),
    ('LNG-EN',  'LNG401', 'AI-Assisted Corpus Linguistics (Summer)', 'لغويات المدونات والترجمة بمساعدة الذكاء', 'English Linguistics & Translation', 4, 'Summer-2027', 3),

    ('HUM-PSY', 'HUM101', 'General Psychology & Research Design', 'علم النفس العام ومناهج البحث', 'Clinical Psychology & Mass Media', 1, 'Fall-2026', 3),
    ('HUM-PSY', 'HUM201', 'Cognitive Behavioral Assessment (Spring)', 'التقييم النفسي المعرفي السلوكي', 'Clinical Psychology & Mass Media', 2, 'Spring-2027', 3),
    ('HUM-PSY', 'HUM301', 'Digital Journalism & Media Ethics', 'الصحافة الرقمية وأخلاقيات الإعلام', 'Clinical Psychology & Mass Media', 3, 'Fall-2026', 3),

    ('POL-IR',  'POL101', 'Principles of Political Science & Public Policy', 'مبادئ العلوم السياسية والسياسات العامة', 'International Relations & Strategic Studies', 1, 'Fall-2026', 3),
    ('POL-IR',  'POL301', 'Middle East Diplomacy & International Law (Spring)', 'دبلوماسية الشرق الأوسط والقانون الدولي', 'International Relations & Strategic Studies', 3, 'Spring-2027', 3),

    ('FLM-DIR', 'FLM101', 'History of Cinema & Visual Storytelling', 'تاريخ السينما والسرد البصري', 'Cinematography, Directing & Performing', 1, 'Fall-2026', 3),
    ('FLM-DIR', 'FLM201', 'Directing Actors & Sound Design (Spring)', 'إدارة الممثلين وتصميم الصوت السينمائي', 'Cinematography, Directing & Performing', 2, 'Spring-2027', 3),
    ('FLM-DIR', 'FLM401', 'Senior Narrative Film Production Lab', 'معمل إنتاج أفلام التخرج الروائية', 'Cinematography, Directing & Performing', 4, 'Fall-2026', 4),

    ('EDU-CUR', 'EDU101', 'Educational Leadership & Smart EdTech Systems', 'القيادة التربوية ونظم تكنولوجيا التعليم الذكية', 'Educational Leadership & Curriculum', 1, 'Fall-2026', 3),
    ('EDU-CUR', 'EDU201', 'Higher Education Assessment & Capstone Thesis (Spring)', 'التقويم الجامعي ورسالة الماجستير المهني', 'Educational Leadership & Curriculum', 2, 'Spring-2027', 4)
) AS v(maj_code, course_code, course_name, course_name_ar, dept, yr, term, cr)
  ON m.major_code = v.maj_code
ON CONFLICT (course_code) DO UPDATE SET
    course_name = EXCLUDED.course_name,
    course_name_ar = EXCLUDED.course_name_ar,
    faculty_id = EXCLUDED.faculty_id,
    major_id = EXCLUDED.major_id,
    department = EXCLUDED.department,
    academic_year = EXCLUDED.academic_year,
    academic_term = EXCLUDED.academic_term,
    credit_hours = EXCLUDED.credit_hours;

-- 4. Guarantee Section A (Morning) & Section B (Afternoon) sessions for every course across all 17 schools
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
    (abs(hashtext(co.course_code)) % 42),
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
    (abs(hashtext(co.course_code || '_b')) % 26),
    'scheduled',
    'Mon & Wed · 02:00 PM – 04:00 PM',
    'الإثنين والأربعاء · 02:00 م – 04:00 م',
    'Dr. Hoda El-Sharif',
    'د. هدى الشريف'
FROM public.courses co
WHERE (SELECT count(*) FROM public.class_sessions cs WHERE cs.course_id = co.id) < 2;
