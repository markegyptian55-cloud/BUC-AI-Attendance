'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Radio, Scale, Users } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PortalFooter, PortalNav } from '@/components/PortalNav';
import { StatusBadge, toneForWarning } from '@/components/StatusBadge';
import { downloadCsvFile } from '@/lib/csvExport';
import { useLang } from '@/components/LanguageProvider';
import {
  getAttendanceStatusLabel,
  getSystemReasonLabel,
  getWarningLabel,
} from '@/lib/i18n';
import type { Database } from '@/types/supabase';

type SessionRow = Database['public']['Tables']['class_sessions']['Row'] & {
  courses?: { course_code: string; course_name: string } | null;
  classrooms?: { room_number: string } | null;
};
type EventRow = Database['public']['Tables']['attendance_events']['Row'] & {
  students?: { full_name: string; university_student_number: string } | null;
};
type RecordRow = Database['public']['Tables']['attendance_records']['Row'] & {
  students?: { full_name: string; university_student_number: string; attendance_points: number; warning_level: string } | null;
};
type DisputeRow = Database['public']['Tables']['access_disputes']['Row'] & {
  students?: { full_name: string; university_student_number: string } | null;
};

export function TeacherPortalClient({
  userEmail,
  userName,
  role,
  sessions,
}: {
  userEmail: string;
  userName: string;
  role: Database['public']['Enums']['user_role'];
  sessions: SessionRow[];
}) {
  const supabase = createClient();
  const { lang, t } = useLang();
  const [selectedSessionId, setSelectedSessionId] = useState<string>(sessions[0]?.id ?? '');
  const [events, setEvents] = useState<EventRow[]>([]);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [disputes, setDisputes] = useState<DisputeRow[]>([]);
  const [overrideStudentId, setOverrideStudentId] = useState<string | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<Database['public']['Enums']['attendance_status_enum']>('excused');
  const [overrideReason, setOverrideReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refreshSessionData(sessionId: string) {
    if (!sessionId) return;
    const activeSess = sessions.find((s) => s.id === sessionId);
    const sameCourseSessionIds = activeSess
      ? sessions.filter((s) => s.course_id === activeSess.course_id).map((s) => s.id)
      : [sessionId];

    const [{ data: evs }, { data: recs }, { data: disps }] = await Promise.all([
      supabase
        .from('attendance_events')
        .select('*, students(full_name, university_student_number)')
        .eq('class_session_id', sessionId)
        .order('event_timestamp', { ascending: false })
        .limit(40),
      supabase
        .from('attendance_records')
        .select('*, students(full_name, university_student_number, attendance_points, warning_level)')
        .eq('class_session_id', sessionId)
        .order('updated_at', { ascending: false }),
      supabase
        .from('access_disputes')
        .select('*, students(full_name, university_student_number)')
        .eq('status', 'open')
        .in('class_session_id', sameCourseSessionIds)
        .order('created_at', { ascending: false }),
    ]);
    if (evs) setEvents(evs as unknown as EventRow[]);
    if (recs) setRecords(recs as unknown as RecordRow[]);
    if (disps) setDisputes(disps as unknown as DisputeRow[]);
  }

  useEffect(() => {
    let active = true;
    async function init() {
      if (active) await refreshSessionData(selectedSessionId);
    }
    void init();

    const channel = supabase
      .channel(`teacher-live-${selectedSessionId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendance_events',
          filter: `class_session_id=eq.${selectedSessionId}`,
        },
        () => {
          void refreshSessionData(selectedSessionId);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendance_records',
          filter: `class_session_id=eq.${selectedSessionId}`,
        },
        () => {
          void refreshSessionData(selectedSessionId);
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSessionId]);

  async function handleOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideStudentId || !overrideReason.trim()) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('teacher_override_attendance', {
        p_student_id: overrideStudentId,
        p_class_session_id: selectedSessionId,
        p_new_status: overrideStatus,
        p_correction_reason: overrideReason.trim(),
        p_points_deducted: overrideStatus === 'absent' ? 10 : 0,
      });
      if (error) throw error;
      setNotice(t('tchOverrideCommitted'));
      setOverrideStudentId(null);
      setOverrideReason('');
      await refreshSessionData(selectedSessionId);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleFinalizeAbsences() {
    if (!selectedSessionId) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('teacher_finalize_absences', {
        p_class_session_id: selectedSessionId,
      });
      if (error) throw error;
      const res = data as { absent_marked?: number };
      setNotice(`${t('tchFinalizedMsgPrefix')} ${res.absent_marked ?? 0}`);
      await refreshSessionData(selectedSessionId);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveUncertain(ev: EventRow, acceptPresent: boolean) {
    if (!ev.student_id) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('teacher_review_uncertain_event', {
        p_event_id: ev.id,
        p_decision: acceptPresent ? 'manual_approved' : 'manual_rejected',
      });
      if (error) throw error;
      setNotice(acceptPresent ? t('tchVerifiedCrossing') : t('tchDismissedCrossing'));
      await refreshSessionData(selectedSessionId);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('authErrGeneric'));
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
        p_reviewer_notes: `Reviewed by Lecturer (${userName})`,
        p_excuse_session: resolution === 'confirmed_student_right',
      });
      if (error) throw error;
      setNotice(resolution === 'confirmed_student_right' ? t('confirmRight') : t('confirmSystem'));
      await refreshSessionData(selectedSessionId);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  function handleExportCsv() {
    const active = sessions.find((s) => s.id === selectedSessionId);
    const name = `BUC-${active?.courses?.course_code || 'attendance'}-${active?.section_label || 'sec'}.csv`;
    downloadCsvFile(
      name,
      lang === 'ar'
        ? ['الرقم الجامعي', 'الاسم الكامل', 'الحالة', 'دقائق التأخير', 'المدة (دقيقة)', 'النقاط المخصومة', 'الرصيد الحالي', 'ملاحظات']
        : ['Student ID', 'Full Name', 'Status', 'Minutes Late', 'Duration (min)', 'Points Deducted', 'Current Points', 'Notes'],
      records.map((r) => [
        r.students?.university_student_number ?? '',
        r.students?.full_name ?? '',
        getAttendanceStatusLabel(r.status, lang),
        r.minutes_late,
        r.total_duration_minutes,
        r.points_deducted,
        r.students?.attendance_points ?? '',
        r.correction_reason ?? t('tchAutoEdgeAi'),
      ])
    );
  }

  const uncertainEvents = events.filter((e) => e.review_status === 'flagged' && e.student_id);

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F5EF]">
      <PortalNav userEmail={userEmail} userName={userName} role={role} />
      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <section className="buc-card flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-[#14213D]">
              <Radio className="h-5 w-5 text-[#065F46]" />
              {t('tchTitle')}
            </h1>
            <p className="text-xs text-[#5E6878]">{t('tchSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedSessionId}
              onChange={(e) => {
                setSelectedSessionId(e.target.value);
                setOverrideStudentId(null);
              }}
              className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs font-semibold"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.courses?.course_code} · {s.section_label} · {s.classrooms?.room_number} ({s.status})
                </option>
              ))}
            </select>
            <button type="button" onClick={handleExportCsv} className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs">
              <Download className="h-3.5 w-3.5" />
              {t('exportCsv')}
            </button>
            <button type="button" disabled={busy} onClick={handleFinalizeAbsences} className="buc-btn-primary px-3.5 py-2 text-xs">
              {t('tchFinalizeBtn')}
            </button>
          </div>
        </section>

        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs font-semibold text-[#065F46]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {uncertainEvents.length > 0 && (
          <section className="buc-card border-[#FDE68A] bg-[#FFFBEB] p-5">
            <h2 className="text-sm font-bold text-[#92400E]">
              {t('tchUncertainTitle')} ({uncertainEvents.length} {t('tchFlaggedWord')})
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {uncertainEvents.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between rounded-xl border border-[#FDE68A] bg-[#FFFDF8] p-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#14213D]">
                      {ev.students?.full_name} (<span dir="ltr">{ev.students?.university_student_number}</span>)
                    </p>
                    <p className="font-mono text-[11px] text-[#92400E]">
                      {t('tchSimilarityPrefix')} {Math.round((ev.similarity_score ?? 0) * 100)}% ·{' '}
                      <span dir="ltr">{new Date(ev.event_timestamp).toLocaleTimeString()}</span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResolveUncertain(ev, true)}
                      className="buc-btn-primary px-3 py-1.5 text-xs"
                    >
                      {t('tchApprovePresent')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResolveUncertain(ev, false)}
                      className="buc-btn-secondary px-3 py-1.5 text-xs text-[#991B1B]"
                    >
                      {t('tchDismiss')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="buc-card p-6">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
            <Users className="h-5 w-5 text-[#B5570B]" />
            {t('tchLedgerTitle')} ({records.length} {t('tchStudentsRecorded')})
          </h2>

          {overrideStudentId && (
            <form onSubmit={handleOverride} className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[#D8D1C3] bg-[#F7F5EF] p-3">
              <select
                value={overrideStatus}
                onChange={(e) => setOverrideStatus(e.target.value as Database['public']['Enums']['attendance_status_enum'])}
                className="rounded-lg border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-1.5 text-xs"
              >
                <option value="present">{t('tchOverridePresentOpt')}</option>
                <option value="excused">{t('tchOverrideExcusedOpt')}</option>
                <option value="late">{t('tchOverrideLateOpt')}</option>
                <option value="absent">{t('tchOverrideAbsentOpt')}</option>
              </select>
              <input
                required
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder={t('tchOverrideReasonPh')}
                className="flex-1 rounded-lg border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-1.5 text-xs"
              />
              <button type="submit" disabled={busy} className="buc-btn-primary px-3 py-1.5 text-xs">
                {t('tchSaveOverride')}
              </button>
              <button type="button" onClick={() => setOverrideStudentId(null)} className="buc-btn-secondary px-3 py-1.5 text-xs">
                {t('tchCancel')}
              </button>
            </form>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-[#E4DFD3] text-[#5E6878]">
                  <th className="py-2 pe-3 font-semibold">{t('tchColStudent')}</th>
                  <th className="py-2 pe-3 font-semibold">{t('stuColStatus')}</th>
                  <th className="py-2 pe-3 font-semibold">{t('tchColLate')}</th>
                  <th className="py-2 pe-3 font-semibold">{t('stuColDuration')}</th>
                  <th className="py-2 pe-3 font-semibold">{t('tchColLadder')}</th>
                  <th className="py-2 pe-3 font-semibold">{t('stuColNotes')}</th>
                  <th className="py-2 font-semibold">{t('tchColAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE7DA]">
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#5E6878]">
                      {t('tchWaitingStudents')}
                    </td>
                  </tr>
                ) : (
                  records.map((rec) => (
                    <tr key={rec.id}>
                      <td className="py-2.5 pe-3">
                        <p className="font-semibold text-[#14213D]">{rec.students?.full_name}</p>
                        <p className="font-mono text-[11px] text-[#5E6878]" dir="ltr">
                          #{rec.students?.university_student_number}
                        </p>
                      </td>
                      <td className="py-2.5 pe-3">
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
                      <td className="tabular-nums py-2.5 pe-3 font-mono" dir="ltr">
                        {rec.minutes_late}m
                      </td>
                      <td className="tabular-nums py-2.5 pe-3 font-mono" dir="ltr">
                        {rec.total_duration_minutes}m
                      </td>
                      <td className="py-2.5 pe-3">
                        <StatusBadge tone={toneForWarning(rec.students?.warning_level || 'none')}>
                          {rec.students?.attendance_points ?? 100} {t('stuPtsWord')} ({getWarningLabel(rec.students?.warning_level || 'none', lang)})
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 pe-3 text-[#5E6878]">
                        {rec.is_manually_corrected ? rec.correction_reason : t('tchAutoEdgeAi')}
                      </td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => setOverrideStudentId(rec.student_id)}
                          className="text-xs font-semibold text-[#B5570B] hover:underline"
                        >
                          {t('tchOverrideLink')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {disputes.length > 0 && (
          <section className="buc-card p-6">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#14213D]">
              <Scale className="h-5 w-5 text-[#B5570B]" />
              {t('tchDisputesTitle')} ({disputes.length})
            </h2>
            <div className="mt-4 space-y-3">
              {disputes.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#14213D]">
                      {d.students?.full_name} (<span dir="ltr">#{d.students?.university_student_number}</span>) —{' '}
                      {getSystemReasonLabel(d.system_denial_reason, lang)}
                    </p>
                    <p className="mt-1 text-[#3E4A5C]">{d.student_message}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResolveDispute(d.id, 'confirmed_student_right')}
                      className="buc-btn-primary px-3 py-1.5 text-xs"
                    >
                      {t('confirmRight')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResolveDispute(d.id, 'confirmed_system_correct')}
                      className="buc-btn-secondary px-3 py-1.5 text-xs"
                    >
                      {t('confirmSystem')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      <PortalFooter />
    </div>
  );
}
