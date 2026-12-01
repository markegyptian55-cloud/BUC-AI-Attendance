'use client';

import React, { useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Scale,
  Shield,
  Trash2,
  UserCog,
  Users,
  XCircle,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PortalFooter, PortalNav } from '@/components/PortalNav';
import { StatusBadge, toneForEnrollment, toneForWarning } from '@/components/StatusBadge';
import { useLang } from '@/components/LanguageProvider';
import { formatFacultyDurationTag, type FacultyCatalogEntry } from '@/lib/academic/catalog';
import {
  getDisputeStatusLabel,
  getEnrollmentStatusLabel,
  getRoleLabel,
  getSystemReasonLabel,
  getWarningLabel,
} from '@/lib/i18n';
import type { Database } from '@/types/supabase';

type EnrollmentItem = Database['public']['Tables']['face_enrollments']['Row'] & {
  students?: Database['public']['Tables']['students']['Row'] | null;
  face_samples?: Database['public']['Tables']['face_samples']['Row'][];
};
type StudentRow = Database['public']['Tables']['students']['Row'];
type DisputeItem = Database['public']['Tables']['access_disputes']['Row'] & {
  students?: { full_name: string; university_student_number: string } | null;
};
type SessionItem = Database['public']['Tables']['class_sessions']['Row'] & {
  courses?: { course_code: string; course_name: string } | null;
  classrooms?: { room_number: string } | null;
};
type NotificationRow = Database['public']['Tables']['admin_notifications']['Row'];
type AuditRow = Database['public']['Tables']['audit_logs']['Row'];
type ProfileRow = Database['public']['Tables']['profiles']['Row'];
type CourseRow = Database['public']['Tables']['courses']['Row'];
type ClassroomRow = Database['public']['Tables']['classrooms']['Row'];

export function AdminPortalClient({
  userEmail,
  userName,
  role,
  initialEnrollments,
  initialStudents,
  initialDisputes,
  initialSessions,
  initialNotifications,
  initialAuditLogs,
  initialProfiles,
  courses,
  classrooms,
  faculties = [],
}: {
  userEmail: string;
  userName: string;
  role: Database['public']['Enums']['user_role'];
  initialEnrollments: EnrollmentItem[];
  initialStudents: StudentRow[];
  initialDisputes: DisputeItem[];
  initialSessions: SessionItem[];
  initialNotifications: NotificationRow[];
  initialAuditLogs: AuditRow[];
  initialProfiles: ProfileRow[];
  courses: CourseRow[];
  classrooms: ClassroomRow[];
  faculties?: FacultyCatalogEntry[];
}) {
  const supabase = createClient();
  const { lang, t } = useLang();

  const [tab, setTab] = useState<'approvals' | 'students' | 'disputes' | 'schedules' | 'roles' | 'audit'>('approvals');
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>(initialEnrollments);
  const [students, setStudents] = useState<StudentRow[]>(initialStudents);
  const [disputes, setDisputes] = useState<DisputeItem[]>(initialDisputes);
  const [sessions, setSessions] = useState<SessionItem[]>(initialSessions);
  const [notifications, setNotifications] = useState<NotificationRow[]>(initialNotifications);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>(initialAuditLogs);
  const [profiles, setProfiles] = useState<ProfileRow[]>(initialProfiles);
  const [signedImages, setSignedImages] = useState<Record<string, string[]>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [validityYearsMap, setValidityYearsMap] = useState<Record<string, number>>({});
  const [transferFacultyMap, setTransferFacultyMap] = useState<Record<string, string>>({});
  const [suspReasons, setSuspReasons] = useState<Record<string, string>>({});
  const [reassignMap, setReassignMap] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [renderNowMs] = useState(() => Date.now());

  const lectureRooms = classrooms.filter((c) => c.room_number !== 'GATE-MAIN');
  const [newCourseId, setNewCourseId] = useState(courses[0]?.id ?? '');
  const [newRoomId, setNewRoomId] = useState(lectureRooms[0]?.id ?? classrooms[0]?.id ?? '');
  const [newSectionLabel, setNewSectionLabel] = useState('Section C');
  const [newMaxCap, setNewMaxCap] = useState(60);

  async function refreshAll() {
    const [enr, stu, disp, sess, notif, logsRes, profs] = await Promise.all([
      supabase
        .from('face_enrollments')
        .select('*, students(*), face_samples(*)')
        .in('status', ['pending', 'provisional'])
        .order('created_at', { ascending: false }),
      supabase.from('students').select('*').order('created_at', { ascending: false }),
      supabase
        .from('access_disputes')
        .select('*, students(full_name, university_student_number)')
        .order('created_at', { ascending: false }),
      supabase
        .from('class_sessions')
        .select('*, courses(course_code, course_name), classrooms(room_number)')
        .order('scheduled_start', { ascending: false }),
      supabase.from('admin_notifications').select('*').order('created_at', { ascending: false }).limit(25),
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(40),
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
    ]);
    if (enr.data) setEnrollments(enr.data as unknown as EnrollmentItem[]);
    if (stu.data) setStudents(stu.data);
    if (disp.data) setDisputes(disp.data as unknown as DisputeItem[]);
    if (sess.data) setSessions(sess.data as unknown as SessionItem[]);
    if (notif.data) setNotifications(notif.data);
    if (logsRes.data) setAuditLogs(logsRes.data);
    if (profs.data) setProfiles(profs.data);
  }

  useEffect(() => {
    const channel = supabase
      .channel('admin-live-ops')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_notifications' }, () => refreshAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'access_disputes' }, () => refreshAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'face_enrollments' }, () => refreshAll())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLoadSignedSamples(enr: EnrollmentItem) {
    const paths = (enr.face_samples ?? [])
      .map((s) => s.private_storage_path)
      .filter((p): p is string => Boolean(p));
    if (paths.length === 0) {
      setBanner(
        lang === 'ar'
          ? 'لا توجد عينات صور خاصة محفوظة لهذا الطلب.'
          : 'No private photo samples stored for this enrollment.'
      );
      return;
    }
    const { data, error } = await supabase.storage.from('enrollment-images').createSignedUrls(paths, 60);
    if (error) {
      setBanner(error.message);
      return;
    }
    if (data) {
      setSignedImages((prev) => ({
        ...prev,
        [enr.id]: data.map((d) => d.signedUrl).filter((u): u is string => Boolean(u)),
      }));
    }
  }

  async function handleReviewEnrollment(enrId: string, decision: 'approved' | 'rejected') {
    const reason = rejectReasons[enrId]?.trim() || '';
    if (decision === 'rejected' && !reason) {
      setBanner(
        lang === 'ar'
          ? 'يرجى كتابة سبب رفض واضح حتى تعرضه البوابة للطالب غدًا.'
          : 'Please provide a clear rejection reason so the campus gate displays why entry is blocked.'
      );
      return;
    }
    setBusy(true);
    try {
      const years = validityYearsMap[enrId] ?? 4;
      const { error } = await supabase.rpc('admin_review_enrollment', {
        p_enrollment_id: enrId,
        p_decision: decision,
        p_reason: reason || undefined,
        p_validity_years: decision === 'approved' ? years : undefined,
      });
      if (error) throw error;
      setBanner(
        lang === 'ar'
          ? `تم تحديث حالة الطلب إلى: ${getEnrollmentStatusLabel(decision, lang)}`
          : `Enrollment marked ${decision.toUpperCase()}.`
      );
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateValidity(stu: StudentRow) {
    const years = validityYearsMap[stu.id] ?? stu.membership_years ?? 4;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_student_validity', {
        p_student_id: stu.id,
        p_validity_years: years,
      });
      if (error) throw error;
      setBanner(
        lang === 'ar'
          ? `تم تجديد صلاحية كارنيه الطالب ${stu.full_name} لمدة ${years} سنوات.`
          : `Updated ${stu.full_name} campus pass validity to ${years} year(s).`
      );
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleTransferStudentFaculty(stu: StudentRow, targetFacId?: string, disputeId?: string) {
    const pickedId = targetFacId || transferFacultyMap[stu.id] || stu.faculty_id || faculties[0]?.id;
    if (!pickedId) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('staff_transfer_student_faculty', {
        p_student_id: stu.id,
        p_target_faculty_id: pickedId,
        p_dispute_id: disputeId,
        p_notes: `Admin Faculty Transfer (${userName})`,
      });
      if (error) throw error;
      setBanner(
        lang === 'ar'
          ? `تم تحديث كلية الطالب ${stu.full_name} في السجل الأكاديمي.`
          : `Transferred ${stu.full_name} to the target BUC Faculty cleanly.`
      );
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleSuspension(stu: StudentRow) {
    const isCurrentlySusp = stu.enrollment_status === 'suspended';
    const reason = suspReasons[stu.id]?.trim() || '';
    if (!isCurrentlySusp && !reason) {
      setBanner(
        lang === 'ar'
          ? `اكتب سبب إيقاف الطالب ${stu.full_name} قبل تفعيل المنع.`
          : `Enter a suspension reason for ${stu.full_name} before suspending.`
      );
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_student_suspension', {
        p_student_id: stu.id,
        p_suspended: !isCurrentlySusp,
        p_reason: !isCurrentlySusp ? reason : undefined,
      });
      if (error) throw error;
      setBanner(
        lang === 'ar'
          ? `${stu.full_name}: ${!isCurrentlySusp ? 'تم الإيقاف ومنع الدخول' : 'تم رفع الإيقاف'}`
          : `${stu.full_name} ${!isCurrentlySusp ? 'SUSPENDED' : 'RESTORED'}.`
      );
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleEraseBiometrics(stuId: string) {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('delete_student_biometrics', { p_student_id: stuId });
      if (error) throw error;
      const res = data as { cleared_storage_paths?: string[] };
      if (res.cleared_storage_paths?.length) {
        const { error: rmErr } = await supabase.storage
          .from('enrollment-images')
          .remove(res.cleared_storage_paths);
        if (rmErr) {
          throw new Error(rmErr.message);
        }
      }
      setBanner(t('enrollErasedBanner'));
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveDispute(
    disputeId: string,
    resolution: 'confirmed_student_right' | 'confirmed_system_correct'
  ) {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('review_access_dispute', {
        p_dispute_id: disputeId,
        p_resolution: resolution,
        p_reviewer_notes: `Admin Decision (${userName})`,
        p_reassign_session_id: reassignMap[disputeId] || undefined,
        p_excuse_session: resolution === 'confirmed_student_right',
      });
      if (error) throw error;
      setBanner(getDisputeStatusLabel(resolution, lang));
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const room = lectureRooms.find((r) => r.id === newRoomId);
      const boundedCap = Math.min(Math.max(1, newMaxCap), room?.capacity ?? 60);
      const start = new Date();
      start.setMinutes(0, 0, 0);
      const end = new Date(start.getTime() + 2 * 3600_000);
      const { error } = await supabase.from('class_sessions').insert({
        course_id: newCourseId,
        classroom_id: newRoomId,
        section_label: newSectionLabel.trim(),
        scheduled_start: start.toISOString(),
        scheduled_end: end.toISOString(),
        max_capacity: boundedCap,
        early_entry_minutes: 15,
        late_grace_minutes: 10,
        status: 'active',
      });
      if (error) throw error;
      setBanner(
        lang === 'ar'
          ? `تم فتح الموعد ${newSectionLabel} بسعة ${boundedCap} مقعدًا.`
          : `Created ${newSectionLabel} (${boundedCap} seats).`
      );
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleChangeRole(profileId: string, nextRole: Database['public']['Enums']['user_role']) {
    setBusy(true);
    try {
      const { error } = await supabase.from('profiles').update({ role: nextRole }).eq('id', profileId);
      if (error) throw error;
      setBanner(
        lang === 'ar'
          ? `تم تحديث دور الحساب إلى: ${getRoleLabel(nextRole, lang)}`
          : `Updated role to ${nextRole}.`
      );
      await refreshAll();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  const unreadNotifications = notifications.filter((n) => !n.is_read);
  const filteredStudents = students.filter(
    (s) =>
      !searchQuery.trim() ||
      s.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.university_student_number.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F5EF]">
      <PortalNav userEmail={userEmail} userName={userName} role={role} />
      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {unreadNotifications.length > 0 && (
          <section className="buc-card border-[#F29B4A] bg-[#FFF3E6] p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#994606]">
                <Bell className="h-4 w-4" />
                {t('admNotifTitle')} ({unreadNotifications.length})
              </h2>
              <button
                type="button"
                onClick={async () => {
                  await supabase.from('admin_notifications').update({ is_read: true }).eq('is_read', false);
                  await refreshAll();
                }}
                className="text-xs font-semibold text-[#994606] hover:underline"
              >
                {t('admMarkAllRead')}
              </button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {unreadNotifications.slice(0, 4).map((n) => (
                <div key={n.id} className="rounded-xl border border-[#F29B4A]/40 bg-[#FFFDF8] p-2.5 text-xs">
                  <p className="font-semibold text-[#14213D]">{n.title}</p>
                  <p className="mt-0.5 text-[11px] text-[#5E6878]">{n.body}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {banner && (
          <div className="flex items-center justify-between rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-4 py-3 text-xs font-semibold text-[#14213D]">
            <span>{banner}</span>
            <button type="button" onClick={() => setBanner(null)} className="text-[#5E6878]">
              ✕
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'approvals', label: `${t('admTabApprovals')} (${enrollments.length})`, icon: <ClipboardCheck className="h-4 w-4" /> },
            { id: 'students', label: `${t('admTabStudents')} (${students.length})`, icon: <Users className="h-4 w-4" /> },
            {
              id: 'disputes',
              label: `${t('admTabDisputes')} (${disputes.filter((d) => d.status === 'open').length})`,
              icon: <Scale className="h-4 w-4" />,
            },
            { id: 'schedules', label: `${t('admTabSchedules')} (${sessions.length})`, icon: <Building2 className="h-4 w-4" /> },
            { id: 'roles', label: `${t('admTabRoles')} (${profiles.length})`, icon: <UserCog className="h-4 w-4" /> },
            { id: 'audit', label: `${t('admTabAudit')} (${auditLogs.length})`, icon: <Shield className="h-4 w-4" /> },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                tab === item.id ? 'bg-[#B5570B] text-white' : 'border border-[#E4DFD3] bg-[#FFFDF8] text-[#3E4A5C]'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'approvals' && (
          <section className="space-y-4">
            {enrollments.length === 0 ? (
              <div className="buc-card p-8 text-center text-sm text-[#5E6878]">{t('admNoPendingApprovals')}</div>
            ) : (
              enrollments.map((enr) => (
                <div key={enr.id} className="buc-card space-y-4 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[#14213D]">
                          {enr.students?.full_name || getRoleLabel('student', lang)}
                        </h3>
                        <span className="font-mono text-xs text-[#5E6878]" dir="ltr">
                          #{enr.students?.university_student_number}
                        </span>
                        <StatusBadge tone={toneForEnrollment(enr.status)}>
                          {getEnrollmentStatusLabel(enr.status, lang)}
                        </StatusBadge>
                        {enr.registered_by_role === 'operator' && (
                          <StatusBadge tone="amber">{t('admGateProvBadge')}</StatusBadge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#5E6878]">
                        {t('admPosesWord')} {enr.face_samples?.length ?? 0} · {t('admModelWord')}{' '}
                        <span dir="ltr">{enr.model_version}</span> · {t('admIdVerifiedWord')}{' '}
                        {enr.id_card_verified ? t('admYes') : t('admSelfSubmitted')}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleLoadSignedSamples(enr)}
                      className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {t('admInspectPhotos')}
                    </button>
                  </div>

                  {signedImages[enr.id] && (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {signedImages[enr.id].map((url, idx) => (
                        <img
                          key={idx}
                          src={url}
                          alt={`Sample ${idx + 1}`}
                          className="aspect-square rounded-xl border border-[#D8D1C3] object-cover"
                        />
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-medium text-[#14213D]">
                      <span>{t('admValidityYearsLabel')}</span>
                      <select
                        value={
                          validityYearsMap[enr.id] ??
                          (faculties.find((f) => f.id === enr.students?.faculty_id)?.duration_years ?? 4)
                        }
                        onChange={(e) =>
                          setValidityYearsMap((prev) => ({ ...prev, [enr.id]: Number(e.target.value) }))
                        }
                        className="bg-transparent font-bold text-[#B5570B] focus:outline-none"
                      >
                        {[1, 2, 3, 4, 5, 6, 7].map((yr) => (
                          <option key={yr} value={yr}>
                            {yr} {yr === 1 ? t('admValidityYearUnit') : t('admValidityYearsUnit')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReviewEnrollment(enr.id, 'approved')}
                      className="buc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {t('admApproveBtn')}
                    </button>
                    <input
                      value={rejectReasons[enr.id] || ''}
                      onChange={(e) => setRejectReasons((prev) => ({ ...prev, [enr.id]: e.target.value }))}
                      placeholder={t('admRejectPh')}
                      className="flex-1 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReviewEnrollment(enr.id, 'rejected')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#B91C1C] bg-[#FEF2F2] px-4 py-2 text-xs font-semibold text-[#991B1B]"
                    >
                      <XCircle className="h-4 w-4" />
                      {t('admRejectBtn')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {tab === 'students' && (
          <section className="buc-card space-y-4 p-6">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('admSearchStudentPh')}
              className="w-full max-w-md rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2 text-sm"
            />
            <div className="space-y-3">
              {filteredStudents.map((stu) => {
                const isSusp = stu.enrollment_status === 'suspended';
                const validUntilDate = stu.valid_until ? new Date(stu.valid_until) : null;
                const isExpired = Boolean(validUntilDate && validUntilDate.getTime() < renderNowMs);
                const selectedYears = validityYearsMap[stu.id] ?? stu.membership_years ?? 4;
                return (
                  <div key={stu.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-4 text-xs">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#14213D]">{stu.full_name}</span>
                        <span className="font-mono text-[#5E6878]" dir="ltr">
                          #{stu.university_student_number}
                        </span>
                        <StatusBadge tone={toneForEnrollment(stu.enrollment_status)}>
                          {getEnrollmentStatusLabel(stu.enrollment_status, lang)}
                        </StatusBadge>
                        <StatusBadge tone={toneForWarning(stu.warning_level)}>
                          {stu.attendance_points} {t('stuPtsWord')} ({getWarningLabel(stu.warning_level, lang)})
                        </StatusBadge>
                        {validUntilDate && (
                          <StatusBadge tone={isExpired ? 'danger' : 'amber'}>
                            {t('admValidUntilPrefix')}{' '}
                            <span dir="ltr">{stu.valid_until?.slice(0, 10)}</span>
                            {stu.membership_years ? ` (${stu.membership_years}Y)` : ''}
                            {isExpired ? ` · ${t('admExpiredBadge')}` : ''}
                          </StatusBadge>
                        )}
                      </div>
                      {(stu.faculty || stu.department) && (
                        <p className="mt-1 text-[11px] font-medium text-[#5E6878]">
                          {stu.faculty} · {stu.department} · {t('stuYearPrefix')} {stu.academic_year}
                        </p>
                      )}
                      {(stu.suspension_reason || stu.denial_reason) && (
                        <p className="mt-1 font-medium text-[#991B1B]">
                          {t('admBlockReasonPrefix')} {stu.suspension_reason || stu.denial_reason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {faculties.length > 0 && (
                        <>
                          <select
                            aria-label={t('admTransferFacultyPrefix')}
                            value={transferFacultyMap[stu.id] ?? stu.faculty_id ?? faculties[0]?.id ?? ''}
                            onChange={(e) =>
                              setTransferFacultyMap((p) => ({ ...p, [stu.id]: e.target.value }))
                            }
                            className="max-w-[200px] rounded-lg border border-[#D8D1C3] bg-[#FFFDF8] px-2 py-1.5 text-xs text-[#14213D]"
                          >
                            {faculties.map((f) => (
                              <option key={f.id} value={f.id}>
                                {lang === 'ar' ? f.name_ar : f.name_en} ({formatFacultyDurationTag(f, lang)})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleTransferStudentFaculty(stu)}
                            className="buc-btn-secondary px-2.5 py-1.5 text-xs"
                          >
                            {t('admUpdateAcademicBtn')}
                          </button>
                        </>
                      )}
                      <select
                        value={selectedYears}
                        onChange={(e) =>
                          setValidityYearsMap((p) => ({ ...p, [stu.id]: Number(e.target.value) }))
                        }
                        className="rounded-lg border border-[#D8D1C3] bg-[#FFFDF8] px-2 py-1.5 text-xs font-semibold text-[#14213D]"
                      >
                        {[1, 2, 3, 4, 5, 6, 7].map((yr) => (
                          <option key={yr} value={yr}>
                            {yr} {yr === 1 ? t('admValidityYearUnit') : t('admValidityYearsUnit')}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleUpdateValidity(stu)}
                        className="buc-btn-secondary px-2.5 py-1.5 text-xs"
                      >
                        {t('admRenewBtn')}
                      </button>
                      {!isSusp && (
                        <input
                          value={suspReasons[stu.id] || ''}
                          onChange={(e) => setSuspReasons((p) => ({ ...p, [stu.id]: e.target.value }))}
                          placeholder={t('admSuspReasonPh')}
                          className="rounded-lg border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-1.5 text-xs"
                        />
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleSuspension(stu)}
                        className={`rounded-lg px-3 py-1.5 font-semibold ${
                          isSusp
                            ? 'border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                            : 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                        }`}
                      >
                        {isSusp ? t('admLiftSuspBtn') : t('admSuspendBtn')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleEraseBiometrics(stu.id)}
                        className="buc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-[#991B1B]"
                        title={t('admWipeBtn')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t('admWipeBtn')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'disputes' && (
          <section className="space-y-3">
            {disputes.length === 0 ? (
              <div className="buc-card p-8 text-center text-sm text-[#5E6878]">{t('admNoDisputes')}</div>
            ) : (
              disputes.map((d) => (
                <div key={d.id} className="buc-card flex flex-wrap items-center justify-between gap-3 p-5 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#14213D]">
                        {d.students?.full_name} (<span dir="ltr">#{d.students?.university_student_number}</span>)
                      </span>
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
                    <p className="mt-1 font-medium text-[#991B1B]">
                      {t('admSysReasonPrefix')} {getSystemReasonLabel(d.system_denial_reason, lang)}
                    </p>
                    <p className="mt-0.5 text-[#3E4A5C]">
                      {t('admComplaintPrefix')} {d.student_message}
                    </p>
                  </div>

                  {d.status === 'open' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {d.attempted_action === 'faculty_transfer_request' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            const ev = (d.evidence ?? {}) as Record<string, unknown>;
                            const targetFacId =
                              typeof ev.target_faculty_id === 'string' ? ev.target_faculty_id : '';
                            const targetStu = students.find((s) => s.id === d.student_id);
                            if (targetStu && targetFacId) {
                              void handleTransferStudentFaculty(targetStu, targetFacId, d.id);
                            }
                          }}
                          className="buc-btn-primary px-3 py-1.5 text-xs"
                        >
                          {t('opApproveTransferBtn')}
                        </button>
                      ) : (
                        <>
                          <select
                            value={reassignMap[d.id] || ''}
                            onChange={(e) => setReassignMap((p) => ({ ...p, [d.id]: e.target.value }))}
                            className="rounded-lg border border-[#D8D1C3] bg-[#FFFDF8] px-2.5 py-1.5 text-xs"
                          >
                            <option value="">{t('admKeepSectionOpt')}</option>
                            {sessions
                              .filter((s) => {
                                const originCourseId = d.class_session_id
                                  ? sessions.find((x) => x.id === d.class_session_id)?.course_id
                                  : null;
                                return !originCourseId || s.course_id === originCourseId;
                              })
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {t('admMoveToPrefix')} {s.courses?.course_code} · {s.section_label} (
                                  {s.classrooms?.room_number})
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResolveDispute(d.id, 'confirmed_student_right')}
                            className="buc-btn-primary px-3 py-1.5 text-xs"
                          >
                            {t('confirmRight')}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleResolveDispute(d.id, 'confirmed_system_correct')}
                        className="buc-btn-secondary px-3 py-1.5 text-xs"
                      >
                        {t('confirmSystem')}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        )}

        {tab === 'schedules' && (
          <section className="buc-card space-y-5 p-6">
            <h2 className="text-base font-bold text-[#14213D]">{t('admCreateSlotTitle')}</h2>
            <form onSubmit={handleCreateSession} className="grid gap-3 sm:grid-cols-4">
              <select
                value={newCourseId}
                onChange={(e) => setNewCourseId(e.target.value)}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.course_code} — {c.course_name}
                  </option>
                ))}
              </select>
              <select
                value={newRoomId}
                onChange={(e) => setNewRoomId(e.target.value)}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs"
              >
                {(lectureRooms.length ? lectureRooms : classrooms).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.room_number} ({t('admCapPrefix')} {r.capacity})
                  </option>
                ))}
              </select>
              <input
                value={newSectionLabel}
                onChange={(e) => setNewSectionLabel(e.target.value)}
                placeholder={t('admSectionPh')}
                maxLength={60}
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={newMaxCap}
                  onChange={(e) => setNewMaxCap(Number(e.target.value))}
                  className="w-20 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-2 py-2 font-mono text-xs"
                />
                <button type="submit" disabled={busy} className="buc-btn-primary flex-1 px-3 py-2 text-xs">
                  {t('admOpenSlotBtn')}
                </button>
              </div>
            </form>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sessions.map((s) => (
                <div key={s.id} className="rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#B5570B]" dir="ltr">
                      {s.courses?.course_code} · {s.section_label}
                    </span>
                    <StatusBadge tone={s.enrolled_seat_count >= s.max_capacity ? 'danger' : 'success'}>
                      {s.enrolled_seat_count}/{s.max_capacity} {t('stuSeatsWord')}
                    </StatusBadge>
                  </div>
                  <p className="mt-1 font-semibold text-[#14213D]">
                    {t('stuRoomPrefix')} {s.classrooms?.room_number} ·{' '}
                    {lang === 'ar' ? s.lecturer_display_name_ar : s.lecturer_display_name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#5E6878]">
                    {lang === 'ar' ? s.schedule_days_ar : s.schedule_days_en} · {t('opGracePrefix')}{' '}
                    {s.late_grace_minutes}m
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'roles' && (
          <section className="buc-card space-y-3 p-6">
            <h2 className="text-base font-bold text-[#14213D]">{t('admRoleGovTitle')}</h2>
            {profiles.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] px-4 py-3 text-xs">
                <div>
                  <p className="font-bold text-[#14213D]">{p.full_name}</p>
                  <p className="text-[#5E6878]" dir="ltr">
                    {p.email}
                  </p>
                </div>
                <select
                  value={p.role}
                  disabled={busy}
                  onChange={(e) => handleChangeRole(p.id, e.target.value as Database['public']['Enums']['user_role'])}
                  className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-1.5 font-semibold"
                >
                  <option value="student">{getRoleLabel('student', lang)}</option>
                  <option value="operator">{getRoleLabel('operator', lang)}</option>
                  <option value="teacher">{getRoleLabel('teacher', lang)}</option>
                  <option value="admin">{getRoleLabel('admin', lang)}</option>
                </select>
              </div>
            ))}
          </section>
        )}

        {tab === 'audit' && (
          <section className="buc-card overflow-x-auto p-6">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-[#E4DFD3] text-[#5E6878]">
                  <th className="py-2 pe-3">{t('admColTime')}</th>
                  <th className="py-2 pe-3">{t('admColAction')}</th>
                  <th className="py-2 pe-3">{t('admColEntity')}</th>
                  <th className="py-2">{t('admColDetails')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE7DA]">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pe-3 font-mono text-[11px] text-[#5E6878]" dir="ltr">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2 pe-3 font-semibold text-[#14213D]">{log.action}</td>
                    <td className="py-2 pe-3 font-mono text-[11px]" dir="ltr">
                      {log.entity_type}
                    </td>
                    <td className="py-2 font-mono text-[11px] text-[#3E4A5C]" dir="ltr">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </main>
      <PortalFooter />
    </div>
  );
}
