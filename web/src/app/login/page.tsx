'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Languages, Lock, Mail, Shield, Sparkles, UserCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useLang } from '@/components/LanguageProvider';

export default function LoginPage() {
  const router = useRouter();
  const { lang, toggleLang, t } = useLang();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  async function handleGoogleLogin() {
    setBusy(true);
    setErrorMsg(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      setErrorMsg(error.message);
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const supabase = createClient();

    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        const { data: ensured, error: rpcErr } = await supabase.rpc('ensure_user_profile', {
          p_full_name: fullName.trim() || undefined,
          p_university_student_number: studentNumber.trim() || undefined,
        });
        if (rpcErr) throw rpcErr;
        const role =
          typeof ensured === 'object' && ensured && 'role' in ensured
            ? String((ensured as Record<string, unknown>).role)
            : 'student';
        const params = new URLSearchParams(window.location.search);
        const nextRaw = params.get('next');
        const safeNext =
          nextRaw && nextRaw.startsWith('/') && !nextRaw.startsWith('//') && !nextRaw.includes('\\')
            ? nextRaw
            : null;
        router.push(safeNext || `/${role}`);
        router.refresh();
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: { full_name: fullName.trim() || email.split('@')[0] },
          },
        });
        if (error) throw error;
        if (data.session) {
          await supabase.rpc('ensure_user_profile', {
            p_full_name: fullName.trim() || undefined,
            p_university_student_number: studentNumber.trim() || undefined,
          });
          router.push('/student');
          router.refresh();
        } else {
          setInfoMsg(
            lang === 'ar'
              ? 'تم إرسال رابط التفعيل إلى بريدك الإلكتروني.'
              : 'Account created. Check your inbox or sign in if email confirmation is disabled.'
          );
          setMode('signin');
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#F7F5EF] px-4 py-8 md:py-14">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#14213D] text-sm font-bold text-[#F29B4A]">
              BUC
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#14213D]">{t('brandTitle')}</h1>
              <p className="text-xs text-[#5E6878]">{t('brandSubtitle')}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleLang}
            className="buc-btn-secondary flex h-9 items-center gap-1.5 px-3 text-xs"
          >
            <Languages className="h-4 w-4" />
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
        </div>

        <div className="grid gap-6 md:grid-cols-12">
          <section className="buc-card flex flex-col justify-between p-6 md:col-span-6 md:p-8">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F29B4A] bg-[#FFF3E6] px-3 py-1 text-xs font-semibold text-[#994606]">
                <Sparkles className="h-3.5 w-3.5" />
                v2.0 Edge AI · 15.4 MB Core PWA
              </span>
              <h2 className="mt-4 text-2xl font-bold tracking-tight text-[#14213D] md:text-3xl">
                {t('loginTitle')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#3E4A5C]">
                {t('loginSubtitle')}
              </p>

              <div className="mt-6 space-y-3 text-sm text-[#3E4A5C]">
                <div className="rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3.5">
                  <p className="font-semibold text-[#14213D]">Campus Gate &amp; Classroom Edge Vision</p>
                  <p className="mt-0.5 text-xs text-[#5E6878]">
                    Runs directly inside mobile &amp; desktop browsers via ONNX Runtime Web — works seamlessly even offline at campus gates with encrypted roster sync.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3.5">
                  <p className="font-semibold text-[#14213D]">Smart 60-Seat Auto-Allocator &amp; 100-Pt Fairness Ladder</p>
                  <p className="mt-0.5 text-xs text-[#5E6878]">
                    15-minute early entry, 10-minute grace window, transparent denial reasons, and Human-in-the-Loop dispute appeals.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-[#065F46]">
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>Biometric Vectors Protected Under Egypt PDP Law No. 151/2020 (AES-GCM &amp; Zero-Client-Read RLS)</span>
                </div>
              </div>
            </div>
          </section>

          <section className="buc-card p-6 md:col-span-6 md:p-8">
            <div className="mb-5 flex rounded-xl border border-[#E4DFD3] bg-[#EDE7DA] p-1">
              <button
                type="button"
                onClick={() => setMode('signin')}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'signin' ? 'bg-[#FFFDF8] text-[#14213D] shadow-xs' : 'text-[#5E6878]'
                }`}
              >
                {t('signInBtn')}
              </button>
              <button
                type="button"
                onClick={() => setMode('signup')}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'signup' ? 'bg-[#FFFDF8] text-[#14213D] shadow-xs' : 'text-[#5E6878]'
                }`}
              >
                {t('createAccountBtn')}
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            {infoMsg && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleLogin}
              className="buc-btn-secondary mb-5 flex w-full items-center justify-center gap-2 py-2.5 text-sm"
            >
              <UserCheck className="h-4 w-4 text-[#B5570B]" />
              {t('continueGoogle')}
            </button>

            <div className="relative mb-5 flex items-center justify-center">
              <div className="w-full border-t border-[#E4DFD3]" />
              <span className="bg-[#FFFDF8] px-3 text-[11px] font-medium uppercase tracking-wider text-[#5E6878]">
                OR EMAIL
              </span>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#14213D]">
                      Full Legal Name (As on University ID)
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Mohamed Mostafa Elbasyouni"
                      className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm text-[#14213D]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#14213D]">
                      University Student ID # (Links Gate Pre-Registration)
                    </label>
                    <input
                      type="text"
                      value={studentNumber}
                      onChange={(e) => setStudentNumber(e.target.value)}
                      placeholder="e.g. 202300145"
                      className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm font-mono text-[#14213D]"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#14213D]">
                  {t('emailLabel')}
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-[#5E6878]" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="student@buc.edu.eg"
                    className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] py-2.5 pr-3.5 pl-10 text-sm text-[#14213D]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#14213D]">
                  {t('passwordLabel')}
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-[#5E6878]" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] py-2.5 pr-3.5 pl-10 text-sm text-[#14213D]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="buc-btn-primary w-full py-2.5 text-sm"
              >
                {busy
                  ? '...'
                  : mode === 'signin'
                  ? t('signInBtn')
                  : t('createAccountBtn')}
              </button>
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}
