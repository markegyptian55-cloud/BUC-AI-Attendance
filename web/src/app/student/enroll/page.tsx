'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Shield, Trash2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PortalNav } from '@/components/PortalNav';
import { CapturedPoseSample, FaceEnrollCamera } from '@/components/FaceEnrollCamera';
import { VISION_CONFIG } from '@/lib/vision/config';
import { useLang } from '@/components/LanguageProvider';
import type { Database } from '@/types/supabase';

type StudentRow = Database['public']['Tables']['students']['Row'];

export default function StudentEnrollPage() {
  const supabase = createClient();
  const { t } = useLang();
  const [userId, setUserId] = useState<string>('');
  const [userEmail, setUserEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [role, setRole] = useState<Database['public']['Enums']['user_role']>('student');
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);
      const { data: prof } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (prof) {
        setUserEmail(prof.email);
        setUserName(prof.full_name);
        setRole(prof.role);
      }
      const { data: stu } = await supabase.from('students').select('*').eq('profile_id', user.id).maybeSingle();
      if (stu) setStudent(stu);
    }
    load();
  }, [supabase]);

  async function handleSamplesReady(samples: CapturedPoseSample[]) {
    if (!student || !consent) return;
    if (student.enrollment_status === 'suspended') {
      setErrorMsg(
        `Account suspended: ${student.suspension_reason || 'Contact Student Affairs before updating biometrics.'}`
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusBanner('Uploading private biometric samples & saving 512-d embeddings...');
    try {
      const folderTs = Date.now();
      const sampleMeta = [];
      for (const s of samples) {
        const path = `${userId}/${folderTs}-${s.pose_label}.jpg`;
        const { error: upErr } = await supabase.storage
          .from('enrollment-images')
          .upload(path, s.blob, { contentType: 'image/jpeg', upsert: true });
        if (upErr) throw upErr;
        sampleMeta.push({
          pose_label: s.pose_label,
          private_storage_path: path,
          quality_score: s.quality_score,
          blur_score: s.blur_score,
          liveness_score: s.liveness_score,
        });
      }

      const embeddings = samples.map((s) => ({
        pose_label: s.pose_label,
        vector: s.vector,
        is_representative: s.is_representative,
      }));

      const { error: rpcErr } = await supabase.rpc('save_student_biometrics', {
        p_student_id: student.id,
        p_consent_given: true,
        p_model_version: VISION_CONFIG.modelVersion,
        p_samples: sampleMeta,
        p_embeddings: embeddings,
      });
      if (rpcErr) throw rpcErr;

      setStatusBanner(
        'Submitted 5 pose vectors successfully! Admin has been notified for identity approval.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enrollment save failed.');
      setStatusBanner(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleEraseBiometrics() {
    if (!student) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.rpc('delete_student_biometrics', {
        p_student_id: student.id,
      });
      if (error) throw error;
      const res = data as { cleared_storage_paths?: string[] };
      if (res.cleared_storage_paths && res.cleared_storage_paths.length > 0) {
        const { error: rmErr } = await supabase.storage
          .from('enrollment-images')
          .remove(res.cleared_storage_paths);
        if (rmErr) {
          throw new Error(`Vectors erased, but image cleanup returned: ${rmErr.message}`);
        }
      }
      setStatusBanner('Biometric vectors & private images completely erased (Egypt PDP Law No. 151/2020).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to erase biometrics.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F5EF]">
      <PortalNav userEmail={userEmail} userName={userName} role={role} />
      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/student"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#B5570B] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Student Portal
          </Link>
          {student && (
            <button
              type="button"
              disabled={busy}
              onClick={handleEraseBiometrics}
              className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#991B1B]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t('eraseBiometrics')}
            </button>
          )}
        </div>

        <section className="buc-card p-6">
          <h1 className="text-xl font-bold text-[#14213D]">Guided 5-Pose Biometric Enrollment</h1>
          <p className="mt-1 text-xs text-[#5E6878]">
            Runs entirely on your device using InsightFace SCRFD-500M &amp; MobileFaceNet (`buffalo_sc_mbf_v1`). Only unit vectors are matched for campus gates.
          </p>

          {!student ? (
            <div className="mt-4 rounded-xl border border-[#FDE68A] bg-[#FEF3C7] p-4 text-sm text-[#92400E]">
              Please create/link your University Student record on the Student Portal first.
            </div>
          ) : (
            <div className="mt-5 space-y-5">
              <label className="flex items-start gap-3 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-4 text-xs text-[#3E4A5C]">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#B5570B]"
                />
                <span>
                  <strong className="text-[#14213D]">Egypt Personal Data Protection Law No. 151/2020 Consent:</strong>{' '}
                  I voluntarily consent to generating 512-dimensional facial embeddings solely for BUC campus gate access &amp; classroom attendance. No classroom video/photos are stored, and I can erase my biometrics anytime.
                </span>
              </label>

              {statusBanner && (
                <div className="flex items-center gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs font-semibold text-[#065F46]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{statusBanner}</span>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {consent ? (
                <FaceEnrollCamera
                  requiredPoses={['center', 'left', 'right', 'up', 'down']}
                  onComplete={handleSamplesReady}
                />
              ) : (
                <p className="text-xs italic text-[#5E6878]">
                  Check the biometric consent box above to activate camera pose capture.
                </p>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
