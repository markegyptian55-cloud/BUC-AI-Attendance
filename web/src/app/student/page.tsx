import { requirePortalUser } from '@/lib/auth/session';
import { StudentPortalClient } from '@/components/StudentPortalClient';

export const dynamic = 'force-dynamic';

export default async function StudentPage() {
  const { supabase, user, profile } = await requirePortalUser(['student', 'admin']);

  const [{ data: student }, { data: courses }, { data: sessions }] = await Promise.all([
    supabase.from('students').select('*').eq('profile_id', user.id).maybeSingle(),
    supabase.from('courses').select('*').order('course_code'),
    supabase
      .from('class_sessions')
      .select('*, courses(course_code, course_name), classrooms(room_number, building)')
      .in('status', ['scheduled', 'active'])
      .order('scheduled_start'),
  ]);

  const [{ data: enrollments }, { data: records }, { data: disputes }] = student
    ? await Promise.all([
        supabase
          .from('course_enrollments')
          .select('*, courses(course_code, course_name), class_sessions(section_label, scheduled_start, classrooms(room_number))')
          .eq('student_id', student.id),
        supabase
          .from('attendance_records')
          .select('*, class_sessions(section_label, scheduled_start, courses(course_code, course_name))')
          .eq('student_id', student.id)
          .order('updated_at', { ascending: false }),
        supabase
          .from('access_disputes')
          .select('*')
          .eq('student_id', student.id)
          .order('created_at', { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  return (
    <StudentPortalClient
      userEmail={profile.email}
      userName={profile.full_name}
      role={profile.role}
      initialStudent={student}
      courses={courses ?? []}
      sessions={(sessions as never) ?? []}
      initialEnrollments={(enrollments as never) ?? []}
      attendanceRecords={(records as never) ?? []}
      initialDisputes={disputes ?? []}
    />
  );
}
