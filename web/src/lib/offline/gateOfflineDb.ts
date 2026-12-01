import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';
import {
  appendEncryptedOutbox,
  listEncryptedOutbox,
  loadEncryptedSnapshot,
  removeOutboxEntry,
  saveEncryptedSnapshot,
} from '@/lib/offline/cryptoStore';

export interface OfflineStudent {
  id: string;
  university_student_number: string;
  full_name: string;
  faculty: string;
  department: string;
  academic_year: number;
  section_group: string;
  enrollment_status: string;
  provisional_until: string | null;
  valid_until?: string | null;
  membership_years?: number | null;
  suspension_reason: string | null;
  denial_reason: string | null;
  attendance_points: number;
  warning_level: string;
}

export interface OfflineEmbedding {
  student_id: string;
  pose_label: string;
  is_representative: boolean;
  vector: number[];
}

export interface OfflineCamera {
  id: string;
  classroom_id: string | null;
  device_name: string;
  location_type: 'gate' | 'classroom';
  virtual_line_config: { p1: [number, number]; p2: [number, number]; entry_vector?: [number, number] };
  room_number: string | null;
}

export interface OfflineSession {
  id: string;
  course_id: string;
  course_code: string;
  course_name: string;
  course_name_ar?: string | null;
  classroom_id: string;
  room_number: string;
  section_label: string;
  lecturer_display_name?: string | null;
  lecturer_display_name_ar?: string | null;
  schedule_days_en?: string | null;
  schedule_days_ar?: string | null;
  scheduled_start: string;
  scheduled_end: string;
  early_entry_minutes: number;
  late_grace_minutes: number;
  max_capacity: number;
  enrolled_seat_count: number;
  status: string;
}

export interface OfflineEnrollment {
  student_id: string;
  course_id: string;
  assigned_session_id: string | null;
  seat_number?: number | null;
}

export interface OfflineCourse {
  id: string;
  course_code: string;
  course_name: string;
  course_name_ar?: string | null;
}

export interface OperatorOfflinePack {
  generated_at: string;
  model_version: string;
  students: OfflineStudent[];
  embeddings: OfflineEmbedding[];
  cameras: OfflineCamera[];
  sessions: OfflineSession[];
  enrollments: OfflineEnrollment[];
  courses: OfflineCourse[];
}

export interface QueuedCrossingEvent {
  idempotency_key: string;
  camera_device_id: string;
  matched_student_id: string | null;
  offline_similarity: number;
  query_embedding?: number[];
  model_version: string;
  event_type: 'entry' | 'exit';
  track_id: number;
  quality_score: number;
  pose_hint: string;
  event_timestamp: string;
}

export interface OfflineCrossingEvaluation {
  access_granted: boolean;
  recognition_status: 'recognized' | 'uncertain' | 'unknown';
  similarity: number;
  denial_reason: string | null;
  student: OfflineStudent | null;
  session: OfflineSession | null;
  attendance_preview?: {
    status: 'present' | 'late';
    minutes_late: number;
    points_deducted: number;
  };
}

const SNAPSHOT_KEY = 'operator_pack_v1';

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-8 ? dot / denom : 0;
}

export async function syncOfflinePack(
  supabase: SupabaseClient<Database>,
  modelVersion = 'buffalo_sc_mbf_v1'
): Promise<{ pack: OperatorOfflinePack; encryptedBytes: number }> {
  const { data, error } = await supabase.rpc('get_operator_offline_pack', {
    p_model_version: modelVersion,
  });
  if (error) throw error;
  const pack = data as unknown as OperatorOfflinePack;
  const encryptedBytes = await saveEncryptedSnapshot(SNAPSHOT_KEY, pack);
  return { pack, encryptedBytes };
}

export async function loadOfflinePack(): Promise<OperatorOfflinePack | null> {
  return loadEncryptedSnapshot<OperatorOfflinePack>(SNAPSHOT_KEY);
}

export function evaluateOfflineCrossing(
  pack: OperatorOfflinePack,
  params: {
    cameraId: string;
    queryEmbedding: Float32Array | number[];
    poseHint: string;
    eventType: 'entry' | 'exit';
    now?: Date;
  }
): OfflineCrossingEvaluation {
  const now = params.now ?? new Date();
  const camera = pack.cameras.find((c) => c.id === params.cameraId);
  if (!camera) {
    return {
      access_granted: false,
      recognition_status: 'unknown',
      similarity: 0,
      denial_reason: 'CAMERA_UNAVAILABLE: Camera not found in cached pack.',
      student: null,
      session: null,
    };
  }

  let bestStudentId: string | null = null;
  let bestSim = -1;
  for (const emb of pack.embeddings) {
    const sim = cosineSimilarity(params.queryEmbedding, emb.vector);
    if (sim > bestSim) {
      bestSim = sim;
      bestStudentId = emb.student_id;
    }
  }

  const highThresh = ['left', 'right', 'up', 'down'].includes(params.poseHint) ? 0.55 : 0.60;
  const similarity = Math.max(0, Math.round(bestSim * 10000) / 10000);

  if (!bestStudentId || similarity < 0.50) {
    return {
      access_granted: false,
      recognition_status: 'unknown',
      similarity,
      denial_reason: 'UNRECOGNIZED_FACE: Identity not found in offline encrypted roster.',
      student: null,
      session: null,
    };
  }

  const student = pack.students.find((s) => s.id === bestStudentId) ?? null;
  if (!student) {
    return {
      access_granted: false,
      recognition_status: 'unknown',
      similarity,
      denial_reason: 'UNRECOGNIZED_FACE: Student metadata missing in local pack.',
      student: null,
      session: null,
    };
  }

  const recStatus = similarity >= highThresh ? 'recognized' : 'uncertain';

  if (student.enrollment_status === 'suspended') {
    return {
      access_granted: false,
      recognition_status: recStatus,
      similarity,
      denial_reason: `SUSPENDED: ${student.suspension_reason || 'Administrative suspension active.'}`,
      student,
      session: null,
    };
  }
  if (student.enrollment_status === 'rejected') {
    return {
      access_granted: false,
      recognition_status: recStatus,
      similarity,
      denial_reason: `REGISTRATION_REJECTED: ${student.denial_reason || 'Provisional registration rejected by Admin.'}`,
      student,
      session: null,
    };
  }
  if (
    student.enrollment_status === 'provisional' &&
    (!student.provisional_until || now.getTime() > new Date(student.provisional_until).getTime())
  ) {
    return {
      access_granted: false,
      recognition_status: recStatus,
      similarity,
      denial_reason: 'PROVISIONAL_EXPIRED: 24-hour temporary pass expired.',
      student,
      session: null,
    };
  }
  if (
    student.enrollment_status === 'approved' &&
    student.valid_until &&
    now.getTime() > new Date(student.valid_until).getTime()
  ) {
    return {
      access_granted: false,
      recognition_status: recStatus,
      similarity,
      denial_reason: `MEMBERSHIP_EXPIRED: Campus validity expired on ${student.valid_until.slice(0, 10)}. Contact Administration to renew.`,
      student,
      session: null,
    };
  }
  if (student.enrollment_status === 'unregistered' || student.enrollment_status === 'pending') {
    return {
      access_granted: false,
      recognition_status: recStatus,
      similarity,
      denial_reason: 'PENDING_APPROVAL: Biometric registration awaits Admin approval.',
      student,
      session: null,
    };
  }
  if (recStatus === 'uncertain') {
    return {
      access_granted: false,
      recognition_status: 'uncertain',
      similarity,
      denial_reason: `LOW_CONFIDENCE_FLAGGED: Similarity ${similarity.toFixed(2)} below confidence gate.`,
      student,
      session: null,
    };
  }

  if (camera.location_type === 'gate') {
    return {
      access_granted: true,
      recognition_status: 'recognized',
      similarity,
      denial_reason: null,
      student,
      session: null,
    };
  }

  const nowMs = now.getTime();
  const sortedSessions = [...pack.sessions].sort((a, b) =>
    params.eventType === 'exit'
      ? new Date(b.scheduled_start).getTime() - new Date(a.scheduled_start).getTime()
      : new Date(a.scheduled_start).getTime() - new Date(b.scheduled_start).getTime()
  );

  const activeSession =
    sortedSessions.find((s) => {
      if (s.classroom_id !== camera.classroom_id) return false;
      const startMs = new Date(s.scheduled_start).getTime();
      const endMs = new Date(s.scheduled_end).getTime();
      const earlyMs = s.early_entry_minutes * 60_000;
      const endGraceMs = params.eventType === 'exit' ? 120 * 60_000 : 15 * 60_000;
      return nowMs >= startMs - earlyMs && nowMs <= endMs + endGraceMs;
    }) ?? null;

  if (!activeSession) {
    return {
      access_granted: false,
      recognition_status: 'recognized',
      similarity,
      denial_reason: `NO_ACTIVE_SESSION: No lecture open in ${camera.room_number || 'room'} now (opens 15m early).`,
      student,
      session: null,
    };
  }

  if (params.eventType === 'exit') {
    return {
      access_granted: true,
      recognition_status: 'recognized',
      similarity,
      denial_reason: null,
      student,
      session: activeSession,
    };
  }

  const enrollment = pack.enrollments.find(
    (e) => e.course_id === activeSession.course_id && e.student_id === student.id
  );
  if (!enrollment) {
    return {
      access_granted: false,
      recognition_status: 'recognized',
      similarity,
      denial_reason: `NOT_ENROLLED: Student not registered in ${activeSession.course_code}.`,
      student,
      session: activeSession,
    };
  }

  if (enrollment.assigned_session_id && enrollment.assigned_session_id !== activeSession.id) {
    const alt = pack.sessions.find((s) => s.id === enrollment.assigned_session_id);
    return {
      access_granted: false,
      recognition_status: 'recognized',
      similarity,
      denial_reason: `WRONG_SECTION: Assigned to ${alt?.section_label || 'Alternate Section'} in ${alt?.room_number || 'other room'}.`,
      student,
      session: activeSession,
    };
  }

  const rawDelayMins = Math.floor((nowMs - new Date(activeSession.scheduled_start).getTime()) / 60_000);
  const isPresent = rawDelayMins <= activeSession.late_grace_minutes;
  const overGrace = Math.max(0, rawDelayMins - activeSession.late_grace_minutes);
  const deducted = isPresent ? 0 : Math.min(8, 2 * Math.ceil(overGrace / 10));

  return {
    access_granted: true,
    recognition_status: 'recognized',
    similarity,
    denial_reason: null,
    student,
    session: activeSession,
    attendance_preview: {
      status: isPresent ? 'present' : 'late',
      minutes_late: isPresent ? 0 : rawDelayMins,
      points_deducted: deducted,
    },
  };
}

export async function queueOfflineCrossing(event: QueuedCrossingEvent): Promise<void> {
  await appendEncryptedOutbox(event.idempotency_key, event);
}

export async function countOfflineOutbox(): Promise<number> {
  const items = await listEncryptedOutbox<QueuedCrossingEvent>();
  return items.length;
}

export async function flushOfflineOutbox(
  supabase: SupabaseClient<Database>
): Promise<{ synced: number; failed: number; lastError: string | null }> {
  const items = await listEncryptedOutbox<QueuedCrossingEvent>();
  let synced = 0;
  let failed = 0;
  let lastError: string | null = null;

  for (const item of items) {
    const ev = item.data;
    const { error } = await supabase.rpc('match_and_record_crossing', {
      p_camera_device_id: ev.camera_device_id,
      p_event_type: ev.event_type,
      p_idempotency_key: ev.idempotency_key,
      p_matched_student_id: ev.matched_student_id ?? undefined,
      p_query_embedding:
        !ev.matched_student_id && ev.query_embedding ? JSON.stringify(ev.query_embedding) : undefined,
      p_model_version: ev.model_version,
      p_offline_similarity: ev.offline_similarity,
      p_pose_hint: ev.pose_hint,
      p_quality_score: ev.quality_score,
      p_track_id: ev.track_id,
      p_event_timestamp: ev.event_timestamp,
    });

    if (error) {
      failed++;
      lastError = error.message;
    } else {
      await removeOutboxEntry(item.id);
      synced++;
    }
  }

  return { synced, failed, lastError };
}
