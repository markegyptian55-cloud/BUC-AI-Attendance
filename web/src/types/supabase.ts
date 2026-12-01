export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      access_disputes: {
        Row: {
          attempted_action: string
          attempted_at: string
          camera_device_id: string | null
          class_session_id: string | null
          created_at: string
          evidence: NonNullable<Json>
          id: string
          reassigned_session_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          reviewer_notes: string | null
          status: Database["public"]["Enums"]["dispute_status_enum"]
          student_id: string
          student_message: string
          system_denial_reason: string | null
        }
        ComputedFields: never
        Insert: {
          attempted_action?: string
          attempted_at?: string
          camera_device_id?: string | null
          class_session_id?: string | null
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          reassigned_session_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_notes?: string | null
          status?: Database["public"]["Enums"]["dispute_status_enum"]
          student_id: string
          student_message: string
          system_denial_reason?: string | null
        }
        Update: {
          attempted_action?: string
          attempted_at?: string
          camera_device_id?: string | null
          class_session_id?: string | null
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          reassigned_session_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_notes?: string | null
          status?: Database["public"]["Enums"]["dispute_status_enum"]
          student_id?: string
          student_message?: string
          system_denial_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_disputes_camera_device_id_fkey"
            columns: ["camera_device_id"]
            isOneToOne: false
            referencedRelation: "camera_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_disputes_class_session_id_fkey"
            columns: ["class_session_id"]
            isOneToOne: false
            referencedRelation: "class_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_disputes_reassigned_session_id_fkey"
            columns: ["reassigned_session_id"]
            isOneToOne: false
            referencedRelation: "class_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_disputes_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_disputes_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_notifications: {
        Row: {
          body: string
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: string
          is_read: boolean
          kind: string
          recipient_role: Database["public"]["Enums"]["user_role"]
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          is_read?: boolean
          kind: string
          recipient_role?: Database["public"]["Enums"]["user_role"]
          title: string
        }
        Update: {
          body?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          is_read?: boolean
          kind?: string
          recipient_role?: Database["public"]["Enums"]["user_role"]
          title?: string
        }
        Relationships: []
      }
      attendance_events: {
        Row: {
          access_granted: boolean
          camera_device_id: string
          class_session_id: string | null
          created_at: string
          denial_reason: string | null
          event_timestamp: string
          event_type: Database["public"]["Enums"]["crossing_type_enum"]
          id: string
          idempotency_key: string | null
          quality_score: number | null
          recognition_status: Database["public"]["Enums"]["recognition_status_enum"]
          review_status: Database["public"]["Enums"]["review_status_enum"]
          similarity_score: number | null
          snapshot_storage_path: string | null
          student_id: string | null
          track_id: number
        }
        ComputedFields: never
        Insert: {
          access_granted?: boolean
          camera_device_id: string
          class_session_id?: string | null
          created_at?: string
          denial_reason?: string | null
          event_timestamp?: string
          event_type?: Database["public"]["Enums"]["crossing_type_enum"]
          id?: string
          idempotency_key?: string | null
          quality_score?: number | null
          recognition_status: Database["public"]["Enums"]["recognition_status_enum"]
          review_status?: Database["public"]["Enums"]["review_status_enum"]
          similarity_score?: number | null
          snapshot_storage_path?: string | null
          student_id?: string | null
          track_id?: number
        }
        Update: {
          access_granted?: boolean
          camera_device_id?: string
          class_session_id?: string | null
          created_at?: string
          denial_reason?: string | null
          event_timestamp?: string
          event_type?: Database["public"]["Enums"]["crossing_type_enum"]
          id?: string
          idempotency_key?: string | null
          quality_score?: number | null
          recognition_status?: Database["public"]["Enums"]["recognition_status_enum"]
          review_status?: Database["public"]["Enums"]["review_status_enum"]
          similarity_score?: number | null
          snapshot_storage_path?: string | null
          student_id?: string | null
          track_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_events_camera_device_id_fkey"
            columns: ["camera_device_id"]
            isOneToOne: false
            referencedRelation: "camera_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_events_class_session_id_fkey"
            columns: ["class_session_id"]
            isOneToOne: false
            referencedRelation: "class_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_events_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_records: {
        Row: {
          calculation_version: number
          class_session_id: string
          corrected_by: string | null
          correction_reason: string | null
          first_entry_at: string | null
          id: string
          is_manually_corrected: boolean
          last_exit_at: string | null
          minutes_late: number
          points_deducted: number
          status: Database["public"]["Enums"]["attendance_status_enum"]
          student_id: string
          total_duration_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          calculation_version?: number
          class_session_id: string
          corrected_by?: string | null
          correction_reason?: string | null
          first_entry_at?: string | null
          id?: string
          is_manually_corrected?: boolean
          last_exit_at?: string | null
          minutes_late?: number
          points_deducted?: number
          status?: Database["public"]["Enums"]["attendance_status_enum"]
          student_id: string
          total_duration_minutes?: number
          updated_at?: string
        }
        Update: {
          calculation_version?: number
          class_session_id?: string
          corrected_by?: string | null
          correction_reason?: string | null
          first_entry_at?: string | null
          id?: string
          is_manually_corrected?: boolean
          last_exit_at?: string | null
          minutes_late?: number
          points_deducted?: number
          status?: Database["public"]["Enums"]["attendance_status_enum"]
          student_id?: string
          total_duration_minutes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_records_class_session_id_fkey"
            columns: ["class_session_id"]
            isOneToOne: false
            referencedRelation: "class_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_corrected_by_fkey"
            columns: ["corrected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_profile_id: string | null
          created_at: string
          details: NonNullable<Json>
          entity_id: string | null
          entity_type: string
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_profile_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type: string
          id?: string
        }
        Update: {
          action?: string
          actor_profile_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      camera_devices: {
        Row: {
          classroom_id: string | null
          created_at: string
          device_name: string
          id: string
          last_heartbeat: string | null
          location_type: string
          operator_profile_id: string | null
          status: string
          virtual_line_config: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          classroom_id?: string | null
          created_at?: string
          device_name: string
          id?: string
          last_heartbeat?: string | null
          location_type: string
          operator_profile_id?: string | null
          status?: string
          virtual_line_config?: NonNullable<Json>
        }
        Update: {
          classroom_id?: string | null
          created_at?: string
          device_name?: string
          id?: string
          last_heartbeat?: string | null
          location_type?: string
          operator_profile_id?: string | null
          status?: string
          virtual_line_config?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "camera_devices_classroom_id_fkey"
            columns: ["classroom_id"]
            isOneToOne: false
            referencedRelation: "classrooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camera_devices_operator_profile_id_fkey"
            columns: ["operator_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      class_sessions: {
        Row: {
          classroom_id: string
          course_id: string
          created_at: string
          early_entry_minutes: number
          enrolled_seat_count: number
          id: string
          late_grace_minutes: number
          lecturer_display_name: string
          lecturer_display_name_ar: string
          max_capacity: number
          schedule_days_ar: string
          schedule_days_en: string
          scheduled_end: string
          scheduled_start: string
          section_label: string
          session_date: string
          status: Database["public"]["Enums"]["session_status_enum"]
          teacher_profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          classroom_id: string
          course_id: string
          created_at?: string
          early_entry_minutes?: number
          enrolled_seat_count?: number
          id?: string
          late_grace_minutes?: number
          lecturer_display_name?: string
          lecturer_display_name_ar?: string
          max_capacity?: number
          schedule_days_ar?: string
          schedule_days_en?: string
          scheduled_end: string
          scheduled_start: string
          section_label?: string
          session_date?: string
          status?: Database["public"]["Enums"]["session_status_enum"]
          teacher_profile_id?: string | null
        }
        Update: {
          classroom_id?: string
          course_id?: string
          created_at?: string
          early_entry_minutes?: number
          enrolled_seat_count?: number
          id?: string
          late_grace_minutes?: number
          lecturer_display_name?: string
          lecturer_display_name_ar?: string
          max_capacity?: number
          schedule_days_ar?: string
          schedule_days_en?: string
          scheduled_end?: string
          scheduled_start?: string
          section_label?: string
          session_date?: string
          status?: Database["public"]["Enums"]["session_status_enum"]
          teacher_profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "class_sessions_classroom_id_fkey"
            columns: ["classroom_id"]
            isOneToOne: false
            referencedRelation: "classrooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_sessions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_sessions_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      classrooms: {
        Row: {
          building: string
          capacity: number
          created_at: string
          id: string
          room_number: string
        }
        ComputedFields: never
        Insert: {
          building?: string
          capacity?: number
          created_at?: string
          id?: string
          room_number: string
        }
        Update: {
          building?: string
          capacity?: number
          created_at?: string
          id?: string
          room_number?: string
        }
        Relationships: []
      }
      course_enrollments: {
        Row: {
          academic_term: string
          assigned_session_id: string | null
          course_id: string
          created_at: string
          id: string
          seat_number: number | null
          status: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          academic_term?: string
          assigned_session_id?: string | null
          course_id: string
          created_at?: string
          id?: string
          seat_number?: number | null
          status?: string
          student_id: string
        }
        Update: {
          academic_term?: string
          assigned_session_id?: string | null
          course_id?: string
          created_at?: string
          id?: string
          seat_number?: number | null
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_enrollments_assigned_session_id_fkey"
            columns: ["assigned_session_id"]
            isOneToOne: false
            referencedRelation: "class_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_enrollments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          academic_term: string
          academic_year: number
          course_code: string
          course_name: string
          course_name_ar: string | null
          created_at: string
          credit_hours: number
          department: string
          faculty_id: string | null
          id: string
          major_id: string | null
        }
        ComputedFields: never
        Insert: {
          academic_term?: string
          academic_year?: number
          course_code: string
          course_name: string
          course_name_ar?: string | null
          created_at?: string
          credit_hours?: number
          department?: string
          faculty_id?: string | null
          id?: string
          major_id?: string | null
        }
        Update: {
          academic_term?: string
          academic_year?: number
          course_code?: string
          course_name?: string
          course_name_ar?: string | null
          created_at?: string
          credit_hours?: number
          department?: string
          faculty_id?: string | null
          id?: string
          major_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "courses_faculty_id_fkey"
            columns: ["faculty_id"]
            isOneToOne: false
            referencedRelation: "faculties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_major_id_fkey"
            columns: ["major_id"]
            isOneToOne: false
            referencedRelation: "majors"
            referencedColumns: ["id"]
          },
        ]
      }
      face_embeddings: {
        Row: {
          created_at: string
          embedding: string
          enrollment_id: string
          id: string
          is_active: boolean
          is_representative: boolean
          model_version: string
          pose_label: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          embedding: string
          enrollment_id: string
          id?: string
          is_active?: boolean
          is_representative?: boolean
          model_version?: string
          pose_label?: string
          student_id: string
        }
        Update: {
          created_at?: string
          embedding?: string
          enrollment_id?: string
          id?: string
          is_active?: boolean
          is_representative?: boolean
          model_version?: string
          pose_label?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "face_embeddings_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "face_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "face_embeddings_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      face_enrollments: {
        Row: {
          consent_given: boolean
          consent_timestamp: string | null
          consent_version: string
          created_at: string
          id: string
          id_card_ocr_payload: NonNullable<Json>
          id_card_verified: boolean
          model_version: string
          registered_by_profile_id: string | null
          registered_by_role: Database["public"]["Enums"]["user_role"]
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["verification_status_enum"]
          student_id: string
        }
        ComputedFields: never
        Insert: {
          consent_given?: boolean
          consent_timestamp?: string | null
          consent_version?: string
          created_at?: string
          id?: string
          id_card_ocr_payload?: NonNullable<Json>
          id_card_verified?: boolean
          model_version?: string
          registered_by_profile_id?: string | null
          registered_by_role?: Database["public"]["Enums"]["user_role"]
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status_enum"]
          student_id: string
        }
        Update: {
          consent_given?: boolean
          consent_timestamp?: string | null
          consent_version?: string
          created_at?: string
          id?: string
          id_card_ocr_payload?: NonNullable<Json>
          id_card_verified?: boolean
          model_version?: string
          registered_by_profile_id?: string | null
          registered_by_role?: Database["public"]["Enums"]["user_role"]
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status_enum"]
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "face_enrollments_registered_by_profile_id_fkey"
            columns: ["registered_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "face_enrollments_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "face_enrollments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      face_samples: {
        Row: {
          blur_score: number
          created_at: string
          enrollment_id: string
          id: string
          liveness_score: number
          pose_label: string
          private_storage_path: string | null
          quality_score: number
        }
        ComputedFields: never
        Insert: {
          blur_score?: number
          created_at?: string
          enrollment_id: string
          id?: string
          liveness_score?: number
          pose_label: string
          private_storage_path?: string | null
          quality_score?: number
        }
        Update: {
          blur_score?: number
          created_at?: string
          enrollment_id?: string
          id?: string
          liveness_score?: number
          pose_label?: string
          private_storage_path?: string | null
          quality_score?: number
        }
        Relationships: [
          {
            foreignKeyName: "face_samples_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "face_enrollments"
            referencedColumns: ["id"]
          },
        ]
      }
      faculties: {
        Row: {
          code: string
          created_at: string
          credit_system_ar: string
          credit_system_en: string
          duration_years: number
          has_prep_year: boolean
          id: string
          internship_years: number
          name_ar: string
          name_en: string
          study_years: number
          total_credits: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          credit_system_ar?: string
          credit_system_en?: string
          duration_years?: number
          has_prep_year?: boolean
          id?: string
          internship_years?: number
          name_ar: string
          name_en: string
          study_years?: number
          total_credits?: number
        }
        Update: {
          code?: string
          created_at?: string
          credit_system_ar?: string
          credit_system_en?: string
          duration_years?: number
          has_prep_year?: boolean
          id?: string
          internship_years?: number
          name_ar?: string
          name_en?: string
          study_years?: number
          total_credits?: number
        }
        Relationships: []
      }
      majors: {
        Row: {
          code: string
          created_at: string
          faculty_id: string
          id: string
          name_ar: string
          name_en: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          faculty_id: string
          id?: string
          name_ar: string
          name_en: string
        }
        Update: {
          code?: string
          created_at?: string
          faculty_id?: string
          id?: string
          name_ar?: string
          name_en?: string
        }
        Relationships: [
          {
            foreignKeyName: "majors_faculty_id_fkey"
            columns: ["faculty_id"]
            isOneToOne: false
            referencedRelation: "faculties"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          role: Database["public"]["Enums"]["user_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email: string
          full_name: string
          id: string
          role?: Database["public"]["Enums"]["user_role"]
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          role?: Database["public"]["Enums"]["user_role"]
          updated_at?: string
        }
        Relationships: []
      }
      students: {
        Row: {
          academic_year: number
          attendance_points: number
          created_at: string
          denial_reason: string | null
          department: string
          email: string | null
          enrollment_status: Database["public"]["Enums"]["enrollment_status_enum"]
          faculty: string
          faculty_id: string | null
          full_name: string
          id: string
          major_id: string | null
          membership_years: number | null
          profile_id: string | null
          provisional_until: string | null
          section_group: string
          suspension_reason: string | null
          university_student_number: string
          updated_at: string
          valid_from: string | null
          valid_until: string | null
          warning_level: string
        }
        ComputedFields: never
        Insert: {
          academic_year?: number
          attendance_points?: number
          created_at?: string
          denial_reason?: string | null
          department?: string
          email?: string | null
          enrollment_status?: Database["public"]["Enums"]["enrollment_status_enum"]
          faculty?: string
          faculty_id?: string | null
          full_name: string
          id?: string
          major_id?: string | null
          membership_years?: number | null
          profile_id?: string | null
          provisional_until?: string | null
          section_group?: string
          suspension_reason?: string | null
          university_student_number: string
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
          warning_level?: string
        }
        Update: {
          academic_year?: number
          attendance_points?: number
          created_at?: string
          denial_reason?: string | null
          department?: string
          email?: string | null
          enrollment_status?: Database["public"]["Enums"]["enrollment_status_enum"]
          faculty?: string
          faculty_id?: string | null
          full_name?: string
          id?: string
          major_id?: string | null
          membership_years?: number | null
          profile_id?: string | null
          provisional_until?: string | null
          section_group?: string
          suspension_reason?: string | null
          university_student_number?: string
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
          warning_level?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_faculty_id_fkey"
            columns: ["faculty_id"]
            isOneToOne: false
            referencedRelation: "faculties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_major_id_fkey"
            columns: ["major_id"]
            isOneToOne: false
            referencedRelation: "majors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      teaching_assignments: {
        Row: {
          academic_term: string
          course_id: string
          created_at: string
          id: string
          teacher_profile_id: string
        }
        ComputedFields: never
        Insert: {
          academic_term?: string
          course_id: string
          created_at?: string
          id?: string
          teacher_profile_id: string
        }
        Update: {
          academic_term?: string
          course_id?: string
          created_at?: string
          id?: string
          teacher_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teaching_assignments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teaching_assignments_teacher_profile_id_fkey"
            columns: ["teacher_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_review_enrollment: {
        Args: {
          p_decision: string
          p_enrollment_id: string
          p_reason?: string
          p_validity_years?: number
        }
        Returns: Json
      }
      admin_set_student_suspension: {
        Args: { p_reason?: string; p_student_id: string; p_suspended: boolean }
        Returns: Json
      }
      admin_set_student_validity: {
        Args: { p_student_id: string; p_validity_years?: number }
        Returns: Json
      }
      delete_student_biometrics: {
        Args: { p_student_id?: string }
        Returns: Json
      }
      ensure_user_profile: {
        Args: {
          p_avatar_url?: string
          p_full_name?: string
          p_university_student_number?: string
        }
        Returns: Json
      }
      get_operator_offline_pack: {
        Args: { p_model_version?: string }
        Returns: Json
      }
      match_and_record_crossing: {
        Args: {
          p_camera_device_id: string
          p_event_timestamp?: string
          p_event_type?: Database["public"]["Enums"]["crossing_type_enum"]
          p_idempotency_key?: string
          p_matched_student_id?: string
          p_model_version?: string
          p_offline_similarity?: number
          p_pose_hint?: string
          p_quality_score?: number
          p_query_embedding?: string
          p_track_id?: number
        }
        Returns: Json
      }
      operator_provisional_register: {
        Args: {
          p_academic_year?: number
          p_course_ids?: string[]
          p_department?: string
          p_email?: string
          p_embeddings?: Json
          p_faculty?: string
          p_faculty_id?: string
          p_full_name: string
          p_id_card_ocr_payload?: Json
          p_model_version?: string
          p_provisional_hours?: number
          p_samples?: Json
          p_section_group?: string
          p_university_student_number: string
        }
        Returns: Json
      }
      review_access_dispute: {
        Args: {
          p_dispute_id: string
          p_excuse_session?: boolean
          p_reassign_session_id?: string
          p_resolution: string
          p_reviewer_notes?: string
        }
        Returns: Json
      }
      save_student_biometrics: {
        Args: {
          p_consent_given: boolean
          p_embeddings?: Json
          p_model_version?: string
          p_samples?: Json
          p_student_id: string
        }
        Returns: Json
      }
      staff_transfer_student_faculty: {
        Args: {
          p_academic_year?: number
          p_dispute_id?: string
          p_notes?: string
          p_student_id: string
          p_target_faculty_id: string
          p_target_major_id?: string
        }
        Returns: Json
      }
      student_enroll_course_smart: {
        Args: {
          p_academic_term?: string
          p_course_id: string
          p_preferred_session_id?: string
          p_student_id: string
        }
        Returns: Json
      }
      student_request_faculty_transfer: {
        Args: {
          p_reason: string
          p_student_id: string
          p_target_faculty_id: string
        }
        Returns: Json
      }
      student_set_major: {
        Args: {
          p_academic_year?: number
          p_major_id: string
          p_student_id: string
        }
        Returns: Json
      }
      teacher_finalize_absences: {
        Args: { p_class_session_id: string }
        Returns: Json
      }
      teacher_override_attendance: {
        Args: {
          p_class_session_id: string
          p_correction_reason: string
          p_new_status: Database["public"]["Enums"]["attendance_status_enum"]
          p_points_deducted?: number
          p_student_id: string
        }
        Returns: Json
      }
      teacher_review_uncertain_event: {
        Args: { p_decision: string; p_event_id: string }
        Returns: Json
      }
    }
    Enums: {
      attendance_status_enum:
        | "present"
        | "late"
        | "early_departure"
        | "absent"
        | "excused"
      crossing_type_enum: "entry" | "exit"
      dispute_status_enum:
        | "open"
        | "confirmed_student_right"
        | "confirmed_system_correct"
      enrollment_status_enum:
        | "unregistered"
        | "provisional"
        | "pending"
        | "approved"
        | "rejected"
        | "suspended"
      recognition_status_enum: "recognized" | "uncertain" | "unknown"
      review_status_enum:
        | "auto_accepted"
        | "flagged"
        | "manual_approved"
        | "manual_rejected"
      session_status_enum: "scheduled" | "active" | "completed" | "cancelled"
      user_role: "student" | "teacher" | "operator" | "admin"
      verification_status_enum:
        | "pending"
        | "provisional"
        | "approved"
        | "rejected"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      attendance_status_enum: [
        "present",
        "late",
        "early_departure",
        "absent",
        "excused",
      ],
      crossing_type_enum: ["entry", "exit"],
      dispute_status_enum: [
        "open",
        "confirmed_student_right",
        "confirmed_system_correct",
      ],
      enrollment_status_enum: [
        "unregistered",
        "provisional",
        "pending",
        "approved",
        "rejected",
        "suspended",
      ],
      recognition_status_enum: ["recognized", "uncertain", "unknown"],
      review_status_enum: [
        "auto_accepted",
        "flagged",
        "manual_approved",
        "manual_rejected",
      ],
      session_status_enum: ["scheduled", "active", "completed", "cancelled"],
      user_role: ["student", "teacher", "operator", "admin"],
      verification_status_enum: [
        "pending",
        "provisional",
        "approved",
        "rejected",
      ],
    },
  },
} as const
