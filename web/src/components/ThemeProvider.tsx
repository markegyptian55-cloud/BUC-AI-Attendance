'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useLang } from '@/components/LanguageProvider';

export type CampusTheme = 'light' | 'dark';

interface ThemeContextValue {
  theme: CampusTheme;
  setTheme: (theme: CampusTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => undefined,
  toggleTheme: () => undefined,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<CampusTheme>('light');

  useEffect(() => {
    const saved = window.localStorage.getItem('buc_theme');
    if (saved === 'dark') {
      queueMicrotask(() => setThemeState('dark'));
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('buc_theme', theme);
  }, [theme]);

  const setTheme = (next: CampusTheme) => setThemeState(next);
  const toggleTheme = () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeToggleButton({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const { lang } = useLang();
  const isDark = theme === 'dark';
  const label = isDark
    ? lang === 'ar'
      ? 'الوضع النهاري'
      : 'Light Mode'
    : lang === 'ar'
    ? 'الوضع الليلي'
    : 'Dark Mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      data-testid="theme-toggle-btn"
      aria-label={label}
      title={label}
      className={`buc-btn-secondary inline-flex h-9 w-9 shrink-0 items-center justify-center p-0 text-xs transition ${className}`}
    >
      {isDark ? <Sun className="h-4 w-4 text-[#F29B4A]" /> : <Moon className="h-4 w-4 text-[#14213D]" />}
    </button>
  );
}
