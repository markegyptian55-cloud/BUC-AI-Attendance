import { describe, expect, it } from 'vitest';
import {
  decryptJsonWithKey,
  encryptJsonWithKey,
  generateNonExtractableAesKey,
} from '../src/lib/offline/cryptoStore';
import {
  evaluateOfflineCrossing,
  OperatorOfflinePack,
} from '../src/lib/offline/gateOfflineDb';
import { buildCsvDocument, sanitizeCsvCell } from '../src/lib/csvExport';
import { doesPoseSatisfyStep, resolveScreenPose } from '../src/lib/vision/quality';

const UNIT_VEC = Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0));
const OTHER_VEC = Array.from({ length: 512 }, (_, i) => (i === 1 ? 1 : 0));
const EXPIRED_VEC = Array.from({ length: 512 }, (_, i) => (i === 2 ? 1 : 0));

const SAMPLE_PACK: OperatorOfflinePack = {
  generated_at: '2026-11-28T10:00:00Z',
  model_version: 'buffalo_sc_mbf_v1',
  courses: [{ id: 'c1', course_code: 'CS101', course_name: 'Vision AI' }],
  cameras: [
    {
      id: 'cam-gate',
      classroom_id: 'r-gate',
      device_name: 'Main Gate',
      location_type: 'gate',
      virtual_line_config: { p1: [0.1, 0.5], p2: [0.9, 0.5] },
      room_number: 'GATE-MAIN',
    },
    {
      id: 'cam-101',
      classroom_id: 'r-101',
      device_name: 'BUS-101',
      location_type: 'classroom',
      virtual_line_config: { p1: [0.1, 0.5], p2: [0.9, 0.5] },
      room_number: 'BUS-101',
    },
  ],
  sessions: [
    {
      id: 'sess-a',
      course_id: 'c1',
      course_code: 'CS101',
      course_name: 'Vision AI',
      classroom_id: 'r-101',
      room_number: 'BUS-101',
      section_label: 'Section A',
      scheduled_start: '2026-11-28T10:00:00Z',
      scheduled_end: '2026-11-28T12:00:00Z',
      early_entry_minutes: 15,
      late_grace_minutes: 10,
      max_capacity: 60,
      enrolled_seat_count: 1,
      status: 'active',
    },
  ],
  students: [
    {
      id: 'stu-1',
      university_student_number: '20260001',
      full_name: 'Ahmed Hassan',
      faculty: 'Business',
      department: 'BI',
      academic_year: 3,
      section_group: 'A',
      enrollment_status: 'approved',
      provisional_until: null,
      valid_until: '2030-01-01T00:00:00Z',
      membership_years: 4,
      suspension_reason: null,
      denial_reason: null,
      attendance_points: 100,
      warning_level: 'none',
    },
    {
      id: 'stu-susp',
      university_student_number: '20260002',
      full_name: 'Suspended Student',
      faculty: 'Business',
      department: 'BI',
      academic_year: 2,
      section_group: 'A',
      enrollment_status: 'suspended',
      provisional_until: null,
      valid_until: null,
      membership_years: null,
      suspension_reason: 'Disciplinary Hold — Contact Dean Office',
      denial_reason: null,
      attendance_points: 68,
      warning_level: 'red',
    },
    {
      id: 'stu-exp',
      university_student_number: '20220099',
      full_name: 'Expired Graduate',
      faculty: 'Business',
      department: 'BI',
      academic_year: 4,
      section_group: 'B',
      enrollment_status: 'approved',
      provisional_until: null,
      valid_until: '2025-01-01T00:00:00Z',
      membership_years: 1,
      suspension_reason: null,
      denial_reason: null,
      attendance_points: 100,
      warning_level: 'none',
    },
  ],
  embeddings: [
    { student_id: 'stu-1', pose_label: 'center', is_representative: true, vector: UNIT_VEC },
    { student_id: 'stu-susp', pose_label: 'center', is_representative: true, vector: OTHER_VEC },
    { student_id: 'stu-exp', pose_label: 'center', is_representative: true, vector: EXPIRED_VEC },
  ],
  enrollments: [{ student_id: 'stu-1', course_id: 'c1', assigned_session_id: 'sess-a' }],
};

describe('Offline Encrypted Store, Schedule Ladder & CSV Security', () => {
  it('encrypts & decrypts biometric roster snapshot with non-extractable AES-GCM-256 key', async () => {
    const key = await generateNonExtractableAesKey();
    expect(key.extractable).toBe(false);
    const enc = await encryptJsonWithKey(key, { studentCount: 42, vectors: [[0.5, 0.5]] });
    expect(enc.iv).toHaveLength(12);
    expect(enc.ciphertext.length).toBeGreaterThan(10);
    const dec = await decryptJsonWithKey<{ studentCount: number; vectors: number[][] }>(key, enc);
    expect(dec.studentCount).toBe(42);
    expect(dec.vectors[0]).toEqual([0.5, 0.5]);
  });

  it('enforces -15m early open, 10m grace, >10m graded penalty, and explicit suspension reasons offline', () => {
    // 1. Suspended student denied with explicit administrative reason
    const suspRes = evaluateOfflineCrossing(SAMPLE_PACK, {
      cameraId: 'cam-gate',
      queryEmbedding: OTHER_VEC,
      poseHint: 'center',
      eventType: 'entry',
      now: new Date('2026-11-28T09:50:00Z'),
    });
    expect(suspRes.access_granted).toBe(false);
    expect(suspRes.denial_reason).toContain('SUSPENDED');
    expect(suspRes.denial_reason).toContain('Disciplinary Hold');

    // 2. Approved student enters BUS-101 12 min early (-15m rule) -> present, 0 deduction
    const earlyRes = evaluateOfflineCrossing(SAMPLE_PACK, {
      cameraId: 'cam-101',
      queryEmbedding: UNIT_VEC,
      poseHint: 'center',
      eventType: 'entry',
      now: new Date('2026-11-28T09:48:00Z'),
    });
    expect(earlyRes.access_granted).toBe(true);
    expect(earlyRes.attendance_preview).toEqual({
      status: 'present',
      minutes_late: 0,
      points_deducted: 0,
    });

    // 3. Approved student arrives at 10:09 (inside 10m grace) -> present, 0 deduction
    const graceRes = evaluateOfflineCrossing(SAMPLE_PACK, {
      cameraId: 'cam-101',
      queryEmbedding: UNIT_VEC,
      poseHint: 'center',
      eventType: 'entry',
      now: new Date('2026-11-28T10:09:00Z'),
    });
    expect(graceRes.attendance_preview).toEqual({
      status: 'present',
      minutes_late: 0,
      points_deducted: 0,
    });

    // 4. Student arrives at 10:15 (5 min past 10:10 grace) -> late, -2 pts
    const lateRes15 = evaluateOfflineCrossing(SAMPLE_PACK, {
      cameraId: 'cam-101',
      queryEmbedding: UNIT_VEC,
      poseHint: 'center',
      eventType: 'entry',
      now: new Date('2026-11-28T10:15:00Z'),
    });
    expect(lateRes15.attendance_preview).toEqual({
      status: 'late',
      minutes_late: 15,
      points_deducted: 2,
    });

    // 5. Student arrives at 10:25 (15 min past grace) -> late, -4 pts
    const lateRes25 = evaluateOfflineCrossing(SAMPLE_PACK, {
      cameraId: 'cam-101',
      queryEmbedding: UNIT_VEC,
      poseHint: 'center',
      eventType: 'entry',
      now: new Date('2026-11-28T10:25:00Z'),
    });
    expect(lateRes25.attendance_preview).toEqual({
      status: 'late',
      minutes_late: 25,
      points_deducted: 4,
    });

    // 6. Approved student whose 1-5 year pass expired -> MEMBERSHIP_EXPIRED blocked
    const expRes = evaluateOfflineCrossing(SAMPLE_PACK, {
      cameraId: 'cam-gate',
      queryEmbedding: EXPIRED_VEC,
      poseHint: 'center',
      eventType: 'entry',
      now: new Date('2026-11-28T10:00:00Z'),
    });
    expect(expRes.access_granted).toBe(false);
    expect(expRes.denial_reason).toContain('MEMBERSHIP_EXPIRED');
  });

  it('neutralizes formula injection in CSV exports', () => {
    expect(sanitizeCsvCell('=CMD|"/C calc"!A0')).toBe('"\'=CMD|""/C calc""!A0"');
    expect(sanitizeCsvCell('@SUM(1+1)')).toBe("'@SUM(1+1)");
    const doc = buildCsvDocument(['Name', 'Score'], [['=Evil', 98]]);
    expect(doc).toContain("'=Evil,98");
  });

  it('maps front-camera mirrored yaw pose accurately to screen guide arrows', () => {
    expect(resolveScreenPose('right', true, false)).toBe('left');
    expect(resolveScreenPose('left', true, false)).toBe('right');
    expect(resolveScreenPose('left', false, false)).toBe('left');
    expect(resolveScreenPose('left', true, true)).toBe('left');
    expect(doesPoseSatisfyStep('center', 'center', [])).toBe(true);
    expect(doesPoseSatisfyStep('center', 'left', ['center'])).toBe(false);
    expect(doesPoseSatisfyStep('left', 'left', ['center'])).toBe(true);
  });
});
