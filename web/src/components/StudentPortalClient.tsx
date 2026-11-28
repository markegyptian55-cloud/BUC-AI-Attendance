'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, BookOpen, CalendarClock, Camera, CheckCircle2, FileWarning, ShieldAlert } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PortalNav } from '@/components/PortalNav';
import { StatusBadge, toneForEnrollment, toneForWarning } from '@/components/StatusBadge';
import type { Database } from '@/types/supabase';

type StudentRow = Database['public']['Tables']['students']['Row'];
type CourseRow = Database['public']['Tables']['courses']['Row'];
type SessionRow = Database['public']['Tables']['class_sessions']['Row'] & {
  courses?: Pick<CourseRow, 'course_code' | 'course_name'> | null;
  classrooms?: { room_number: string; building: string } | null;
};
type EnrollmentRow = Database['public']['Tables']['course_enrollments']['Row'] & {
  courses?: Pick<CourseRow, 'course_code' | 'course_name'> | null;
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
    courses?: { course_code: string; course_name: string } | null;
  } | null;
};
type DisputeRow = Database['public']['Tables']['access_disputes']['Row'];

export function StudentPortalClient({
  userEmail,
  userName,
  role,
  initialStudent,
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
  courses: CourseRow[];
  sessions: SessionRow[];
  initialEnrollments: EnrollmentRow[];
  attendanceRecords: AttendanceRow[];
  initialDisputes: DisputeRow[];
}) {
  const supabase = createClient();
  const [student, setStudent] = useState<StudentRow | null>(initialStudent);
  const [sessions, setSessions] = useState<SessionRow[]>(initialSessions);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>(initialEnrollments);
  const [disputes, setDisputes] = useState<DisputeRow[]>(initialDisputes);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id ?? '');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [enrollMsg, setEnrollMsg] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const [disputeSessionId, setDisputeSessionId] = useState<string>('');
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeSystemReason, setDisputeSystemReason] = useState('section_full_or_schedule_conflict');
  const [busy, setBusy] = useState(false);

  // Quick student profile creation if missing
  const [uniNumber, setUniNumber] = useState('');
  const [fullName, setFullName] = useState(userName);
  const [department, setDepartment] = useState('Business Informatics');
  const [year, setYear] = useState(3);

  const courseSessions = sessions.filter((s) => s.course_id === selectedCourseId);

  async function handleLinkStudentProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from('students')
        .insert({
          profile_id: user.id,
          university_student_number: uniNumber.trim(),
          full_name: fullName.trim() || userName,
          email: userEmail,
          department,
          academic_year: year,
          enrollment_status: 'unregistered',
        })
        .select('*')
        .single();
      if (error) throw error;
      setStudent(data);
    } catch (err) {
      setEnrollMsg({ tone: 'danger', text: err instanceof Error ? err.message : 'Failed to create record.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSmartEnroll() {
    if (!student || !selectedCourseId) return;
    setBusy(true);
    setEnrollMsg(null);
    try {
      const { data, error } = await supabase.rpc('student_enroll_course_smart', {
        p_student_id: student.id,
        p_course_id: selectedCourseId,
        p_preferred_session_id: selectedSessionId || undefined,
      });
      if (error) throw error;
      const res = data as Record<string, unknown>;
      const rerouted = Boolean(res.rerouted_to_alternate);
      const sec = String(res.section_label ?? 'Section');
      const room = String(res.room_number ?? '');

      setEnrollMsg({
        tone: rerouted ? 'warning' : 'success',
        text: rerouted
          ? `Preferred section hit 60/60 capacity — Smart Allocator assigned you to ${sec} (Room ${room}).`
          : `Enrolled cleanly in ${sec} (Room ${room}).`,
      });

      const [{ data: refreshed }, { data: refreshedSessions }] = await Promise.all([
        supabase
          .from('course_enrollments')
          .select('*, courses(course_code, course_name), class_sessions(section_label, scheduled_start, classrooms(room_number))')
          .eq('student_id', student.id)
          .eq('status', 'active'),
        supabase
          .from('class_sessions')
          .select('*, courses(course_code, course_name), classrooms(room_number, building)')
          .in('status', ['scheduled', 'active'])
          .order('scheduled_start'),
      ]);
      if (refreshed) setEnrollments(refreshed as unknown as EnrollmentRow[]);
      if (refreshedSessions) setSessions(refreshedSessions as unknown as SessionRow[]);
    } catch (err) {
      setEnrollMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Course enrollment failed.',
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
        text: err instanceof Error ? err.message : 'Failed to submit dispute.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F5EF]">
      <PortalNav userEmail={userEmail} userName={userName} role={role} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-6">
        {!student ? (
          <section className="buc-card p-6">
            <h2 className="text-lg font-bold text-[#14213D]">Complete University Student Profile</h2>
            <p className="mt-1 text-sm text-[#5E6878]">
              Link your university ID number to unlock 5-angle biometric enrollment and course section allocation.
            </p>
            <form onSubmit={handleLinkStudentProfile} className="mt-4 grid gap-4 sm:grid-cols-2">
              <input
                required
                value={uniNumber}
                onChange={(e) => setUniNumber(e.target.value)}
                placeholder="University Student ID (e.g. 202300145)"
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm font-mono"
              />
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full Legal Name"
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
              />
              <input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Department"
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
              />
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
              >
                {[1, 2, 3, 4, 5].map((y) => (
                  <option key={y} value={y}>
                    Academic Year {y}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={busy} className="buc-btn-primary px-5 py-2.5 text-sm sm:col-span-2">
                Save Student Record
              </button>
            </form>
          </section>
        ) : (
          <>
            {/* Status & Administrative Suspension / Rejection Explanations */}
            {(student.enrollment_status === 'suspended' || student.enrollment_status === 'rejected') && (
              <div className="flex items-start gap-3 rounded-2xl border-2 border-[#B91C1C] bg-[#FEF2F2] p-4 text-[#991B1B]">
                <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0" />
                <div>
                  <h2 className="text-base font-bold">
                    Campus Access Denied ({student.enrollment_status.toUpperCase()})
                  </h2>
                  <p className="mt-1 text-sm font-medium">
                    Reason: {student.suspension_reason || student.denial_reason || 'Contact Student Affairs.'}
                  </p>
                </div>
              </div>
            )}

            {/* KPI Summary Row */}
            <section className="grid gap-4 md:grid-cols-3">
              <div className="buc-card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5E6878]">Student Identity</p>
                <p className="mt-1 text-lg font-bold text-[#14213D]">{student.full_name}</p>
                <p className="font-mono text-xs text-[#5E6878]">ID #{student.university_student_number} · {student.department}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusBadge tone={toneForEnrollment(student.enrollment_status)}>
                    {student.enrollment_status.toUpperCase()}
                  </StatusBadge>
                  <Link
                    href="/student/enroll"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#B5570B] hover:underline"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {student.enrollment_status === 'unregistered' ? 'Enroll Face Poses' : 'Manage Biometrics'}
                  </Link>
                </div>
              </div>

              <div className="buc-card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5E6878]">100-Point Attendance Ledger</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="tabular-nums text-3xl font-bold text-[#14213D]">
                    {student.attendance_points}
                  </span>
                  <span className="text-sm text-[#5E6878]">/ 100 pts</span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <StatusBadge tone={toneForWarning(student.warning_level)}>
                    WARNING TIER: {student.warning_level.toUpperCase()}
                  </StatusBadge>
                </div>
              </div>

              <div className="buc-card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5E6878]">Timing Rules (BUC Standard)</p>
                <ul className="mt-2 space-y-1 text-xs text-[#3E4A5C]">
                  <li>• Lecture doors open <strong>15 mins before start</strong></li>
                  <li>• Grace period: <strong>first 10 mins</strong> (0 deduction)</li>
                  <li>• After +10 mins: graded penalty (<strong>-2 to -8 pts</strong>)</li>
                  <li>• Full absence: <strong>-10 pts</strong> (Yellow &le;90, Red &le;70, Black &le;50)</li>
                </ul>
              </div>
            </section>

            {/* 60-Seat Auto-Allocator */}
            <section className="buc-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
                    <BookOpen className="h-5 w-5 text-[#B5570B]" />
                    Smart 60-Seat Course Registration &amp; Alternate Routing
                  </h2>
                  <p className="text-xs text-[#5E6878]">
                    Select your course and preferred time slot. If 60/60 seats are full, the allocator assigns the next open section cleanly.
                  </p>
                </div>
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

              <div className="mt-4 grid gap-3 md:grid-cols-3">
                <select
                  value={selectedCourseId}
                  onChange={(e) => {
                    setSelectedCourseId(e.target.value);
                    setSelectedSessionId('');
                  }}
                  className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.course_code} — {c.course_name}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm"
                >
                  <option value="">Auto-assign earliest open slot (&lt;60)</option>
                  {courseSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.section_label} · {s.classrooms?.room_number} ({s.enrolled_seat_count}/{s.max_capacity} seats)
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={busy || !selectedCourseId}
                  onClick={handleSmartEnroll}
                  className="buc-btn-primary px-4 py-2.5 text-sm"
                >
                  Enroll in Course
                </button>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {enrollments.map((enr) => (
                  <div key={enr.id} className="rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-[#B5570B]">
                        {enr.courses?.course_code}
                      </span>
                      <StatusBadge tone="success">{enr.class_sessions?.section_label || 'Assigned'}</StatusBadge>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[#14213D]">{enr.courses?.course_name}</p>
                    <p className="mt-1 text-xs text-[#5E6878]">
                      Room: {enr.class_sessions?.classrooms?.room_number || 'TBD'}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Attendance History & Duration Ledger */}
            <section className="buc-card p-6">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
                <CalendarClock className="h-5 w-5 text-[#B5570B]" />
                Attendance &amp; Lecture Duration History
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E4DFD3] text-[#5E6878]">
                      <th className="py-2 pr-3 font-semibold">Course / Section</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 pr-3 font-semibold">Entry / Exit</th>
                      <th className="py-2 pr-3 font-semibold">Duration</th>
                      <th className="py-2 pr-3 font-semibold">Late / Deduction</th>
                      <th className="py-2 font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE7DA]">
                    {attendanceRecords.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[#5E6878]">
                          No attendance logs recorded yet.
                        </td>
                      </tr>
                    ) : (
                      attendanceRecords.map((rec) => (
                        <tr key={rec.id}>
                          <td className="py-2.5 pr-3 font-medium text-[#14213D]">
                            {rec.class_sessions?.courses?.course_code} · {rec.class_sessions?.section_label}
                          </td>
                          <td className="py-2.5 pr-3">
                            <StatusBadge
                              tone={
                                rec.status === 'present' || rec.status === 'excused'
                                  ? 'success'
                                  : rec.status === 'late'
                                  ? 'warning'
                                  : 'danger'
                              }
                            >
                              {rec.status}
                            </StatusBadge>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-[#3E4A5C]">
                            {rec.first_entry_at ? new Date(rec.first_entry_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                            {' → '}
                            {rec.last_exit_at ? new Date(rec.last_exit_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                          </td>
                          <td className="tabular-nums py-2.5 pr-3 font-mono">
                            {rec.total_duration_minutes} min
                          </td>
                          <td className="tabular-nums py-2.5 pr-3 font-mono text-[#991B1B]">
                            {rec.minutes_late > 0 ? `+${rec.minutes_late}m ` : ''}-{rec.points_deducted} pts
                          </td>
                          <td className="py-2.5 text-[#5E6878]">
                            {rec.is_manually_corrected ? rec.correction_reason : 'Auto Vision'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Human-in-the-Loop Access Dispute Submission */}
            <section className="buc-card p-6">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
                <FileWarning className="h-5 w-5 text-[#B5570B]" />
                Report Gate / Schedule Access Dispute (Human Review)
              </h2>
              <p className="mt-1 text-xs text-[#5E6878]">
                Denied entry due to a 60/60 full section or roster glitch? Submit evidence for staff/admin review.
              </p>

              <form onSubmit={handleSubmitDispute} className="mt-4 grid gap-3 md:grid-cols-3">
                <select
                  value={disputeSessionId}
                  onChange={(e) => setDisputeSessionId(e.target.value)}
                  className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
                >
                  <option value="">General / Main Gate Issue</option>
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
                  <option value="section_full_60">Room Full (60/60)</option>
                  <option value="wrong_section">Wrong Section Assignment</option>
                  <option value="false_late_or_recognition">Recognition / Lateness Mismatch</option>
                </select>
                <div className="flex gap-2">
                  <input
                    required
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    placeholder="Explain what happened..."
                    className="flex-1 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
                  />
                  <button type="submit" disabled={busy} className="buc-btn-primary px-4 py-2 text-sm">
                    Submit
                  </button>
                </div>
              </form>

              {disputes.length > 0 && (
                <div className="mt-4 space-y-2">
                  {disputes.map((d) => (
                    <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] px-4 py-2.5 text-xs">
                      <div>
                        <span className="font-semibold text-[#14213D]">{d.system_denial_reason}</span>
                        <span className="mx-2 text-[#5E6878]">—</span>
                        <span className="text-[#3E4A5C]">{d.student_message}</span>
                        {d.reviewer_notes && (
                          <p className="mt-0.5 text-[11px] text-[#065F46]">Staff note: {d.reviewer_notes}</p>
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
                        {d.status}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
