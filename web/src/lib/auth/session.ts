import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import type { Database } from '@/types/supabase';

export type ProfileRow = Database['public']['Tables']['profiles']['Row'];

export async function requirePortalUser(allowedRoles?: Array<Database['public']['Enums']['user_role']>) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  let { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile) {
    await supabase.rpc('ensure_user_profile');
    const retry = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    profile = retry.data;
  }

  const effectiveProfile: ProfileRow = profile ?? {
    id: user.id,
    email: user.email ?? '',
    full_name: (user.user_metadata?.full_name as string) || user.email?.split('@')[0] || 'User',
    role: 'student',
    avatar_url: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (
    allowedRoles &&
    effectiveProfile.role !== 'admin' &&
    !allowedRoles.includes(effectiveProfile.role)
  ) {
    redirect(`/${effectiveProfile.role}`);
  }

  return { supabase, user, profile: effectiveProfile };
}
