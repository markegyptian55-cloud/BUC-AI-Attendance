import { requirePortalUser } from '@/lib/auth/session';
import { OperatorPortalClient } from '@/components/OperatorPortalClient';

export const dynamic = 'force-dynamic';

export default async function OperatorPage() {
  const { supabase, user, profile } = await requirePortalUser(['operator', 'admin']);

  const [{ data: cameras }, { data: courses }, { data: sessions }] = await Promise.all([
    supabase
      .from('camera_devices')
      .select('*, classrooms(room_number)')
      .eq('status', 'active')
      .order('location_type', { ascending: false })
      .order('device_name', { ascending: true }),
    supabase.from('courses').select('*').order('course_code'),
    supabase
      .from('class_sessions')
      .select('*, courses(course_code, course_name, course_name_ar), classrooms(room_number)')
      .in('status', ['scheduled', 'active'])
      .order('scheduled_start'),
  ]);

  return (
    <OperatorPortalClient
      userId={user.id}
      userEmail={profile.email}
      userName={profile.full_name}
      role={profile.role}
      cameras={(cameras as never) ?? []}
      courses={courses ?? []}
      sessions={(sessions as never) ?? []}
    />
  );
}
