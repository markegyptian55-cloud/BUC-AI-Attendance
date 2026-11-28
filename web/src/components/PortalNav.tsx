'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Camera, GraduationCap, Languages, LogOut, ShieldCheck, Users } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { clearOperatorVault } from '@/lib/offline/cryptoStore';
import { useLang } from '@/components/LanguageProvider';
import { OfflineModelBanner } from '@/components/OfflineModelBanner';
import type { Database } from '@/types/supabase';

type UserRole = Database['public']['Enums']['user_role'];

export function PortalNav({
  userEmail,
  userName,
  role,
  queuedCount = 0,
  onSyncNow,
}: {
  userEmail: string;
  userName: string;
  role: UserRole;
  queuedCount?: number;
  onSyncNow?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang, toggleLang, t } = useLang();

  const navLinks: Array<{ href: string; label: string; icon: React.ReactNode; visible: boolean }> = [
    {
      href: '/student',
      label: t('navStudent'),
      icon: <GraduationCap className="h-4 w-4" />,
      visible: role === 'student' || role === 'admin',
    },
    {
      href: '/student/enroll',
      label: t('navEnroll'),
      icon: <Camera className="h-4 w-4" />,
      visible: role === 'student' || role === 'admin',
    },
    {
      href: '/teacher',
      label: t('navTeacher'),
      icon: <Users className="h-4 w-4" />,
      visible: role === 'teacher' || role === 'admin',
    },
    {
      href: '/operator',
      label: t('navOperator'),
      icon: <Camera className="h-4 w-4" />,
      visible: role === 'operator' || role === 'admin',
    },
    {
      href: '/admin',
      label: t('navAdmin'),
      icon: <ShieldCheck className="h-4 w-4" />,
      visible: role === 'admin',
    },
  ];

  async function handleSignOut() {
    await clearOperatorVault().catch(() => undefined);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#E4DFD3] bg-[#FFFDF8]/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between md:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#14213D] text-sm font-bold text-[#F29B4A]">
              BUC
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-[#14213D]">
                  {t('brandTitle')}
                </span>
                <span className="rounded-md bg-[#EDE7DA] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#994606]">
                  {role}
                </span>
              </div>
              <p className="text-xs text-[#5E6878]">{t('brandSubtitle')}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <button
              type="button"
              onClick={toggleLang}
              className="buc-btn-secondary flex h-9 items-center gap-1 px-2.5 text-xs"
              aria-label="Toggle Language"
            >
              <Languages className="h-3.5 w-3.5" />
              {lang === 'en' ? 'AR' : 'EN'}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="buc-btn-secondary flex h-9 items-center gap-1 px-2.5 text-xs text-[#991B1B]"
              aria-label={t('signOut')}
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-1.5" aria-label="Portal Navigation">
          {navLinks
            .filter((item) => item.visible)
            .map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#B5570B] text-white shadow-xs'
                      : 'text-[#3E4A5C] hover:bg-[#EDE7DA] hover:text-[#14213D]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              );
            })}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <OfflineModelBanner queuedCount={queuedCount} onSyncNow={onSyncNow} />
          <div className="text-end leading-tight">
            <p className="text-xs font-semibold text-[#14213D]">{userName}</p>
            <p className="text-[11px] text-[#5E6878]">{userEmail}</p>
          </div>
          <button
            type="button"
            onClick={toggleLang}
            className="buc-btn-secondary flex h-9 items-center gap-1.5 px-3 text-xs"
          >
            <Languages className="h-3.5 w-3.5" />
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="buc-btn-secondary flex h-9 items-center gap-1.5 px-3 text-xs text-[#991B1B]"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t('signOut')}
          </button>
        </div>
      </div>

      <div className="border-t border-[#EDE7DA] bg-[#F7F5EF] px-4 py-1.5 md:hidden">
        <OfflineModelBanner queuedCount={queuedCount} onSyncNow={onSyncNow} />
      </div>
    </header>
  );
}
