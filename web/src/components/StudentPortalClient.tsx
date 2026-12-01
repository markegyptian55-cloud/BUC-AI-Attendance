'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  CalendarClock,
  Camera,
  CheckCircle2,
  FileWarning,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PortalFooter, PortalNav } from '@/components/PortalNav';
import { StatusBadge, toneForEnrollment, toneForWarning } from '@/components/StatusBadge';
import { useLang } from '@/components/LanguageProvider';
import {
  BUC_ACADEMIC_TERMS,
  filterStudentCatalogCourses,
  formatFacultyDurationTag,
  getFacultyYears,
  getTermLabel,
  type BucTermId,
  type FacultyCatalogEntry,
} from '@/lib/academic/catalog';
import {
  getAttendanceStatusLabel,
  getDisputeStatusLabel,
  getEnrollmentStatusLabel,
  getSystemReasonLabel,
  getWarningLabel,
} from '@/lib/i18n';
import type { Database } from '@/types/supabase';

type StudentRow = Database['public']['Tables']['students']['Row'];
type FacultyRow = FacultyCatalogEntry & Database['public']['Tables']['faculties']['Row'];
type MajorRow = Database['public']['Tables']['majors']['Row'];
type CourseRow = Database['public']['Tables']['courses']['Row'];
type SessionRow = Database['public']['Tables']['class_sessions']['Row'] & {
  courses?: Pick<CourseRow, 'course_code' | 'course_name' | 'course_name_ar'> | null;
  classrooms?: { room_number: string; building: string } | null;
};
type EnrollmentRow = Database['public']['Tables']['course_enrollments']['Row'] & {
  courses?: Pick<CourseRow, 'course_code' | 'course_name' | 'course_name_ar'> | null;
  class_sessions?: {
    section_label: string;
    scheduled_start: string;
    classrooms?: { room_number: string } | null;
  } | null;
};
type AttendanceRow = Database['public']['Tables']['attendance_records']['Row'] & {
  class_sessions?: {
    section_label: string;
    scheduled_start: string;
    courses?: { course_code: string; course_name: string; course_name_ar?: string | null } | null;
  } | null;
};
type DisputeRow = Database['public']['Tables']['access_disputes']['Row'];

export function StudentPortalClient({
  userEmail,
  userName,
  role,
  initialStudent,
  faculties = [],
  majors = [],
  courses,
  sessions: initialSessions,
  initialEnrollments,
  attendanceRecords,
  initialDisputes,
}: {
  userEmail: string;
  userName: string;
  role: Database['public']['Enums']['user_role'];
  initialStudent: StudentRow | null;
  faculties?: FacultyRow[];
  majors?: MajorRow[];
  courses: CourseRow[];
  sessions: SessionRow[];
  initialEnrollments: EnrollmentRow[];
  attendanceRecords: AttendanceRow[];
  initialDisputes: DisputeRow[];
}) {
  const supabase = createClient();
  const { lang, t } = useLang();
  const [student, setStudent] = useState<StudentRow | null>(initialStudent);
  const [sessions, setSessions] = useState<SessionRow[]>(initialSessions);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>(initialEnrollments);
  const [disputes, setDisputes] = useState<DisputeRow[]>(initialDisputes);

  const defaultFaculty = faculties.find((f) => f.code === 'BUS') ?? faculties[0] ?? null;

  // Strictly lock Student to their Gate-registered Faculty (no free cross-faculty switching!)
  const lockedFacultyObj = student
    ? faculties.find((f) => f.id === student.faculty_id) ??
      faculties.find((f) => f.name_en.toLowerCase() === student.faculty.toLowerCase()) ??
      defaultFaculty
    : defaultFaculty;
  const activeFacultyId = lockedFacultyObj?.id ?? '';
  const facultyMajors = majors.filter((m) => !activeFacultyId || m.faculty_id === activeFacultyId);
  const initialMajor =
    (student?.major_id ? facultyMajors.find((m) => m.id === student.major_id) : null) ??
    facultyMajors.find((m) => student?.department && m.name_en.toLowerCase() === student.department.toLowerCase()) ??
    facultyMajors[0] ??
    null;

  const [selectedMajorId, setSelectedMajorId] = useState<string>(initialMajor?.id ?? '');
  const resolvedMajorId = facultyMajors.some((m) => m.id === selectedMajorId)
    ? selectedMajorId
    : facultyMajors[0]?.id ?? '';

  const facultyYearOptions = getFacultyYears(lockedFacultyObj);
  const maxYearForFaculty = lockedFacultyObj?.duration_years ?? 4;
  const [selectedYearFilter, setSelectedYearFilter] = useState<number>(() =>
    Math.max(1, Math.min(maxYearForFaculty, initialStudent?.academic_year ?? 1))
  );
  const boundedYearFilter = Math.max(1, Math.min(maxYearForFaculty, selectedYearFilter));
  const [selectedTermFilter, setSelectedTermFilter] = useState<BucTermId>('ALL');

  const catalogResult = filterStudentCatalogCourses({
    courses,
    lockedFacultyId: activeFacultyId,
    selectedMajorId: resolvedMajorId,
    selectedYear: boundedYearFilter,
    selectedTerm: selectedTermFilter,
  });
  const catalogCourses = catalogResult.items;

  const [selectedCourseId, setSelectedCourseId] = useState<string>(catalogCourses[0]?.id ?? '');
  const activeCourseId = catalogCourses.some((c) => c.id === selectedCourseId)
    ? selectedCourseId
    : catalogCourses[0]?.id ?? '';
  const activeCourseObj = catalogCourses.find((c) => c.id === activeCourseId) ?? null;
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [enrollMsg, setEnrollMsg] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const [disputeSessionId, setDisputeSessionId] = useState<string>('');
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeSystemReason, setDisputeSystemReason] = useState('section_full_or_schedule_conflict');
  const [showTransferForm, setShowTransferForm] = useState(false);
  const [transferTargetFacultyId, setTransferTargetFacultyId] = useState<string>(
    () => faculties.find((f) => f.id !== activeFacultyId)?.id ?? ''
  );
  const [transferReason, setTransferReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [renderNowMs] = useState(() => Date.now());

  // Unlinked self-signup completion state (Faculty + Dynamic Standing chosen once, then locked)
  const [uniNumber, setUniNumber] = useState('');
  const [fullName, setFullName] = useState(userName);
  const [selfFacultyId, setSelfFacultyId] = useState<string>(defaultFaculty?.id ?? '');
  const selfFacultyObj = faculties.find((f) => f.id === selfFacultyId) ?? defaultFaculty;
  const selfYearOptions = getFacultyYears(selfFacultyObj);
  const [year, setYear] = useState(1);

  const courseSessions = sessions.filter((s) => s.course_id === activeCourseId);

  async function handleLinkStudentProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const pickedFac = selfFacultyObj;
      const boundedYear = Math.max(1, Math.min(pickedFac?.duration_years ?? 4, year));
      const { data, error } = await supabase
        .from('students')
        .insert({
          profile_id: user.id,
          university_student_number: uniNumber.trim(),
          full_name: fullName.trim() || userName,
          email: userEmail,
          faculty_id: pickedFac?.id ?? null,
          faculty: pickedFac?.name_en ?? 'School of Business & Economics',
          department: pickedFac?.name_en ?? 'General',
          academic_year: boundedYear,
          enrollment_status: 'unregistered',
        })
        .select('*')
        .single();
      if (error) throw error;
      setStudent(data);
    } catch (err) {
      setEnrollMsg({ tone: 'danger', text: err instanceof Error ? err.message : t('authErrGeneric') });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmMajor() {
    if (!student || !resolvedMajorId) return;
    setBusy(true);
    setEnrollMsg(null);
    try {
      const { data, error } = await supabase.rpc('student_set_major', {
        p_student_id: student.id,
        p_major_id: resolvedMajorId,
        p_academic_year: boundedYearFilter,
      });
      if (error) throw error;
      const res = (data ?? {}) as { major_id?: string; department?: string; academic_year?: number };
      setStudent((prev) =>
        prev
          ? {
              ...prev,
              major_id: res.major_id ?? resolvedMajorId,
              department: res.department ?? prev.department,
              academic_year: res.academic_year ?? boundedYearFilter,
            }
          : prev
      );
      setEnrollMsg({ tone: 'success', text: t('stuMajorSavedBanner') });
    } catch (err) {
      setEnrollMsg({ tone: 'danger', text: err instanceof Error ? err.message : t('authErrGeneric') });
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestFacultyTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!student || !transferTargetFacultyId || !transferReason.trim()) return;
    setBusy(true);
    setEnrollMsg(null);
    try {
      const { data, error } = await supabase.rpc('student_request_faculty_transfer', {
        p_student_id: student.id,
        p_target_faculty_id: transferTargetFacultyId,
        p_reason: transferReason.trim(),
      });
      if (error) throw error;
      const res = (data ?? {}) as { dispute_id?: string };
      const { data: refreshedDisputes } = await supabase
        .from('access_disputes')
        .select('*')
        .eq('student_id', student.id)
        .order('created_at', { ascending: false });
      if (refreshedDisputes) setDisputes(refreshedDisputes);
      setShowTransferForm(false);
      setTransferReason('');
      setEnrollMsg({
        tone: res.dispute_id ? 'success' : 'warning',
        text: t('stuTransferSentBanner'),
      });
    } catch (err) {
      setEnrollMsg({ tone: 'danger', text: err instanceof Error ? err.message : t('authErrGeneric') });
    } finally {
      setBusy(false);
    }
  }

  async function handleSmartEnroll() {
    if (!student || !activeCourseId) return;
    setBusy(true);
    setEnrollMsg(null);
    try {
      const { data, error } = await supabase.rpc('student_enroll_course_smart', {
        p_student_id: student.id,
        p_course_id: activeCourseId,
        p_preferred_session_id: selectedSessionId || undefined,
        p_academic_term: activeCourseObj?.academic_term ?? undefined,
      });
      if (error) throw error;
      const res = data as Record<string, unknown>;
      const rerouted = Boolean(res.rerouted_to_alternate);
      const sec = String(res.section_label ?? '');
      const room = String(res.room_number ?? '');
      const seat = res.seat_number ? ` · ${t('stuSeatNumberBadge')}${res.seat_number}` : '';

      setEnrollMsg({
        tone: rerouted ? 'warning' : 'success',
        text: rerouted
          ? `${t('stuAutoReroutedNotice')} ${sec} (${t('stuRoomPrefix')} ${room}${seat})`
          : `${t('stuEnrolledClean')} ${sec} (${t('stuRoomPrefix')} ${room}${seat})`,
      });

      const [{ data: refreshed }, { data: refreshedSessions }] = await Promise.all([
        supabase
          .from('course_enrollments')
          .select(
            '*, courses(course_code, course_name, course_name_ar), class_sessions(section_label, scheduled_start, classrooms(room_number))'
          )
          .eq('student_id', student.id)
          .eq('status', 'active'),
        supabase
          .from('class_sessions')
          .select('*, courses(course_code, course_name, course_name_ar), classrooms(room_number, building)')
          .in('status', ['scheduled', 'active'])
          .order('scheduled_start'),
      ]);
      if (refreshed) setEnrollments(refreshed as unknown as EnrollmentRow[]);
      if (refreshedSessions) setSessions(refreshedSessions as unknown as SessionRow[]);
    } catch (err) {
      setEnrollMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : t('authErrGeneric'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!student || !disputeReason.trim()) return;
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from('access_disputes')
        .insert({
          student_id: student.id,
          class_session_id: disputeSessionId || null,
          attempted_action: 'classroom_or_gate_access',
          system_denial_reason: disputeSystemReason,
          student_message: disputeReason.trim(),
        })
        .select('*')
        .single();
      if (error) throw error;
      setDisputes((prev) => [data, ...prev]);
      setDisputeReason('');
    } catch (err) {
      setEnrollMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : t('authErrGeneric'),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F5EF]">
      <PortalNav userEmail={userEmail} userName={userName} role={role} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {!student ? (
          <section className="buc-card p-6 lg:p-8">
            <h2 className="text-lg font-bold text-[#14213D]">{t('stuCompleteTitle')}</h2>
            <p className="mt-1 text-sm text-[#5E6878]">{t('stuCompleteDesc')}</p>
            <form onSubmit={handleLinkStudentProfile} className="mt-4 grid gap-4 sm:grid-cols-2">
              <input
                required
                dir="ltr"
                value={uniNumber}
                onChange={(e) => setUniNumber(e.target.value)}
                placeholder={t('stuUniNumPh')}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm font-mono"
              />
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('stuFullNamePh')}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
              />
              <select
                value={selfFacultyId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelfFacultyId(nextId);
                  const nextFac = faculties.find((f) => f.id === nextId);
                  if (nextFac && year > nextFac.duration_years) setYear(1);
                }}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm font-semibold text-[#14213D]"
              >
                {faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {lang === 'ar' ? f.name_ar : f.name_en} · {formatFacultyDurationTag(f, lang)}
                  </option>
                ))}
              </select>
              <select
                value={Math.min(year, selfFacultyObj?.duration_years ?? 4)}
                onChange={(e) => setYear(Number(e.target.value))}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
              >
                {selfYearOptions.map((opt) => (
                  <option key={opt.year} value={opt.year}>
                    {lang === 'ar' ? opt.labelAr : opt.labelEn}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={busy} className="buc-btn-primary px-5 py-2.5 text-sm sm:col-span-2">
                {t('stuSaveRecord')}
              </button>
            </form>
          </section>
        ) : (
          <>
            {(student.enrollment_status === 'suspended' || student.enrollment_status === 'rejected') && (
              <div className="flex items-start gap-3 rounded-2xl border-2 border-[#B91C1C] bg-[#FEF2F2] p-4 text-[#991B1B]">
                <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0" />
                <div>
                  <h2 className="text-base font-bold">
                    {t('stuAccessDenied')} ({getEnrollmentStatusLabel(student.enrollment_status, lang)})
                  </h2>
                  <p className="mt-1 text-sm font-medium">
                    {t('stuReasonPrefix')} {student.suspension_reason || student.denial_reason || t('stuContactAffairs')}
                  </p>
                </div>
              </div>
            )}

            {/* KPI Summary Row */}
            <section className="grid gap-4 md:grid-cols-3">
              <div className="buc-card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5E6878]">
                  {t('stuIdentityLabel')}
                </p>
                <p className="mt-1 text-lg font-bold text-[#14213D]">{student.full_name}</p>
                <p className="font-mono text-xs text-[#5E6878]">
                  {t('stuIdPrefix')}
                  <span dir="ltr">{student.university_student_number}</span> · {student.department}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusBadge tone={toneForEnrollment(student.enrollment_status)}>
                    {getEnrollmentStatusLabel(student.enrollment_status, lang)}
                  </StatusBadge>
                  {student.valid_until && (
                    <StatusBadge
                      tone={new Date(student.valid_until).getTime() < renderNowMs ? 'danger' : 'amber'}
                    >
                      {t('stuPassValidityPrefix')}{' '}
                      <span dir="ltr">{student.valid_until.slice(0, 10)}</span>
                      {student.membership_years ? ` (${student.membership_years}Y)` : ''}
                    </StatusBadge>
                  )}
                  <Link
                    href="/student/enroll"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#B5570B] hover:underline"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {student.enrollment_status === 'unregistered' ? t('stuEnrollPoses') : t('stuManageBio')}
                  </Link>
                </div>
              </div>

              <div className="buc-card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5E6878]">
                  {t('stuLedgerTitle')}
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="tabular-nums text-3xl font-bold text-[#14213D]">
                    {student.attendance_points}
                  </span>
                  <span className="text-sm text-[#5E6878]">{t('stuPointsUnit')}</span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <StatusBadge tone={toneForWarning(student.warning_level)}>
                    {t('stuWarningPrefix')} {getWarningLabel(student.warning_level, lang)}
                  </StatusBadge>
                </div>
              </div>

              <div className="buc-card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5E6878]">
                  {t('stuTimingTitle')}
                </p>
                <ul className="mt-2 space-y-1 text-xs text-[#3E4A5C]">
                  <li>• {t('stuRule1')}</li>
                  <li>• {t('stuRule2')}</li>
                  <li>• {t('stuRule3')}</li>
                  <li>• {t('stuRule4')}</li>
                </ul>
              </div>
            </section>

            {/* BUC 16-Faculty Academic Catalog & 60-Seat Auto-Allocator */}
            <section className="buc-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
                    <BookOpen className="h-5 w-5 text-[#B5570B]" />
                    {faculties.length > 0 ? t('stuCatalogTitle') : t('stuCoursesTitle')}
                  </h2>
                  <p className="text-xs text-[#5E6878]">
                    {faculties.length > 0 ? t('stuCatalogSubtitle') : t('stuCoursesDesc')}
                  </p>
                </div>
                <span className="rounded-lg bg-[#EDE7DA] px-2.5 py-1 text-xs font-semibold text-[#14213D]">
                  {catalogCourses.length} {t('stuCatalogCoursesCount')}
                </span>
              </div>

              {enrollMsg && (
                <div
                  className={`mt-4 flex items-center gap-2 rounded-xl border p-3 text-xs font-medium ${
                    enrollMsg.tone === 'success'
                      ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                      : enrollMsg.tone === 'warning'
                      ? 'border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]'
                      : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                >
                  {enrollMsg.tone === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{enrollMsg.text}</span>
                </div>
              )}

              {faculties.length > 0 && (
                <div className="mt-4 space-y-4">
                  {/* Locked Faculty Card + Transfer Request Trigger */}
                  <div
                    data-testid="stu-locked-faculty"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D8D1C3] bg-[#F7F5EF] p-3.5"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#14213D] px-2.5 py-0.5 text-[11px] font-bold text-[#F29B4A]">
                          <Lock className="h-3 w-3" />
                          {t('stuFacultyLockedBadge')}
                        </span>
                        <span className="text-sm font-bold text-[#14213D]">
                          {lang === 'ar'
                            ? lockedFacultyObj?.name_ar || student.faculty
                            : lockedFacultyObj?.name_en || student.faculty}
                        </span>
                        {lockedFacultyObj && (
                          <StatusBadge tone="amber">
                            {formatFacultyDurationTag(lockedFacultyObj, lang)}
                            {lockedFacultyObj.total_credits ? ` · ${lockedFacultyObj.total_credits} Cr` : ''}
                          </StatusBadge>
                        )}
                      </div>
                      <p className="text-[11px] text-[#5E6878]">{t('stuFacultyLockDesc')}</p>
                    </div>
                    <button
                      type="button"
                      data-testid="stu-req-transfer-btn"
                      onClick={() => setShowTransferForm((v) => !v)}
                      className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5 text-[#B5570B]" />
                      {t('stuReqTransferBtn')}
                    </button>
                  </div>

                  {showTransferForm && (
                    <form
                      data-testid="stu-transfer-form"
                      onSubmit={handleRequestFacultyTransfer}
                      className="grid gap-3 rounded-xl border border-[#F29B4A] bg-[#FFF8EE] p-4 sm:grid-cols-3"
                    >
                      <div className="sm:col-span-3">
                        <p className="text-xs font-bold text-[#994606]">{t('stuTransferModalTitle')}</p>
                      </div>
                      <select
                        value={transferTargetFacultyId}
                        onChange={(e) => setTransferTargetFacultyId(e.target.value)}
                        className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs font-semibold text-[#14213D]"
                      >
                        {faculties
                          .filter((f) => f.id !== activeFacultyId)
                          .map((f) => (
                            <option key={f.id} value={f.id}>
                              {lang === 'ar' ? f.name_ar : f.name_en} ({formatFacultyDurationTag(f, lang)})
                            </option>
                          ))}
                      </select>
                      <input
                        required
                        value={transferReason}
                        onChange={(e) => setTransferReason(e.target.value)}
                        placeholder={t('stuTransferReasonPh')}
                        className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs"
                      />
                      <button type="submit" disabled={busy} className="buc-btn-primary px-4 py-2 text-xs">
                        {t('stuSubmitBtn')}
                      </button>
                    </form>
                  )}

                  {/* Major, Dynamic Year Standing & Multi-Term Filters */}
                  <div className="grid gap-3 md:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#5E6878]">
                        {t('stuSelectMajor')}
                      </label>
                      <div className="flex gap-1.5">
                        <select
                          data-testid="stu-major-select"
                          value={resolvedMajorId}
                          onChange={(e) => {
                            setSelectedMajorId(e.target.value);
                            setSelectedSessionId('');
                          }}
                          className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs font-semibold text-[#14213D]"
                        >
                          {facultyMajors.map((m) => (
                            <option key={m.id} value={m.id}>
                              {lang === 'ar' ? m.name_ar : m.name_en}
                            </option>
                          ))}
                        </select>
                        {resolvedMajorId && resolvedMajorId !== student.major_id && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleConfirmMajor}
                            className="buc-btn-secondary shrink-0 px-2.5 py-2 text-[11px] font-bold"
                          >
                            {t('stuSaveMajorBtn')}
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#5E6878]">
                        {t('stuSelectYear')}
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {facultyYearOptions.map((opt) => (
                          <button
                            key={opt.year}
                            type="button"
                            data-testid={`stu-year-btn-${opt.year}`}
                            onClick={() => {
                              setSelectedYearFilter(opt.year);
                              setSelectedSessionId('');
                            }}
                            className={`rounded-xl px-2.5 py-2 text-[11px] font-semibold ${
                              boundedYearFilter === opt.year
                                ? 'bg-[#14213D] text-white'
                                : 'border border-[#D8D1C3] bg-[#FFFDF8] text-[#3E4A5C]'
                            }`}
                          >
                            {lang === 'ar' ? opt.labelAr : opt.labelEn}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#5E6878]">
                        {t('stuSelectTerm')}
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {BUC_ACADEMIC_TERMS.map((term) => (
                          <button
                            key={term.id}
                            type="button"
                            data-testid={`stu-term-btn-${term.id}`}
                            onClick={() => {
                              setSelectedTermFilter(term.id);
                              setSelectedSessionId('');
                            }}
                            className={`rounded-xl px-2.5 py-2 text-[11px] font-semibold ${
                              selectedTermFilter === term.id
                                ? 'bg-[#B5570B] text-white'
                                : 'border border-[#D8D1C3] bg-[#FFFDF8] text-[#3E4A5C]'
                            }`}
                          >
                            {lang === 'ar' ? term.labelAr : term.labelEn}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {catalogResult.mode === 'faculty_shared_level' && (
                <p className="mt-3 rounded-lg border border-[#E4DFD3] bg-[#F7F5EF] px-3 py-1.5 text-[11px] font-medium text-[#5E6878]">
                  {t('stuSharedFacultyLevelNote')}
                </p>
              )}

              {catalogCourses.length === 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FDE68A] bg-[#FEF3C7] p-3.5 text-xs text-[#92400E]">
                  <span>{t('stuNoCoursesInFilter')}</span>
                  {selectedTermFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setSelectedTermFilter('ALL')}
                      className="buc-btn-secondary px-3 py-1.5 text-xs"
                    >
                      {lang === 'ar' ? 'عرض كل الترمات' : 'Show All Terms'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  <select
                    data-testid="stu-course-select"
                    value={activeCourseId}
                    onChange={(e) => {
                      setSelectedCourseId(e.target.value);
                      setSelectedSessionId('');
                    }}
                    className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
                  >
                    {catalogCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.course_code} — {lang === 'ar' ? c.course_name_ar || c.course_name : c.course_name} ·{' '}
                        {getTermLabel(c.academic_term, lang)}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedSessionId}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
                  >
                    <option value="">{t('stuAutoSlotOption')}</option>
                    {courseSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.section_label} · {s.classrooms?.room_number} ({s.enrolled_seat_count}/{s.max_capacity}{' '}
                        {t('stuSeatsWord')})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={busy || !activeCourseId}
                    onClick={handleSmartEnroll}
                    className="buc-btn-primary px-4 py-2.5 text-sm"
                  >
                    {t('stuEnrollBtn')}
                  </button>
                </div>
              )}

              {courseSessions.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#14213D]">{t('stuChooseSectionTitle')}</p>
                    {courseSessions.some((s) => s.enrolled_seat_count >= s.max_capacity) && (
                      <span className="rounded-lg bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-semibold text-[#92400E]">
                        {t('stuAltSectionHint')}
                      </span>
                    )}
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {courseSessions.map((s) => {
                      const isFull = s.enrolled_seat_count >= s.max_capacity;
                      const seatsLeft = Math.max(0, s.max_capacity - s.enrolled_seat_count);
                      const isPicked = selectedSessionId === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedSessionId(s.id)}
                          className={`rounded-xl border p-3.5 text-start text-xs transition ${
                            isPicked
                              ? 'border-[#B5570B] bg-[#FFF3E6]'
                              : isFull
                              ? 'border-[#FECACA] bg-[#FEF2F2]'
                              : 'border-[#D8D1C3] bg-[#FFFDF8] hover:border-[#B5570B]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#14213D]" dir="ltr">
                              {s.section_label} · {s.classrooms?.room_number}
                            </span>
                            <StatusBadge tone={isFull ? 'danger' : 'success'}>
                              {isFull ? t('stuSectionFullBadge') : `${seatsLeft} ${t('stuRemainingSeats')}`}
                            </StatusBadge>
                          </div>
                          <p className="mt-1 font-semibold text-[#3E4A5C]">
                            {lang === 'ar' ? s.lecturer_display_name_ar : s.lecturer_display_name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#5E6878]">
                            {lang === 'ar' ? s.schedule_days_ar : s.schedule_days_en}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {enrollments.map((enr) => (
                  <div key={enr.id} className="rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-mono text-xs font-bold text-[#B5570B]" dir="ltr">
                        {enr.courses?.course_code}
                      </span>
                      <div className="flex items-center gap-1">
                        {enr.seat_number && (
                          <StatusBadge tone="amber">
                            {t('stuSeatNumberBadge')}
                            {enr.seat_number}
                          </StatusBadge>
                        )}
                        <StatusBadge tone="success">
                          {enr.class_sessions?.section_label || t('stuAssignedFallback')}
                        </StatusBadge>
                      </div>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[#14213D]">
                      {lang === 'ar' ? enr.courses?.course_name_ar || enr.courses?.course_name : enr.courses?.course_name}
                    </p>
                    <p className="mt-1 text-xs text-[#5E6878]">
                      {t('stuRoomPrefix')} {enr.class_sessions?.classrooms?.room_number || t('stuTbd')}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Attendance History */}
            <section className="buc-card p-6">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
                <CalendarClock className="h-5 w-5 text-[#B5570B]" />
                {t('stuHistoryTitle')}
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead>
                    <tr className="border-b border-[#E4DFD3] text-[#5E6878]">
                      <th className="py-2 pe-4 font-semibold">{t('stuColCourse')}</th>
                      <th className="py-2 pe-4 font-semibold">{t('stuColStatus')}</th>
                      <th className="py-2 pe-4 font-semibold">{t('stuColEntryExit')}</th>
                      <th className="py-2 pe-4 font-semibold">{t('stuColDuration')}</th>
                      <th className="py-2 pe-4 font-semibold">{t('stuColLateDed')}</th>
                      <th className="py-2 font-semibold">{t('stuColNotes')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE7DA]">
                    {attendanceRecords.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[#5E6878]">
                          {t('stuNoLogsYet')}
                        </td>
                      </tr>
                    ) : (
                      attendanceRecords.map((rec) => (
                        <tr key={rec.id}>
                          <td className="py-2.5 pe-4 font-medium text-[#14213D]">
                            {rec.class_sessions?.courses?.course_code} · {rec.class_sessions?.section_label}
                          </td>
                          <td className="py-2.5 pe-4">
                            <StatusBadge
                              tone={
                                rec.status === 'present' || rec.status === 'excused'
                                  ? 'success'
                                  : rec.status === 'late'
                                  ? 'warning'
                                  : 'danger'
                              }
                            >
                              {getAttendanceStatusLabel(rec.status, lang)}
                            </StatusBadge>
                          </td>
                          <td className="whitespace-nowrap py-2.5 pe-4 font-mono text-[11px] text-[#3E4A5C]" dir="ltr">
                            {rec.first_entry_at
                              ? new Date(rec.first_entry_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                              : '—'}
                            {' → '}
                            {rec.last_exit_at
                              ? new Date(rec.last_exit_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                              : '—'}
                          </td>
                          <td className="tabular-nums whitespace-nowrap py-2.5 pe-4 font-mono">
                            {rec.total_duration_minutes} {t('stuMinSuffix')}
                          </td>
                          <td className="tabular-nums whitespace-nowrap py-2.5 pe-4 font-mono text-[#991B1B]">
                            {rec.minutes_late > 0 ? <span dir="ltr">+{rec.minutes_late}m </span> : null}
                            <span dir="ltr">{rec.points_deducted > 0 ? `-${rec.points_deducted}` : '0'}</span>{' '}
                            {t('stuPtsWord')}
                          </td>
                          <td className="py-2.5 text-[#5E6878]">
                            {rec.is_manually_corrected ? rec.correction_reason : t('stuAutoVision')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Dispute Submission */}
            <section className="buc-card p-6">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
                <FileWarning className="h-5 w-5 text-[#B5570B]" />
                {t('stuDisputeTitle')}
              </h2>
              <p className="mt-1 text-xs text-[#5E6878]">{t('stuDisputeDesc')}</p>

              <form onSubmit={handleSubmitDispute} className="mt-4 grid gap-3 md:grid-cols-3">
                <select
                  value={disputeSessionId}
                  onChange={(e) => setDisputeSessionId(e.target.value)}
                  className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
                >
                  <option value="">{t('stuDisputeGeneral')}</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.courses?.course_code} · {s.section_label}
                    </option>
                  ))}
                </select>
                <select
                  value={disputeSystemReason}
                  onChange={(e) => setDisputeSystemReason(e.target.value)}
                  className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
                >
                  <option value="section_full_60">{t('stuReasonRoomFull')}</option>
                  <option value="wrong_section">{t('stuReasonWrongSec')}</option>
                  <option value="false_late_or_recognition">{t('stuReasonRecogMismatch')}</option>
                </select>
                <div className="flex gap-2">
                  <input
                    required
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    placeholder={t('stuDisputePh')}
                    className="flex-1 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
                  />
                  <button type="submit" disabled={busy} className="buc-btn-primary px-4 py-2 text-sm">
                    {t('stuSubmitBtn')}
                  </button>
                </div>
              </form>

              {disputes.length > 0 && (
                <div className="mt-4 space-y-2">
                  {disputes.map((d) => (
                    <div
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] px-4 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#14213D]">
                          {getSystemReasonLabel(d.system_denial_reason, lang)}
                        </span>
                        <span className="mx-2 text-[#5E6878]">—</span>
                        <span className="text-[#3E4A5C]">{d.student_message}</span>
                        {d.reviewer_notes && (
                          <p className="mt-0.5 text-[11px] text-[#065F46]">
                            {t('stuStaffNotePrefix')} {d.reviewer_notes}
                          </p>
                        )}
                      </div>
                      <StatusBadge
                        tone={
                          d.status === 'confirmed_student_right'
                            ? 'success'
                            : d.status === 'confirmed_system_correct'
                            ? 'neutral'
                            : 'warning'
                        }
                      >
                        {getDisputeStatusLabel(d.status, lang)}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
      <PortalFooter />
    </div>
  );
}
