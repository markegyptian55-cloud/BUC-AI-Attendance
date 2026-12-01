import { requirePortalUser } from '@/lib/auth/session';
import { OperatorPortalClient } from '@/components/OperatorPortalClient';

export const dynamic = 'force-dynamic';

export default async function OperatorPage() {
  const { supabase, user, profile } = await requirePortalUser(['operator', 'admin']);

  const [{ data: cameras }, { data: sessions }, { data: faculties }, { data: transferRequests }] =
    await Promise.all([
      supabase
        .from('camera_devices')
        .select('*, classrooms(room_number)')
        .eq('status', 'active')
        .order('location_type', { ascending: false })
        .order('device_name', { ascending: true }),
      supabase
        .from('class_sessions')
        .select('*, courses(course_code, course_name, course_name_ar), classrooms(room_number)')
        .in('status', ['scheduled', 'active'])
        .order('scheduled_start'),
      supabase.from('faculties').select('*').order('code'),
      supabase
        .from('access_disputes')
        .select('*, students(full_name, university_student_number, faculty)')
        .eq('attempted_action', 'faculty_transfer_request')
        .eq('status', 'open')
        .order('created_at', { ascending: false }),
    ]);

  return (
    <OperatorPortalClient
      userId={user.id}
      userEmail={profile.email}
      userName={profile.full_name}
      role={profile.role}
      cameras={(cameras as never) ?? []}
      sessions={(sessions as never) ?? []}
      faculties={faculties ?? []}
      initialTransferRequests={(transferRequests as never) ?? []}
    />
  );
}
