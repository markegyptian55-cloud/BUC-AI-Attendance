import { requirePortalUser } from '@/lib/auth/session';
import { AdminPortalClient } from '@/components/AdminPortalClient';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const { supabase, profile } = await requirePortalUser(['admin']);

  const [enr, stu, disp, sess, notif, logs, profs, courses, rooms, facs] = await Promise.all([
    supabase
      .from('face_enrollments')
      .select('*, students(*), face_samples(*)')
      .in('status', ['pending', 'provisional'])
      .order('created_at', { ascending: false }),
    supabase.from('students').select('*').order('created_at', { ascending: false }),
    supabase
      .from('access_disputes')
      .select('*, students(full_name, university_student_number)')
      .order('created_at', { ascending: false }),
    supabase
      .from('class_sessions')
      .select('*, courses(course_code, course_name), classrooms(room_number)')
      .order('scheduled_start', { ascending: false }),
    supabase.from('admin_notifications').select('*').order('created_at', { ascending: false }).limit(25),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(40),
    supabase.from('profiles').select('*').order('created_at', { ascending: false }),
    supabase.from('courses').select('*').order('course_code'),
    supabase.from('classrooms').select('*').order('room_number'),
    supabase.from('faculties').select('*').order('code'),
  ]);

  return (
    <AdminPortalClient
      userEmail={profile.email}
      userName={profile.full_name}
      role={profile.role}
      initialEnrollments={(enr.data as never) ?? []}
      initialStudents={stu.data ?? []}
      initialDisputes={(disp.data as never) ?? []}
      initialSessions={(sess.data as never) ?? []}
      initialNotifications={notif.data ?? []}
      initialAuditLogs={logs.data ?? []}
      initialProfiles={profs.data ?? []}
      courses={courses.data ?? []}
      classrooms={rooms.data ?? []}
      faculties={facs.data ?? []}
    />
  );
}
