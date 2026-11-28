import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import type { Database } from '@/types/supabase';

const ROLE_HOME: Record<Database['public']['Enums']['user_role'], string> = {
  student: '/student',
  teacher: '/teacher',
  operator: '/operator',
  admin: '/admin',
};

export default async function HomePage() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  const role = profile?.role ?? 'student';
  redirect(ROLE_HOME[role] ?? '/student');
}
