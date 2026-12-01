export interface FacultyCatalogEntry {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  duration_years: number;
  study_years?: number | null;
  internship_years?: number | null;
  has_prep_year?: boolean | null;
  total_credits?: number | null;
  credit_system_en?: string | null;
  credit_system_ar?: string | null;
}

export interface CourseCatalogEntry {
  id: string;
  course_code: string;
  faculty_id?: string | null;
  major_id?: string | null;
  academic_year: number;
  academic_term: string;
}

export interface AcademicStandingOption {
  year: number;
  kind: 'new_student' | 'prep_student' | 'study_level' | 'internship';
  labelEn: string;
  labelAr: string;
}

export const BUC_ACADEMIC_TERMS = [
  { id: 'ALL', labelEn: 'All Terms', labelAr: 'كل الترمات' },
  { id: 'Fall-2026', labelEn: 'Term 1 · Fall 2026', labelAr: 'الترم الأول · خريف 2026' },
  { id: 'Spring-2027', labelEn: 'Term 2 · Spring 2027', labelAr: 'الترم الثاني · ربيع 2027' },
  { id: 'Summer-2027', labelEn: 'Term 3 · Summer Intensive', labelAr: 'الفصل الصيفي المكثف 2027' },
] as const;

export type BucTermId = (typeof BUC_ACADEMIC_TERMS)[number]['id'];

/**
 * Generates authentic standing options (Year 1..duration_years) for a BUC school,
 * distinguishing Freshman/Prep New Students, main study levels, and clinical internship years.
 */
export function getFacultyYears(faculty: FacultyCatalogEntry | null | undefined): AcademicStandingOption[] {
  const total = Math.max(2, Math.min(7, faculty?.duration_years ?? 4));
  const internYears = Math.max(0, faculty?.internship_years ?? 0);
  const studyYears = Math.min(total, Math.max(1, faculty?.study_years ?? total - internYears));
  const hasPrep = Boolean(
    faculty?.has_prep_year || faculty?.code === 'ENG' || faculty?.code === 'ARTS'
  );
  const isGrad = faculty?.code === 'EDU';

  const options: AcademicStandingOption[] = [];
  for (let yr = 1; yr <= total; yr += 1) {
    if (yr === 1) {
      if (hasPrep) {
        options.push({
          year: yr,
          kind: 'prep_student',
          labelEn: 'Prep Year — New Student',
          labelAr: 'الفرقة الإعدادية — طالب مستجد',
        });
      } else if (isGrad) {
        options.push({
          year: yr,
          kind: 'new_student',
          labelEn: 'Year 1 — New Graduate Student',
          labelAr: 'السنة الأولى — دراسات عليا (مستجد)',
        });
      } else {
        options.push({
          year: yr,
          kind: 'new_student',
          labelEn: 'Year 1 — New Student',
          labelAr: 'الفرقة الأولى — طالب مستجد',
        });
      }
      continue;
    }

    if (internYears > 0 && yr > studyYears) {
      const internIndex = yr - studyYears;
      options.push({
        year: yr,
        kind: 'internship',
        labelEn:
          internYears > 1
            ? `Year ${yr} — Clinical Internship ${internIndex}`
            : `Year ${yr} — Internship Year`,
        labelAr:
          internYears > 1
            ? `السنة ${yr} — امتياز إكلينيكي ${internIndex}`
            : `السنة ${yr} — سنة الامتياز والتدريب`,
      });
      continue;
    }

    options.push({
      year: yr,
      kind: 'study_level',
      labelEn: `Year ${yr}`,
      labelAr: `الفرقة ${yr}`,
    });
  }
  return options;
}

export function formatFacultyDurationTag(
  faculty: FacultyCatalogEntry | null | undefined,
  lang: 'en' | 'ar'
): string {
  if (!faculty) return '';
  const total = faculty.duration_years;
  const intern = Math.max(0, faculty.internship_years ?? 0);
  const study = Math.max(1, faculty.study_years ?? total - intern);
  if (lang === 'ar') {
    if (intern > 0) return `${total} سنوات (${study} دراسة + ${intern} امتياز)`;
    if (faculty.has_prep_year) return `${total} سنوات (إعدادي + ${Math.max(1, study)} فرق)`;
    return `${total} سنوات`;
  }
  if (intern > 0) return `${total}Y (${study} Study + ${intern} Internship)`;
  if (faculty.has_prep_year) return `${total}Y (Prep + ${Math.max(1, study)} Levels)`;
  return `${total}Y`;
}

export interface CatalogFilterResult<T extends CourseCatalogEntry> {
  items: T[];
  mode: 'exact_major' | 'faculty_shared_level' | 'empty';
}

/**
 * Strictly scopes courses to `lockedFacultyId` so courses from unrelated BUC schools
 * NEVER leak into another faculty's catalog dropdown.
 */
export function filterStudentCatalogCourses<T extends CourseCatalogEntry>({
  courses,
  lockedFacultyId,
  selectedMajorId,
  selectedYear,
  selectedTerm,
}: {
  courses: T[];
  lockedFacultyId: string;
  selectedMajorId: string;
  selectedYear: number;
  selectedTerm: string;
}): CatalogFilterResult<T> {
  if (!lockedFacultyId) {
    return { items: [], mode: 'empty' };
  }

  const facultyCourses = courses.filter((c) => c.faculty_id === lockedFacultyId);
  if (facultyCourses.length === 0) {
    return { items: [], mode: 'empty' };
  }

  const termCourses =
    selectedTerm && selectedTerm !== 'ALL'
      ? facultyCourses.filter((c) => c.academic_term === selectedTerm)
      : facultyCourses;

  const yearAndTermCourses = termCourses.filter((c) => c.academic_year === selectedYear);

  if (selectedMajorId) {
    const exactMajorMatches = yearAndTermCourses.filter((c) => c.major_id === selectedMajorId);
    if (exactMajorMatches.length > 0) {
      return { items: exactMajorMatches, mode: 'exact_major' };
    }
  }

  // Only show other courses strictly inside the SAME locked Faculty (same Year & Term), NEVER cross-faculty.
  if (yearAndTermCourses.length > 0) {
    return {
      items: yearAndTermCourses,
      mode: selectedMajorId ? 'faculty_shared_level' : 'exact_major',
    };
  }

  return { items: [], mode: 'empty' };
}

export function getTermLabel(term: string, lang: 'en' | 'ar'): string {
  const found = BUC_ACADEMIC_TERMS.find((item) => item.id === term);
  if (found) return lang === 'ar' ? found.labelAr : found.labelEn;
  return term;
}
