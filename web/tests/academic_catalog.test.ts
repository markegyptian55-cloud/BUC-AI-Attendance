import { describe, expect, it } from 'vitest';
import {
  filterStudentCatalogCourses,
  formatFacultyDurationTag,
  getFacultyYears,
  type CourseCatalogEntry,
  type FacultyCatalogEntry,
} from '../src/lib/academic/catalog';

const MED_FAC: FacultyCatalogEntry = {
  id: 'fac-med',
  code: 'MED',
  name_en: 'School of Medicine',
  name_ar: 'كلية الطب البشري',
  duration_years: 7,
  study_years: 5,
  internship_years: 2,
  has_prep_year: false,
  total_credits: 220,
};

const ENG_FAC: FacultyCatalogEntry = {
  id: 'fac-eng',
  code: 'ENG',
  name_en: 'School of Engineering & Technology',
  name_ar: 'كلية الهندسة والتكنولوجيا',
  duration_years: 5,
  study_years: 4,
  internship_years: 0,
  has_prep_year: true,
  total_credits: 165,
};

const AHS_FAC: FacultyCatalogEntry = {
  id: 'fac-ahs',
  code: 'AHS',
  name_en: 'School of Applied Health Sciences Technology',
  name_ar: 'كلية تكنولوجيا العلوم الصحية التطبيقية',
  duration_years: 4,
  study_years: 4,
  internship_years: 0,
  has_prep_year: false,
  total_credits: 130,
};

const SAMPLE_COURSES: CourseCatalogEntry[] = [
  { id: 'c1', course_code: 'BIS203', faculty_id: 'fac-bus', major_id: 'maj-bis', academic_year: 2, academic_term: 'Fall-2026' },
  { id: 'c2', course_code: 'AI305', faculty_id: 'fac-bus', major_id: 'maj-bis', academic_year: 3, academic_term: 'Fall-2026' },
  { id: 'c3', course_code: 'AHS201', faculty_id: 'fac-ahs', major_id: 'maj-ahs-lab', academic_year: 2, academic_term: 'Fall-2026' },
  { id: 'c4', course_code: 'AHS202', faculty_id: 'fac-ahs', major_id: 'maj-ahs-lab', academic_year: 2, academic_term: 'Spring-2027' },
  { id: 'c5', course_code: 'MED601', faculty_id: 'fac-med', major_id: 'maj-med', academic_year: 6, academic_term: 'Fall-2026' },
];

describe('BUC Academic Governance & Strict Faculty Isolation', () => {
  it('builds dynamic 1..7 year standings including Freshman/Prep and Clinical Internship years', () => {
    const medYears = getFacultyYears(MED_FAC);
    expect(medYears).toHaveLength(7);
    expect(medYears[0].kind).toBe('new_student');
    expect(medYears[0].labelEn).toContain('New Student');
    expect(medYears[5].kind).toBe('internship');
    expect(medYears[5].labelEn).toContain('Internship 1');
    expect(medYears[6].labelAr).toContain('امتياز إكلينيكي 2');

    const engYears = getFacultyYears(ENG_FAC);
    expect(engYears).toHaveLength(5);
    expect(engYears[0].kind).toBe('prep_student');
    expect(engYears[0].labelAr).toContain('الإعدادية');

    const ahsYears = getFacultyYears(AHS_FAC);
    expect(ahsYears).toHaveLength(4);
    expect(formatFacultyDurationTag(MED_FAC, 'en')).toBe('7Y (5 Study + 2 Internship)');
  });

  it('never leaks courses from Business or other faculties into Applied Health Sciences', () => {
    const res = filterStudentCatalogCourses({
      courses: SAMPLE_COURSES,
      lockedFacultyId: 'fac-ahs',
      selectedMajorId: 'maj-ahs-lab',
      selectedYear: 2,
      selectedTerm: 'Fall-2026',
    });
    expect(res.mode).toBe('exact_major');
    expect(res.items.map((c) => c.course_code)).toEqual(['AHS201']);

    // Selecting a level with no courses in AHS must return empty (NEVER Business AI305/BIS203!)
    const emptyLevel = filterStudentCatalogCourses({
      courses: SAMPLE_COURSES,
      lockedFacultyId: 'fac-ahs',
      selectedMajorId: 'maj-ahs-lab',
      selectedYear: 4,
      selectedTerm: 'Fall-2026',
    });
    expect(emptyLevel.mode).toBe('empty');
    expect(emptyLevel.items).toHaveLength(0);
  });

  it('filters strictly by academic term inside the locked faculty', () => {
    const springOnly = filterStudentCatalogCourses({
      courses: SAMPLE_COURSES,
      lockedFacultyId: 'fac-ahs',
      selectedMajorId: 'maj-ahs-lab',
      selectedYear: 2,
      selectedTerm: 'Spring-2027',
    });
    expect(springOnly.items.map((c) => c.course_code)).toEqual(['AHS202']);

    const allTerms = filterStudentCatalogCourses({
      courses: SAMPLE_COURSES,
      lockedFacultyId: 'fac-ahs',
      selectedMajorId: 'maj-ahs-lab',
      selectedYear: 2,
      selectedTerm: 'ALL',
    });
    expect(allTerms.items.map((c) => c.course_code)).toEqual(['AHS201', 'AHS202']);
  });

  it('shares level courses only inside the same faculty when another department in that faculty hosts core level lectures', () => {
    const sharedRes = filterStudentCatalogCourses({
      courses: SAMPLE_COURSES,
      lockedFacultyId: 'fac-ahs',
      selectedMajorId: 'maj-ahs-rad',
      selectedYear: 2,
      selectedTerm: 'Fall-2026',
    });
    expect(sharedRes.mode).toBe('faculty_shared_level');
    expect(sharedRes.items.map((c) => c.course_code)).toEqual(['AHS201']);
    expect(sharedRes.items.some((c) => c.faculty_id !== 'fac-ahs')).toBe(false);
  });
});
