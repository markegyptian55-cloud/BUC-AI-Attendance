'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRightLeft,
  Camera,
  CheckCircle2,
  FlaskConical,
  GraduationCap,
  Info,
  Languages,
  Lock,
  Mail,
  Shield,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useLang } from '@/components/LanguageProvider';
import { ThemeToggleButton } from '@/components/ThemeProvider';
import { PortalFooter } from '@/components/PortalNav';
import { CampusRole, getRoleLabel, getRoleSpec, ROLE_CATALOG } from '@/lib/i18n';

interface DemoAccount {
  role: CampusRole;
  email: string;
  password: string;
}

interface LoginConfigResponse {
  googleEnabled: boolean;
  demoSandboxEnabled: boolean;
  demoAccounts: DemoAccount[];
}

const ROLE_ICONS: Record<CampusRole, React.ReactNode> = {
  student: <GraduationCap className="h-5 w-5" />,
  teacher: <Users className="h-5 w-5" />,
  operator: <Camera className="h-5 w-5" />,
  admin: <ShieldCheck className="h-5 w-5" />,
};

const ROLE_INACTIVE_TINTS: Record<CampusRole, { icon: string; tag: string }> = {
  student: {
    icon: 'bg-[#EDE7DA] text-[#14213D] dark:bg-[#2A1D12] dark:text-[#F29B4A]',
    tag: 'bg-[#F7F5EF] text-[#5E6878] dark:bg-[#231910] dark:text-[#FDBA74] dark:border dark:border-[#B5570B]/40',
  },
  teacher: {
    icon: 'bg-[#EDE7DA] text-[#14213D] dark:bg-[#13263B] dark:text-[#7DD3FC]',
    tag: 'bg-[#F7F5EF] text-[#5E6878] dark:bg-[#102133] dark:text-[#93C5FD] dark:border dark:border-[#38BDF8]/30',
  },
  operator: {
    icon: 'bg-[#EDE7DA] text-[#14213D] dark:bg-[#0E2922] dark:text-[#6EE7B7]',
    tag: 'bg-[#F7F5EF] text-[#5E6878] dark:bg-[#0D241E] dark:text-[#6EE7B7] dark:border dark:border-[#10B981]/30',
  },
  admin: {
    icon: 'bg-[#EDE7DA] text-[#14213D] dark:bg-[#2B1B24] dark:text-[#F9A8D4]',
    tag: 'bg-[#F7F5EF] text-[#5E6878] dark:bg-[#261621] dark:text-[#FBCFE8] dark:border dark:border-[#EC4899]/30',
  },
};

export default function LoginPage() {
  const router = useRouter();
  const { lang, toggleLang, t } = useLang();

  const [selectedRole, setSelectedRole] = useState<CampusRole>('student');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [mismatchRole, setMismatchRole] = useState<CampusRole | null>(null);
  const [loginConfig, setLoginConfig] = useState<LoginConfigResponse>({
    googleEnabled: false,
    demoSandboxEnabled: false,
    demoAccounts: [],
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramRole = params.get('role') as CampusRole | null;
    const paramEmail = params.get('email');
    if (paramRole && ['student', 'teacher', 'operator', 'admin'].includes(paramRole)) {
      queueMicrotask(() => setSelectedRole(paramRole));
    }
    if (paramEmail) {
      queueMicrotask(() => setEmail(paramEmail));
    }

    let active = true;
    async function loadConfig() {
      try {
        const res = await fetch('/api/login-config', { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as LoginConfigResponse;
        if (active) setLoginConfig(json);
      } catch {
        // Safe fail-closed defaults stay in place
      }
    }
    void loadConfig();
    return () => {
      active = false;
    };
  }, []);

  const roleSpec = getRoleSpec(selectedRole);
  const roleCopy = roleSpec[lang];

  function handleSelectRole(nextRole: CampusRole) {
    setSelectedRole(nextRole);
    setMismatchRole(null);
    setErrorMsg(null);
    if (nextRole !== 'student' && mode === 'signup') {
      setMode('signin');
    }
  }

  function mapAuthError(err: unknown): string {
    const raw = err instanceof Error ? err.message : '';
    const lower = raw.toLowerCase();
    if (lower.includes('invalid login credentials')) return t('authErrInvalidCreds');
    if (lower.includes('email not confirmed')) return t('authErrUnconfirmed');
    return lang === 'ar' ? t('authErrGeneric') : raw || t('authErrGeneric');
  }

  async function performSignIn(targetRole: CampusRole, loginEmail: string, loginPass: string) {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setMismatchRole(null);
    const supabase = createClient();

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPass,
      });
      if (error) throw error;

      const { data: ensured, error: rpcErr } = await supabase.rpc('ensure_user_profile', {
        p_full_name: fullName.trim() || undefined,
        p_university_student_number: studentNumber.trim() || undefined,
      });
      if (rpcErr) throw rpcErr;

      const actualRole = (
        typeof ensured === 'object' && ensured && 'role' in ensured
          ? String((ensured as Record<string, unknown>).role)
          : 'student'
      ) as CampusRole;

      // Strict role-lock validation per user selection
      if (actualRole !== targetRole) {
        await supabase.auth.signOut();
        setMismatchRole(actualRole);
        setErrorMsg(
          `${t('roleMismatchPrefix')} "${getRoleLabel(actualRole, lang)}" ${t('roleMismatchMiddle')} "${getRoleLabel(targetRole, lang)}".`
        );
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const nextRaw = params.get('next');
      const safeNext =
        nextRaw && nextRaw.startsWith('/') && !nextRaw.startsWith('//') && !nextRaw.includes('\\')
          ? nextRaw
          : null;
      const roleHome = getRoleSpec(actualRole).portalPath;
      const canHonorNext = safeNext && (actualRole === 'admin' || safeNext.startsWith(roleHome));

      router.push(canHonorNext ? safeNext : roleHome);
      router.refresh();
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'signin' || selectedRole !== 'student') {
      await performSignIn(selectedRole, email, password);
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setMismatchRole(null);
    const supabase = createClient();

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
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
        setInfoMsg(t('signupConfirmSent'));
        setMode('signin');
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    if (!loginConfig.googleEnabled) {
      setInfoMsg(t('googleNotConfigured'));
      return;
    }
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
      setErrorMsg(mapAuthError(error));
      setBusy(false);
    }
  }

  async function handleDemoQuickFill(acc: DemoAccount, autoSignIn: boolean) {
    setSelectedRole(acc.role);
    setMode('signin');
    setEmail(acc.email);
    setPassword(acc.password);
    setErrorMsg(null);
    setInfoMsg(null);
    setMismatchRole(null);
    if (autoSignIn) {
      await performSignIn(acc.role, acc.email, acc.password);
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[#F7F5EF]">
      {/* Top Institutional Bar */}
      <header className="border-b border-[#E4DFD3] bg-[#FFFDF8]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14213D] text-sm font-bold text-[#F29B4A]">
              BUC
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[#14213D]">{t('brandTitle')}</h1>
              <p className="text-xs text-[#5E6878]">{t('brandSubtitle')}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#F29B4A] bg-[#FFF3E6] px-3 py-1 text-xs font-semibold text-[#994606] sm:inline-flex">
              <Sparkles className="h-3.5 w-3.5" />
              {t('loginBadge')}
            </span>

            <ThemeToggleButton />

            <button
              type="button"
              onClick={toggleLang}
              className="buc-btn-secondary flex h-9 items-center gap-1.5 px-3.5 text-xs"
            >
              <Languages className="h-4 w-4 text-[#B5570B]" />
              {lang === 'en' ? 'العربية' : 'English'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Full-Viewport Workspace */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        {/* Step 1: Mandatory Role Selector First */}
        <section aria-labelledby="role-selector-heading" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#B5570B]">
                {t('step1ChooseRole')}
              </p>
              <h2 id="role-selector-heading" className="text-xl font-bold text-[#14213D] sm:text-2xl">
                {t('loginTitle')}
              </h2>
              <p className="text-xs text-[#5E6878] sm:text-sm">{t('loginSubtitle')}</p>
            </div>
            <span className="rounded-full border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-1 text-xs font-semibold text-[#14213D]">
              {t('selectedRoleLabel')}: <strong className="text-[#B5570B]">{roleCopy.name}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ROLE_CATALOG.map((item) => {
              const active = item.id === selectedRole;
              const copy = item[lang];
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`role-card-${item.id}`}
                  onClick={() => handleSelectRole(item.id)}
                  className={`flex flex-col justify-between rounded-2xl border p-4 text-start transition ${
                    active
                      ? 'buc-role-card-active border-2 border-[#B5570B] bg-[#FFFDF8] shadow-sm ring-2 ring-[#F29B4A]/30'
                      : 'buc-role-card-inactive border-[#E4DFD3] bg-[#FFFDF8]/80 hover:border-[#D8D1C3] hover:bg-[#FFFDF8]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                        active ? 'bg-[#B5570B] text-white' : ROLE_INACTIVE_TINTS[item.id].icon
                      }`}
                    >
                      {ROLE_ICONS[item.id]}
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        active ? 'bg-[#FFF3E6] text-[#994606]' : ROLE_INACTIVE_TINTS[item.id].tag
                      }`}
                    >
                      {copy.shortTag}
                    </span>
                  </div>
                  <div className="mt-3">
                    <p className="text-sm font-bold text-[#14213D]">{copy.name}</p>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#5E6878]">
                      {copy.summary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Credentials Column + Live Interactive Role Capabilities Explorer */}
        <div className="grid items-stretch gap-5 lg:grid-cols-12">
          {/* Credentials Panel */}
          <section className="buc-card flex flex-col justify-between p-6 lg:col-span-5 lg:p-7">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#EDE7DA] pb-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#B5570B]">
                    {t('step2SignIn')}
                  </p>
                  <h3 className="text-lg font-bold text-[#14213D]">{roleCopy.name}</h3>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF3E6] text-[#B5570B]">
                  {ROLE_ICONS[selectedRole]}
                </div>
              </div>

              {selectedRole === 'student' ? (
                <div className="mb-4 flex rounded-xl border border-[#E4DFD3] bg-[#EDE7DA] p-1">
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
              ) : (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3 text-xs text-[#3E4A5C]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B5570B]" />
                  <span>{t('staffProvisionNote')}</span>
                </div>
              )}

              {errorMsg && (
                <div className="mb-4 space-y-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                  {mismatchRole && (
                    <button
                      type="button"
                      onClick={() => performSignIn(mismatchRole, email, password)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#B5570B] bg-[#FFFDF8] px-3 py-1.5 font-semibold text-[#994606] hover:bg-[#FFF3E6]"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      {t('roleMismatchButton')}: {getRoleLabel(mismatchRole, lang)}
                    </button>
                  )}
                </div>
              )}

              {infoMsg && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {selectedRole === 'student' && (
                <>
                  {loginConfig.googleEnabled ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGoogleLogin}
                      className="buc-btn-secondary mb-4 flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                    >
                      <UserCheck className="h-4 w-4 text-[#B5570B]" />
                      {t('continueGoogle')}
                    </button>
                  ) : (
                    <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-2.5 text-[11px] leading-relaxed text-[#5E6878]">
                      <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B5570B]" />
                      <span>{t('googleNotConfigured')}</span>
                    </div>
                  )}

                  <div className="mb-4 flex items-center gap-3">
                    <div className="h-px flex-1 bg-[#E4DFD3]" />
                    <span className="shrink-0 whitespace-nowrap text-[11px] font-medium tracking-wide text-[#5E6878]">
                      {t('orUseEmail')}
                    </span>
                    <div className="h-px flex-1 bg-[#E4DFD3]" />
                  </div>
                </>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'signup' && selectedRole === 'student' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#14213D]">
                        {t('fullNameLabel')}
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={t('fullNamePlaceholder')}
                        className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3.5 py-2.5 text-sm text-[#14213D]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#14213D]">
                        {t('studentIdLabel')}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={studentNumber}
                        onChange={(e) => setStudentNumber(e.target.value)}
                        placeholder={t('studentIdPlaceholder')}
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
                    <Mail className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-[#5E6878]" />
                    <input
                      type="email"
                      dir="ltr"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={roleCopy.emailHint}
                      className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] py-2.5 ps-10 pe-3.5 text-sm text-[#14213D]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#14213D]">
                    {t('passwordLabel')}
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-[#5E6878]" />
                    <input
                      type="password"
                      dir="ltr"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] py-2.5 ps-10 pe-3.5 text-sm text-[#14213D]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="buc-btn-primary w-full py-2.5 text-sm"
                >
                  {busy
                    ? mode === 'signup'
                      ? t('creatingBusy')
                      : t('signingInBusy')
                    : mode === 'signup' && selectedRole === 'student'
                    ? t('createAccountBtn')
                    : `${t('signInBtn')} · ${roleCopy.name}`}
                </button>
              </form>
            </div>

            {/* Temporary "For Testing Only" Sandbox Accounts Box */}
            {loginConfig.demoSandboxEnabled && (
              <div
                data-testid="sandbox-demo-box"
                className="mt-5 rounded-xl border border-dashed border-[#B5570B]/60 bg-[#FFF8EE] p-3.5 dark:border-[#F29B4A]/45 dark:bg-[#1B1611]"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#994606]">
                  <FlaskConical className="h-4 w-4 shrink-0" />
                  <span>{t('sandboxBoxTitle')}</span>
                </div>
                <p className="mt-1 text-[11px] text-[#5E6878]">{t('sandboxBoxSubtitle')}</p>

                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {loginConfig.demoAccounts.map((acc) => (
                    <div
                      key={acc.role}
                      className="rounded-lg border border-[#E4DFD3] bg-[#FFFDF8] p-2.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-[#14213D]">
                          {getRoleLabel(acc.role, lang)}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDemoQuickFill(acc, true)}
                          className="rounded-md bg-[#B5570B] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#994606]"
                        >
                          {t('sandboxFillLoginBtn')}
                        </button>
                      </div>
                      <p className="mt-1 truncate font-mono text-[10px] text-[#3E4A5C]" dir="ltr">
                        {acc.email}
                      </p>
                      <p className="font-mono text-[10px] text-[#5E6878]" dir="ltr">
                        {acc.password}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[10px] text-[#5E6878]">{t('sandboxHideHint')}</p>
              </div>
            )}
          </section>

          {/* Dynamic Selected-Role Briefing & Capabilities Panel */}
          <section
            data-testid="role-details-panel"
            className="buc-card flex flex-col justify-between p-6 lg:col-span-7 lg:p-7"
          >
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EDE7DA] pb-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3E6] px-3 py-1 text-xs font-semibold text-[#994606]">
                    {ROLE_ICONS[selectedRole]}
                    {roleCopy.shortTag}
                  </span>
                  <h3 className="mt-2.5 text-2xl font-bold text-[#14213D]">{roleCopy.name}</h3>
                </div>
                <span className="rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] px-3 py-1.5 font-mono text-xs text-[#3E4A5C]" dir="ltr">
                  {roleSpec.portalPath}
                </span>
              </div>

              <div className="rounded-2xl border border-[#E4DFD3] bg-[#F7F5EF] p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#B5570B]">
                  {t('roleMissionHeading')}
                </h4>
                <p className="mt-1.5 text-sm leading-relaxed text-[#14213D]">{roleCopy.mission}</p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-[#E4DFD3] bg-[#FFFDF8] p-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#065F46]">
                    {t('roleCapabilitiesHeading')}
                  </h4>
                  <ul className="mt-3 space-y-2.5">
                    {roleCopy.capabilities.map((cap, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs leading-relaxed text-[#3E4A5C]">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#065F46]" />
                        <span>{cap}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border border-[#E4DFD3] bg-[#FFFDF8] p-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#14213D]">
                    {t('rolePermissionsHeading')}
                  </h4>
                  <ul className="mt-3 space-y-2.5">
                    {roleCopy.permissions.map((perm, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs leading-relaxed text-[#3E4A5C]">
                        <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#B5570B]" />
                        <span>{perm}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#EDE7DA]/60 px-4 py-3 text-xs text-[#3E4A5C]">
              <span>{t('stuRule1')}</span>
              <span className="font-semibold text-[#14213D]">{t('stuRule2')}</span>
            </div>
          </section>
        </div>

        {/* Lower Architecture & Fairness Pillars (balances full-screen layout on Windows & Mobile) */}
        <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { title: t('pillarEdgeTitle'), desc: t('pillarEdgeDesc') },
            { title: t('pillarAllocatorTitle'), desc: t('pillarAllocatorDesc') },
            { title: t('pillarLadderTitle'), desc: t('pillarLadderDesc') },
            { title: t('pillarDisputeTitle'), desc: t('pillarDisputeDesc') },
          ].map((pillar, idx) => (
            <div key={idx} className="buc-card p-4">
              <p className="text-xs font-bold text-[#14213D]">{pillar.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-[#5E6878]">{pillar.desc}</p>
            </div>
          ))}
        </section>
      </main>

      <PortalFooter />
    </div>
  );
}
