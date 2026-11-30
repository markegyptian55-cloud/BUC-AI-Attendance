import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from '@/types/supabase';

const PUBLIC_PATHS = [
  '/login',
  '/api/login-config',
  '/auth/callback',
  '/manifest.webmanifest',
  '/sw.js',
  '/icon.svg',
];

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return true;
  }
  return pathname.startsWith('/models/') || pathname.startsWith('/ort/');
}

const ROLE_HOME: Record<Database['public']['Enums']['user_role'], string> = {
  student: '/student',
  teacher: '/teacher',
  operator: '/operator',
  admin: '/admin',
};

function redirectPreservingCookies(targetUrl: URL, sourceResponse: NextResponse): NextResponse {
  const redir = NextResponse.redirect(targetUrl);
  for (const cookie of sourceResponse.cookies.getAll()) {
    redir.cookies.set(cookie);
  }
  return redir;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const pathname = request.nextUrl.pathname;
  if (isPublicPath(pathname)) {
    return supabaseResponse;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('next', pathname);
    return redirectPreservingCookies(loginUrl, supabaseResponse);
  }

  const { data: profile, error: profErr } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profErr) {
    const errUrl = request.nextUrl.clone();
    errUrl.pathname = '/login';
    errUrl.searchParams.set('error', 'profile_lookup_failed');
    return redirectPreservingCookies(errUrl, supabaseResponse);
  }

  const role: Database['public']['Enums']['user_role'] = profile?.role ?? 'student';
  const home = ROLE_HOME[role] ?? '/student';

  if (pathname === '/') {
    const url = request.nextUrl.clone();
    url.pathname = home;
    return redirectPreservingCookies(url, supabaseResponse);
  }

  if (role !== 'admin') {
    if (pathname.startsWith('/admin')) {
      const url = request.nextUrl.clone();
      url.pathname = home;
      return redirectPreservingCookies(url, supabaseResponse);
    }
    if (pathname.startsWith('/operator') && role !== 'operator') {
      const url = request.nextUrl.clone();
      url.pathname = home;
      return redirectPreservingCookies(url, supabaseResponse);
    }
    if (pathname.startsWith('/teacher') && role !== 'teacher') {
      const url = request.nextUrl.clone();
      url.pathname = home;
      return redirectPreservingCookies(url, supabaseResponse);
    }
    if (pathname.startsWith('/student') && role !== 'student') {
      const url = request.nextUrl.clone();
      url.pathname = home;
      return redirectPreservingCookies(url, supabaseResponse);
    }
  }

  return supabaseResponse;
}
