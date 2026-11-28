import { requirePortalUser } from '@/lib/auth/session';
import { TeacherPortalClient } from '@/components/TeacherPortalClient';

export const dynamic = 'force-dynamic';

export default async function TeacherPage() {
  const { supabase, profile } = await requirePortalUser(['teacher', 'admin']);

  const { data: sessions } = await supabase
    .from('class_sessions')
    .select('*, courses(course_code, course_name), classrooms(room_number)')
    .order('scheduled_start', { ascending: false });

  return (
    <TeacherPortalClient
      userEmail={profile.email}
      userName={profile.full_name}
      role={profile.role}
      sessions={(sessions as never) ?? []}
    />
  );
}
