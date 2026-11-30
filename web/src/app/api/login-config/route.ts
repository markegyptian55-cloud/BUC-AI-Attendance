import { NextResponse } from 'next/server';
import type { CampusRole } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

interface DemoAccountEntry {
  role: CampusRole;
  email: string;
  password: string;
}

const VALID_ROLES = new Set<CampusRole>(['student', 'teacher', 'operator', 'admin']);

function parseDemoAccounts(): DemoAccountEntry[] {
  if (process.env.DEMO_SANDBOX_ENABLED !== 'true') {
    return [];
  }
  const raw = process.env.DEMO_SANDBOX_ACCOUNTS;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DemoAccountEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.role === 'string' &&
        VALID_ROLES.has(item.role as CampusRole) &&
        typeof item.email === 'string' &&
        typeof item.password === 'string'
    );
  } catch {
    return [];
  }
}

async function fetchGoogleProviderEnabled(): Promise<boolean> {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!baseUrl || !anonKey) return false;
  try {
    const res = await fetch(`${baseUrl}/auth/v1/settings`, {
      headers: { apikey: anonKey },
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { external?: Record<string, boolean> };
    return Boolean(data.external?.google);
  } catch {
    return false;
  }
}

/**
 * Exposes safe login-page runtime capabilities (Google provider status and optional
 * server-configured sandbox test accounts) without hardcoding credentials in client JS.
 */
export async function GET() {
  const [googleEnabled, demoAccounts] = await Promise.all([
    fetchGoogleProviderEnabled(),
    Promise.resolve(parseDemoAccounts()),
  ]);

  return NextResponse.json(
    {
      googleEnabled,
      demoSandboxEnabled: demoAccounts.length > 0,
      demoAccounts,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
