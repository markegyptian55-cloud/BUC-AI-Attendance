import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';

const ROLE_HOME: Record<string, string> = {
  student: '/student',
  teacher: '/teacher',
  operator: '/operator',
  admin: '/admin',
};

export function sanitizeRedirectPath(raw: string | null, origin: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('://')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, origin);
    if (parsed.origin !== origin) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const nextSafe = sanitizeRedirectPath(url.searchParams.get('next'), url.origin);

  if (code) {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      const meta = data.user.user_metadata || {};
      const { data: ensData } = await supabase.rpc('ensure_user_profile', {
        p_full_name: typeof meta.full_name === 'string' ? meta.full_name : undefined,
        p_avatar_url: typeof meta.avatar_url === 'string' ? meta.avatar_url : undefined,
      });

      const resolvedRole =
        typeof ensData === 'object' && ensData && 'role' in ensData
          ? String((ensData as Record<string, unknown>).role)
          : 'student';

      const target = nextSafe ?? ROLE_HOME[resolvedRole] ?? '/student';
      return NextResponse.redirect(new URL(target, url.origin));
    }
  }

  return NextResponse.redirect(new URL('/login?error=auth_callback_failed', url.origin));
}
