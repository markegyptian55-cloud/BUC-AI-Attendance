export type Lang = 'en' | 'ar';
export type CampusRole = 'student' | 'teacher' | 'operator' | 'admin';

export interface RoleDetailSpec {
  id: CampusRole;
  portalPath: string;
  en: {
    name: string;
    shortTag: string;
    summary: string;
    mission: string;
    capabilities: string[];
    permissions: string[];
    emailHint: string;
  };
  ar: {
    name: string;
    shortTag: string;
    summary: string;
    mission: string;
    capabilities: string[];
    permissions: string[];
    emailHint: string;
  };
}

export const ROLE_CATALOG: readonly RoleDetailSpec[] = [
  {
    id: 'student',
    portalPath: '/student',
    en: {
      name: 'Student',
      shortTag: 'Academic Self-Service',
      summary: 'Personal attendance pass, biometric setup, smart section booking, and fairness tracking.',
      mission:
        'Manage your digital campus pass, enroll your 5-angle facial profile, register courses into available 60-seat halls, track your 100-point fairness score, and submit review disputes if blocked.',
      capabilities: [
        'Enroll 5 facial angles directly on your device with Egypt Law 151/2020 biometric consent',
        'Book lectures with the 60-seat Smart Auto-Allocator (auto-reroutes cleanly if a room fills up)',
        'View real-time entry/exit timestamps, lecture duration, deductions, and warning tier status',
        'Submit gate or schedule access disputes with instant human-review tracking',
      ],
      permissions: [
        'Self-registration & personal profile creation allowed (defaults strictly to Student role)',
        'Can erase personal biometric vectors and samples at any time',
        'Zero access to other students’ biometrics, operator scanners, or administrative overrides',
      ],
      emailHint: 'student@buc.edu.eg',
    },
    ar: {
      name: 'طالب جامعي',
      shortTag: 'الخدمة الذاتية للطلاب',
      summary: 'بطاقة الدخول الجامعية، تسجيل بصمة الوجه، حجز السيكشن الذكي، ومتابعة نقاط الانضباط.',
      mission:
        'أدر بطاقتك الرقمية داخل الحرم، وسجّل بصمة وجهك من 5 زوايا على جهازك، واحجز محاضراتك في القاعات المتاحة بسعة 60 مقعدًا، وتابع رصيدك من 100 نقطة، وقدّم التماسًا بشريًا إذا واجهتك مشكلة دخول.',
      capabilities: [
        'تسجيل 5 زوايا للوجه محليًا على جهازك بعد الموافقة الرقمية وفق قانون حماية البيانات 151 لسنة 2020',
        'التسجيل في المقررات عبر الموزع الذكي بسعة 60 مقعدًا مع التحويل التلقائي للسيكشن البديل عند الاكتمال',
        'متابعة أوقات الدخول والخروج ومدة المحاضرة والخصومات ومستوى الإنذار لحظيًا',
        'تقديم اعتراض أو طلب مراجعة في حالة المنع من البوابة أو خطأ توزيع القاعة',
      ],
      permissions: [
        'متاح إنشاء حساب طالب جديد ذاتيًا (يُمنح دور الطالب فقط للحماية)',
        'حق مسح بصمتك الرقمية وصور التسجيل بالكامل في أي وقت',
        'لا توجد صلاحية للاطلاع على بيانات الطلاب الآخرين أو استخدام ماسح البوابة أو تعديل سجلات الحضور',
      ],
      emailHint: 'student@buc.edu.eg',
    },
  },
  {
    id: 'teacher',
    portalPath: '/teacher',
    en: {
      name: 'Lecturer / Teacher',
      shortTag: 'Live Lecture Audit',
      summary: 'Real-time classroom attendance roster, flagged match audit, overrides, and verified exports.',
      mission:
        'Monitor students crossing classroom doors live during lectures, review uncertain facial matches, handle schedule disputes, finalize post-lecture absences, and export official CSV reports.',
      capabilities: [
        'Watch live classroom door crossings update instantaneously as students enter and exit',
        'Verify or dismiss uncertain recognition crossings queued below the confidence margin',
        'Override individual statuses (Present, Excused, Late, Absent) with mandatory audit notes',
        'Run post-lecture absence finalization (-10 pts) and download verified UTF-8 CSV sheets',
      ],
      permissions: [
        'Scoped strictly to lecture attendance logs, flagged crossings, and course disputes',
        'Cannot inspect student private enrollment photos or modify platform roles',
        'Every manual status adjustment writes an immutable audit log entry',
      ],
      emailHint: 'lecturer@buc.edu.eg',
    },
    ar: {
      name: 'دكتور / محاضر',
      shortTag: 'متابعة المحاضرات المباشرة',
      summary: 'كشف حضور المدرج لحظيًا، مراجعة الحالات غير المؤكدة، التعديل اليدوي، وتصدير التقارير.',
      mission:
        'تابع دخول وخروج الطلاب من باب المدرج أثناء المحاضرة بشكل مباشر، وراجع حالات التطابق المشكوك فيها، وبتّ في اعتراضات الحضور، واعتمد الغياب النهائي مع تصدير الكشف الرسمي.',
      capabilities: [
        'متابعة عبور الطلاب لباب القاعة لحظة بلحظة مع تحديث مباشر للكشف',
        'اعتماد أو رفض حالات العبور المشتبه بها قبل تثبيتها في السجل النهائي',
        'تعديل حالة أي طالب إلى حاضر أو بعذر أو متأخر أو غائب مع تسجيل سبب التعديل',
        'اعتماد غياب غير الحاضرين بعد المحاضرة وتصدير كشف الحضور الرسمي بصيغة CSV',
      ],
      permissions: [
        'صلاحية محصورة في كشوف حضور المحاضرات وحالات العبور والاعتراضات المرتبطة بها',
        'لا يمكن الاطلاع على صور تسجيل الطلاب الخاصة أو تغيير صلاحيات المستخدمين',
        'كل تعديل يدوي في الحضور يُسجّل تلقائيًا في سجل التدقيق غير القابل للتعديل',
      ],
      emailHint: 'lecturer@buc.edu.eg',
    },
  },
  {
    id: 'operator',
    portalPath: '/operator',
    en: {
      name: 'Gate Operator (Cameraman)',
      shortTag: 'Edge AI Gate & Door Scanner',
      summary: 'In-browser offline/online gate scanning, line-crossing tracking, and 24-hour student onboarding.',
      mission:
        'Operate university main gates and classroom doorway cameras directly in the browser using lightweight offline Edge AI models, spot blocked entries clearly, and grant provisional 24-hour onboarding via ID scan.',
      capabilities: [
        'Run in-browser SCRFD + MobileFaceNet + optional YOLO11n ByteTrack line crossing without GPU servers',
        'Operate seamlessly during internet outages using the encrypted IndexedDB roster vault and outbox sync',
        'Display instant Access Granted or explicit Access Denied explanations on gate screens',
        'Register arriving students by scanning their ID card, voice dictation, and 3 face poses for 24h provisional entry',
      ],
      permissions: [
        'Authorized to run live recognition checks and create provisional 24h gate passes pending Admin confirmation',
        'Zero client-side read of raw student passwords or Admin disciplinary panels',
        'Cannot approve permanent enrollments, change staff roles, or wipe university schedules',
      ],
      emailHint: 'operator@buc.edu.eg',
    },
    ar: {
      name: 'مسؤول البوابة والكاميرا',
      shortTag: 'ماسح البوابة بالذكاء البصري',
      summary: 'تشغيل كاميرا البوابة والمدرج في المتصفح حتى بدون إنترنت مع التسجيل المؤقت للطلاب الجدد.',
      mission:
        'شغّل كاميرات بوابات الجامعة ومداخل القاعات مباشرة من الموبايل أو اللابتوب عبر نماذج خفيفة داخل المتصفح، واعرض سبب المنع أو السماح فورًا، وسجّل الطالب الجديد بالكارنيه لدخول مؤقت لمدة 24 ساعة.',
      capabilities: [
        'كشف الوجوه وتتبع خط العبور على المتصفح مباشرة بدون الحاجة لخوادم خارجية أو اتصال دائم',
        'العمل المستمر عند انقطاع الإنترنت عبر الخزنة المحلية المشفرة ثم المزامنة فور عودة الشبكة',
        'عرض نتيجة الفحص فورًا بالسماح أو المنع مع توضيح السبب الكامل على الشاشة',
        'تسجيل طالب جديد عبر تصوير الكارنيه والإملاء الصوتي والتقاط 3 زوايا للوجه مع إشعار الإدارة',
      ],
      permissions: [
        'مصرّح له بتشغيل المسح الحي وإصدار تصريح دخول مؤقت لمدة 24 ساعة بانتظار تأكيد الإدارة',
        'لا يمكنه الاعتماد الدائم للطلاب أو رفع حالات الفصل أو تغيير أدوار الحسابات',
        'لا يتم حفظ أي فيديو للمراقبة في الذاكرة بعد تحليل الإطار لحظيًا',
      ],
      emailHint: 'operator@buc.edu.eg',
    },
  },
  {
    id: 'admin',
    portalPath: '/admin',
    en: {
      name: 'Campus Admin',
      shortTag: 'Governance & Final Approval',
      summary: 'Biometric photo confirmation, gate suspensions, dispute escalation, scheduling, and RBAC control.',
      mission:
        'Govern campus security and fairness: inspect private enrollment photos submitted at the gate or portal before permanent approval, manage disciplinary blocks with clear reasons, add 60-seat lecture sessions, and assign staff roles.',
      capabilities: [
        'Inspect 60-second signed private enrollment samples and permanently approve or reject 24h provisional entries',
        'Activate or lift campus entry suspensions with mandatory human-readable gate denial reasons',
        'Resolve escalated access disputes and optionally reassign students into open lecture sections',
        'Open new 60-seat classroom slots, manage RBAC user roles, and inspect immutable audit trails',
      ],
      permissions: [
        'Full access across approvals, suspensions, schedule allocation, disputes, RBAC governance, and audit logs',
        'Admin role grants cannot be self-assigned from public signup pages',
        'Protected by strict row-level security and column-lock triggers in Postgres',
      ],
      emailHint: 'admin@buc.edu.eg',
    },
    ar: {
      name: 'إدارة الحرم / الأدمن',
      shortTag: 'الاعتماد والحوكمة الشاملة',
      summary: 'مراجعة صور التسجيل واعتمادها نهائيًا، قرارات الفصل، حل الاعتراضات، الجداول والصلاحيات.',
      mission:
        'تولَّ الإشراف الكامل على أمن وعدالة المنصة: راجع الصور الخاصة للطلاب المسجلين من البوابة أو الطالب لاعتمادهم أو رفضهم لليوم التالي، وأصدر قرارات الإيقاف بأسباب واضحة، وأدر القاعات بسعة 60 مقعدًا وصلاحيات الموظفين.',
      capabilities: [
        'فحص صور التسجيل الخاصة عبر روابط مؤقتة لمدة 60 ثانية واعتماد أو رفض التسجيل المؤقت نهائيًا',
        'تفعيل أو رفع إيقاف الدخول مع إلزامية كتابة سبب المنع ليظهر للطالب على البوابة',
        'البت في الشكاوى والاعتراضات مع إمكانية نقل الطالب إلى سيكشن متاح وإزالة الخصم',
        'فتح مواعيد محاضرات جديدة بسعة 60 مقعدًا وتعديل أدوار المستخدمين ومتابعة سجل التدقيق',
      ],
      permissions: [
        'صلاحية كاملة على الاعتمادات والإيقافات والشكاوى وجداول القاعات وتوزيع الصلاحيات وسجل التدقيق',
        'لا يمكن لأي مستخدم ترقية نفسه لدور الإدارة عبر التسجيل العام',
        'جميع العمليات الحساسة محمية بقواعد عزل البيانات ومؤرخة في سجل التدقيق',
      ],
      emailHint: 'admin@buc.edu.eg',
    },
  },
] as const;

const enDict = {
  brandTitle: 'BUC Smart Campus',
  brandSubtitle: 'Edge Vision & Access Control Platform',
  footerInstitutional: 'Badr University in Cairo · Smart Gate & 60-Seat Attendance Architecture',
  footerPrivacyBadge: 'Egypt Law No. 151/2020 Compliant Biometrics',

  // Navigation & Banners
  navStudent: 'Student Portal',
  navEnroll: 'Face Enrollment',
  navTeacher: 'Lecturer Console',
  navOperator: 'Gate & Door Scanner',
  navAdmin: 'Administration',
  signOut: 'Sign Out',
  offlineMode: 'Offline Gate Mode',
  onlineSynced: 'Online Synced',
  syncNow: 'Sync Outbox',
  modelsCached: 'Edge AI Cached (15.4 MB)',
  modelsCaching: 'Caching Edge AI...',
  roleBadgeStudent: 'Student',
  roleBadgeTeacher: 'Lecturer',
  roleBadgeOperator: 'Gate Operator',
  roleBadgeAdmin: 'Admin',

  // Login & Role-First Onboarding
  loginBadge: 'Browser Edge Vision · Works Online & Offline',
  loginTitle: 'Choose Your Campus Role to Sign In',
  loginSubtitle: 'Select your role first to view its workflow, capabilities, and permissions before entering your credentials.',
  step1ChooseRole: 'Step 1 · Select Your Role',
  step2SignIn: 'Step 2 · Account Sign In',
  selectedRoleLabel: 'Active Role',
  roleMissionHeading: 'What This Role Does',
  roleCapabilitiesHeading: 'Key Capabilities & Workflow',
  rolePermissionsHeading: 'Permissions & Boundaries',
  pillarEdgeTitle: 'Offline-Ready Gate AI',
  pillarEdgeDesc: '15.4 MB ONNX models run directly inside mobile & desktop browsers without GPU servers.',
  pillarAllocatorTitle: '60-Seat Smart Allocator',
  pillarAllocatorDesc: 'Automatically prevents hall overcrowding and routes extra students to open sections.',
  pillarLadderTitle: '100-Point Fairness Ladder',
  pillarLadderDesc: '15m early open, 10m grace period, progressive late score, and transparent warning tiers.',
  pillarDisputeTitle: 'Human-in-the-Loop Fairness',
  pillarDisputeDesc: 'Provisional 24h entry + Admin review + student appeal workflow so no one is locked out unfairly.',
  signInBtn: 'Sign In',
  createAccountBtn: 'Create Student Account',
  staffProvisionNote: 'Lecturer, Gate Operator, and Admin accounts are issued by Campus Administration.',
  continueGoogle: 'Continue with Google Account',
  googleNotConfigured: 'Google sign-in is disabled in Supabase Auth settings. Use University Email & Password below or create a student account with your Gmail.',
  orUseEmail: 'OR SIGN IN WITH EMAIL',
  fullNameLabel: 'Full Legal Name (As on University ID)',
  fullNamePlaceholder: 'e.g. Mohamed Mostafa Elbasyouni',
  studentIdLabel: 'University Student ID # (Links Gate Pre-Registration)',
  studentIdPlaceholder: 'e.g. 202300145',
  emailLabel: 'University Email',
  passwordLabel: 'Password',
  signingInBusy: 'Signing in...',
  creatingBusy: 'Creating account...',
  signupConfirmSent: 'Account created! Check your email inbox (or spam) to confirm your address before signing in.',
  roleMismatchPrefix: 'Role mismatch: This email belongs to the',
  roleMismatchMiddle: 'role, not the selected',
  roleMismatchButton: 'Switch Role & Enter Portal',
  sandboxBoxTitle: 'For Testing Only — Quick Role Accounts',
  sandboxBoxSubtitle: 'Click any test role below to auto-fill credentials and inspect that portal immediately.',
  sandboxFillBtn: 'Auto-Fill Credentials',
  sandboxFillLoginBtn: 'Fill & Sign In',
  sandboxHideHint: 'Temporary testing panel (can be disabled via server configuration before commercial launch).',
  authErrInvalidCreds: 'Invalid email or password. Double-check credentials or try a test account below.',
  authErrUnconfirmed: 'Email confirmation is still pending. Please confirm via the link sent to your inbox.',
  authErrGeneric: 'Authentication failed. Please try again.',

  // Student Portal
  stuCompleteTitle: 'Complete University Student Profile',
  stuCompleteDesc: 'Link your university ID number to unlock 5-angle biometric enrollment and course section allocation.',
  stuUniNumPh: 'University Student ID (e.g. 202300145)',
  stuFullNamePh: 'Full Legal Name',
  stuDeptPh: 'Department',
  stuYearPrefix: 'Academic Year',
  stuSaveRecord: 'Save Student Record',
  stuAccessDenied: 'Campus Access Denied',
  stuReasonPrefix: 'Reason:',
  stuContactAffairs: 'Contact Student Affairs.',
  stuIdentityLabel: 'Student Identity',
  stuIdPrefix: 'ID #',
  stuEnrollPoses: 'Enroll Face Poses',
  stuManageBio: 'Manage Biometrics',
  stuLedgerTitle: '100-Point Attendance Ledger',
  stuPointsUnit: '/ 100 pts',
  stuWarningPrefix: 'WARNING TIER:',
  stuTimingTitle: 'Timing Rules (BUC Standard)',
  stuRule1: 'Lecture doors open 15 mins before start',
  stuRule2: 'Grace period: first 10 mins (0 deduction)',
  stuRule3: 'After +10 mins: graded penalty (-2 to -8 pts)',
  stuRule4: 'Full absence: -10 pts (Yellow <= 90, Red <= 70, Black <= 50)',
  stuCoursesTitle: 'Smart 60-Seat Course Registration & Alternate Routing',
  stuCoursesDesc: 'Select your course and preferred time slot. If 60/60 seats are full, the allocator assigns the next open section cleanly.',
  stuAutoSlotOption: 'Auto-assign earliest open slot (<60 seats)',
  stuSeatsWord: 'seats',
  stuEnrollBtn: 'Enroll in Course',
  stuAssignedFallback: 'Assigned',
  stuRoomPrefix: 'Room:',
  stuTbd: 'TBD',
  stuEnrolledClean: 'Enrolled cleanly in',
  stuReroutedMsg: 'Preferred section hit 60/60 capacity — Smart Allocator assigned you to',
  stuHistoryTitle: 'Attendance & Lecture Duration History',
  stuColCourse: 'Course / Section',
  stuColStatus: 'Status',
  stuColEntryExit: 'Entry / Exit',
  stuColDuration: 'Duration',
  stuColLateDed: 'Late / Deduction',
  stuColNotes: 'Notes',
  stuMinSuffix: 'min',
  stuPtsWord: 'pts',
  stuAutoVision: 'Auto Vision',
  stuNoLogsYet: 'No attendance logs recorded yet.',
  stuDisputeTitle: 'Report Gate / Schedule Access Dispute (Human Review)',
  stuDisputeDesc: 'Denied entry due to a 60/60 full section or roster glitch? Submit evidence for staff or admin review.',
  stuDisputeGeneral: 'General / Main Gate Issue',
  stuReasonRoomFull: 'Room Full (60/60)',
  stuReasonWrongSec: 'Wrong Section Assignment',
  stuReasonRecogMismatch: 'Recognition / Lateness Mismatch',
  stuDisputePh: 'Explain what happened...',
  stuSubmitBtn: 'Submit',
  stuStaffNotePrefix: 'Staff note:',

  // Student Biometric Enrollment & Camera
  enrollBackBtn: 'Back to Student Portal',
  eraseBiometrics: 'Erase My Biometric Data (Law 151/2020)',
  enrollHeading: 'Guided 5-Pose Biometric Enrollment',
  enrollSubheading: 'Runs entirely on your device using InsightFace SCRFD-500M & MobileFaceNet. Only unit vectors are matched at campus gates.',
  enrollNeedProfile: 'Please create or link your University Student record on the Student Portal first.',
  enrollSuspendedPrefix: 'Account suspended:',
  enrollSuspendedFallback: 'Contact Student Affairs before updating biometrics.',
  enrollUploadingBanner: 'Uploading private biometric samples & saving 512-d embeddings...',
  enrollSuccessBanner: 'Submitted 5 pose vectors successfully! Administration has been notified for identity approval.',
  enrollErasedBanner: 'Biometric vectors & private images completely erased (Egypt PDP Law No. 151/2020).',
  enrollConsentBold: 'Egypt Personal Data Protection Law No. 151/2020 Consent:',
  enrollConsentBody: 'I voluntarily consent to generating 512-dimensional facial embeddings solely for BUC campus gate access and classroom attendance. No classroom video or photos are persisted, and I may erase my biometrics anytime.',
  enrollConsentPrompt: 'Check the biometric consent box above to activate camera pose capture.',
  camInitializing: 'Initializing Edge AI camera...',
  camReady: 'Camera ready — align your face inside the oval.',
  camBlockedFallback: 'Camera permission blocked or unavailable — use Photo Upload below.',
  camResetPoses: 'Reset Poses',
  camStepLabel: 'Step',
  camCaptureBtn: 'Capture Angle:',
  camAnalyzing: 'Analyzing ONNX Frame...',
  camUploadBtn: 'Upload Photo',
  camCapturedMsg: 'Captured pose with quality score:',
  poseCenterLabel: 'Center',
  poseLeftLabel: 'Left',
  poseRightLabel: 'Right',
  poseUpLabel: 'Up',
  poseDownLabel: 'Down',
  posePromptCenter: 'Look straight into the camera',
  posePromptLeft: 'Turn your face slightly LEFT',
  posePromptRight: 'Turn your face slightly RIGHT',
  posePromptUp: 'Tilt chin slightly UP',
  posePromptDown: 'Tilt chin slightly DOWN',

  // Teacher Portal
  tchTitle: 'Live Lecture Attendance & Audit Console',
  tchSubtitle: 'Realtime updates via Supabase Postgres CDC as students pass lecture doors.',
  exportCsv: 'Export Verified CSV',
  tchFinalizeBtn: 'Finalize Absences (-10 pts)',
  tchUncertainTitle: 'Uncertain Match Audit Queue',
  tchFlaggedWord: 'flagged crossings',
  tchSimilarityPrefix: 'Similarity:',
  tchApprovePresent: 'Approve Present',
  tchDismiss: 'Dismiss',
  tchLedgerTitle: 'Session Attendance Ledger',
  tchStudentsRecorded: 'students recorded',
  tchOverridePresentOpt: 'Present (0 deduction)',
  tchOverrideExcusedOpt: 'Excused (0 deduction)',
  tchOverrideLateOpt: 'Late',
  tchOverrideAbsentOpt: 'Absent (-10 pts)',
  tchOverrideReasonPh: 'Mandatory audit override reason...',
  tchSaveOverride: 'Save Override',
  tchCancel: 'Cancel',
  tchColStudent: 'Student',
  tchColLate: 'Late',
  tchColLadder: 'Ladder Score',
  tchColAction: 'Action',
  tchWaitingStudents: 'Waiting for students to cross the classroom doorway...',
  tchAutoEdgeAi: 'Auto Edge AI',
  tchOverrideLink: 'Override',
  tchDisputesTitle: 'Open Access Disputes Requiring Human Review',
  confirmRight: 'Confirm Student Right (Approve & Excuse)',
  confirmSystem: 'Confirm System Correct',
  tchOverrideCommitted: 'Attendance override committed cleanly.',
  tchFinalizedMsgPrefix: 'Session finalized. Marked absent:',
  tchVerifiedCrossing: 'Verified crossing and marked student present.',
  tchDismissedCrossing: 'Dismissed uncertain stranger crossing.',

  // Operator Portal
  gateMode: 'Campus Main Gate',
  classroomMode: 'Lecture Hall Door',
  registerNewStudent: 'Register New Student (ID Card)',
  opOfflineSimOn: 'Offline Sim: ON',
  opOfflineSimOff: 'Offline Sim: OFF',
  opPackNotCached: 'Vault Not Cached Yet',
  opPackLoadedPrefix: 'AES-GCM Vault:',
  opPackStudentsSuffix: 'students',
  opSyncedPrefix: 'Synced queued crossings:',
  opActiveWindowPrefix: 'Active Hall Window:',
  opOpensPrefix: 'Opens',
  opEarlySuffix: 'm early',
  opGracePrefix: 'Grace',
  opAccessGranted: 'ACCESS GRANTED',
  opAccessDenied: 'ACCESS DENIED',
  opOfflineVaultTag: 'OFFLINE VAULT',
  opMatchSuffix: 'match',
  opSessionStatusPrefix: 'Session Status:',
  opOnTimeGrace: 'On Time / Grace Period, 0 deduction',
  reportDispute: 'Report Access Issue',
  opRegTitle: 'Gate Provisional Registration (ID Card + Voice + 3 Face Poses)',
  opRegDesc: 'Grants immediate 24-hour entry & notifies Administration to confirm or reject before tomorrow.',
  opCloseReg: 'Close Registration',
  testGateNow: 'Run Gate Check Now',
  scanIdCard: 'Scan ID Card (OCR/Barcode)',
  voiceDictate: 'Voice Dictate (AR/EN)',
  opRegIdPh: 'University Student ID #',
  opRegNamePh: 'Student Full Name',
  opRegEmailPh: 'Email (optional)',
  opRegDeptPh: 'Department',
  opAssignCoursesLabel: 'Assign Registered Courses (60-Seat Auto-Allocator):',
  opRegisteringBusy: 'Registering Student...',
  submitProvisional: 'Grant 24h Entry & Notify Admin',
  opScanEntryBtn: 'Scan Entry Now',
  opScanExitBtn: 'Scan Exit Now',
  opAutoScanOn: 'Auto-Scan: ON',
  opAutoScanOff: 'Auto-Scan: OFF',
  opBodyTrackBtn: 'Body Line Tracker (+10 MB)',
  opUploadFrameBtn: 'Upload Test Frame',
  opLineTip: 'Tip: Click anywhere vertically on the video preview to move the virtual entry/exit crossing threshold line.',
  opRecentFeedTitle: 'Recent Gate & Door Activity',
  opWaitingFirstScan: 'Waiting for first student detection...',
  opUnknownVisitor: 'Unknown Visitor',
  opAllowedBadge: 'ALLOWED',
  opDeniedBadge: 'DENIED',
  opCamReady: 'Live Camera Ready',
  opCamUnavailable: 'Camera unavailable — upload frame below to scan',
  opCamInit: 'Initializing scanner camera...',

  // Admin Portal
  admNotifTitle: 'Actionable Notifications',
  admMarkAllRead: 'Mark All Read',
  admTabApprovals: 'Approvals & Provisional',
  admTabStudents: 'Students & Suspensions',
  admTabDisputes: 'Human Dispute Review',
  admTabSchedules: 'Rooms & 60-Seat Slots',
  admTabRoles: 'Access Roles',
  admTabAudit: 'Audit Logs',
  admNoPendingApprovals: 'No pending or provisional biometric registrations require review right now.',
  admGateProvBadge: 'GATE PROVISIONAL 24H',
  admPosesWord: 'Poses:',
  admModelWord: 'Model:',
  admIdVerifiedWord: 'ID Verified:',
  admYes: 'Yes',
  admSelfSubmitted: 'Self-Submitted',
  admInspectPhotos: 'Inspect Private Photos (60s Signed URL)',
  admApproveBtn: 'Approve Student Permanently',
  admRejectPh: 'Mandatory rejection reason (shown at campus gate tomorrow)...',
  admRejectBtn: 'Reject',
  admSearchStudentPh: 'Search student by name or university ID #...',
  admBlockReasonPrefix: 'Active Block Reason:',
  admSuspReasonPh: 'Suspension reason shown at gate...',
  admLiftSuspBtn: 'Lift Suspension',
  admSuspendBtn: 'Suspend Entry',
  admWipeBtn: 'Wipe',
  admNoDisputes: 'No disputes submitted yet.',
  admSysReasonPrefix: 'System Reason:',
  admComplaintPrefix: 'Complaint:',
  admKeepSectionOpt: 'Keep current section',
  admMoveToPrefix: 'Move to',
  admCreateSlotTitle: 'Create Lecture Slot (60-Seat Allocator Pool)',
  admSectionPh: 'Section Label',
  admOpenSlotBtn: 'Open 2h Slot Now',
  admCapPrefix: 'cap',
  admRoleGovTitle: 'Account Role Governance (Least-Privilege RBAC)',
  admColTime: 'Timestamp',
  admColAction: 'Action',
  admColEntity: 'Entity',
  admColDetails: 'Details',
} as const;

export type TranslationKey = keyof typeof enDict;

const arDict: Record<TranslationKey, string> = {
  brandTitle: 'الحرم الذكي — جامعة بدر',
  brandSubtitle: 'منصة الذكاء البصري وضبط الدخول والحضور',
  footerInstitutional: 'جامعة بدر بالقاهرة · منظومة البوابات الذكية وتوزيع القاعات بسعة 60 مقعدًا',
  footerPrivacyBadge: 'بيانات بيومترية محمية وفق قانون حماية البيانات المصري 151 لسنة 2020',

  // Navigation & Banners
  navStudent: 'بوابة الطالب',
  navEnroll: 'تسجيل بصمة الوجه',
  navTeacher: 'لوحة المحاضر',
  navOperator: 'ماسح البوابة والمدرج',
  navAdmin: 'الإدارة والاعتماد',
  signOut: 'تسجيل الخروج',
  offlineMode: 'وضع العمل بدون إنترنت',
  onlineSynced: 'متصل ومزامن',
  syncNow: 'مزامنة الآن',
  modelsCached: 'نماذج الذكاء مخزنة محليًا (15.4 ميجا)',
  modelsCaching: 'جاري تحميل نماذج الذكاء...',
  roleBadgeStudent: 'طالب',
  roleBadgeTeacher: 'محاضر',
  roleBadgeOperator: 'مسؤول البوابة',
  roleBadgeAdmin: 'إدارة',

  // Login & Role-First Onboarding
  loginBadge: 'رؤية ذكية على المتصفح · يعمل أونلاين وأوفلاين',
  loginTitle: 'تسجيل الدخول — اختر دورك في الحرم الذكي',
  loginSubtitle: 'اختر الدور أولًا للاطلاع على المهام والقدرات والصلاحيات قبل إدخال البريد الجامعي وكلمة المرور.',
  step1ChooseRole: 'الخطوة 1 · اختر الدور الجامعي أولًا',
  step2SignIn: 'الخطوة 2 · بيانات تسجيل الدخول',
  selectedRoleLabel: 'الدور المحدد حاليًا',
  roleMissionHeading: 'ما هو هذا الدور وما وظيفته؟',
  roleCapabilitiesHeading: 'القدرات المتاحة وسير العمل',
  rolePermissionsHeading: 'الصلاحيات وضوابط الأمان',
  pillarEdgeTitle: 'ذكاء اصطناعي يعمل بدون إنترنت',
  pillarEdgeDesc: 'نماذج خفيفة بحجم 15.4 ميجا تعمل مباشرة داخل متصفح الموبايل واللابتوب دون خوادم إضافية.',
  pillarAllocatorTitle: 'موزّع القاعات الذكي (60 مقعدًا)',
  pillarAllocatorDesc: 'يمنع تكدس القاعات تلقائيًا ويحوّل أي طلاب زائدين إلى السيكشن البديل المتاح.',
  pillarLadderTitle: 'نظام الانضباط العادل من 100 نقطة',
  pillarLadderDesc: 'فتح الأبواب قبل الموعد بربع ساعة، وفترة سماح 10 دقائق، ثم خصم تدريجي وإنذارات واضحة.',
  pillarDisputeTitle: 'المراجعة البشرية ومنع الظلم',
  pillarDisputeDesc: 'دخول مؤقت 24 ساعة مع اعتماد الإدارة، وإتاحة تقديم التماس بشري في أي حالة رفض.',
  signInBtn: 'تسجيل الدخول',
  createAccountBtn: 'إنشاء حساب طالب جديد',
  staffProvisionNote: 'حسابات المحاضر ومسؤول البوابة والإدارة يتم تفعيلها من لوحة إدارة الحرم فقط.',
  continueGoogle: 'المتابعة بحساب جوجل',
  googleNotConfigured: 'تسجيل الدخول المباشر عبر جوجل غير مفعّل حاليًا في إعدادات المصادقة السحابية. استخدم البريد وكلمة المرور أو أنشئ حساب طالب جديد ببريدك الشخصي.',
  orUseEmail: 'أو سجّل بالبريد الجامعي',
  fullNameLabel: 'الاسم الكامل (المطابق للكارنيه الجامعي)',
  fullNamePlaceholder: 'مثال: محمد مصطفى البسيوني',
  studentIdLabel: 'الرقم الجامعي (يربط ملفك المسجل من البوابة تلقائيًا)',
  studentIdPlaceholder: 'مثال: 202300145',
  emailLabel: 'البريد الجامعي أو الشخصي',
  passwordLabel: 'كلمة المرور',
  signingInBusy: 'جاري التحقق والدخول...',
  creatingBusy: 'جاري إنشاء الحساب...',
  signupConfirmSent: 'تم إنشاء الحساب بنجاح! راجع صندوق الوارد أو الرسائل غير المرغوبة لتأكيد بريدك قبل تسجيل الدخول.',
  roleMismatchPrefix: 'تعارض في الدور المختار: هذا الحساب يتبع دور',
  roleMismatchMiddle: 'وليس الدور المحدد حاليًا',
  roleMismatchButton: 'التبديل إلى الدور الصحيح والدخول',
  sandboxBoxTitle: 'للتجربة فقط — حسابات الأدوار الجاهزة',
  sandboxBoxSubtitle: 'اختر أي دور لتعبئة البريد وكلمة المرور تلقائيًا وتجربة بوابته مباشرة.',
  sandboxFillBtn: 'تعبئة البيانات',
  sandboxFillLoginBtn: 'تعبئة ودخول فوري',
  sandboxHideHint: 'لوحة تجريبية مؤقتة ويمكن إخفاؤها من إعدادات الخادم قبل الإطلاق التجاري الرسمي.',
  authErrInvalidCreds: 'البريد الإلكتروني أو كلمة المرور غير صحيحة. تأكد من البيانات أو جرب أحد حسابات الاختبار.',
  authErrUnconfirmed: 'الحساب بانتظار تأكيد البريد الإلكتروني. افتح رابط التفعيل المرسل لبريدك أولًا.',
  authErrGeneric: 'تعذر إتمام المصادقة حاليًا، يرجى المحاولة مجددًا.',

  // Student Portal
  stuCompleteTitle: 'استكمال بيانات الملف الجامعي للطالب',
  stuCompleteDesc: 'اربط رقمك الجامعي لتفعيل تسجيل بصمة الوجه من 5 زوايا وحجز السيكشن والمقررات.',
  stuUniNumPh: 'الرقم الجامعي (مثال: 202300145)',
  stuFullNamePh: 'الاسم القانوني الكامل',
  stuDeptPh: 'القسم / الشعبة',
  stuYearPrefix: 'الفرقة الدراسية',
  stuSaveRecord: 'حفظ بيانات الطالب',
  stuAccessDenied: 'تم حظر الدخول إلى الحرم أو القاعة',
  stuReasonPrefix: 'السبب:',
  stuContactAffairs: 'يرجى مراجعة شؤون الطلاب أو الإدارة.',
  stuIdentityLabel: 'هوية الطالب الأكاديمية',
  stuIdPrefix: 'رقم القيد #',
  stuEnrollPoses: 'تسجيل بصمة الوجه الآن',
  stuManageBio: 'إدارة البصمة البيومترية',
  stuLedgerTitle: 'سجل نقاط الانضباط من 100',
  stuPointsUnit: '/ 100 نقطة',
  stuWarningPrefix: 'مستوى الإنذار:',
  stuTimingTitle: 'قواعد المواعيد القياسية في جامعة بدر',
  stuRule1: 'تُفتح أبواب المحاضرة قبل الموعد بـ 15 دقيقة',
  stuRule2: 'فترة السماح الأولى: أول 10 دقائق بدون أي خصم',
  stuRule3: 'بعد الدقيقة العاشرة: خصم متدرج بين 2 إلى 8 نقاط',
  stuRule4: 'الغياب الكامل: خصم 10 نقاط (أصفر <= 90، أحمر <= 70، أسود <= 50)',
  stuCoursesTitle: 'تسجيل المقررات الذكي بسعة 60 مقعدًا والتحويل البديل',
  stuCoursesDesc: 'اختر المقرر والموعد المفضل؛ وإذا اكتملت 60/60 مقعدًا يوزعك النظام تلقائيًا على السيكشن المتاح التالي.',
  stuAutoSlotOption: 'توزيع تلقائي لأول موعد متاح (أقل من 60 مقعدًا)',
  stuSeatsWord: 'مقعدًا',
  stuEnrollBtn: 'التسجيل في المقرر',
  stuAssignedFallback: 'مسجل',
  stuRoomPrefix: 'القاعة:',
  stuTbd: 'يُحدد لاحقًا',
  stuEnrolledClean: 'تم التسجيل بنجاح في',
  stuReroutedMsg: 'الموعد المختار وصل للحد الأقصى 60/60 — تم تحويلك تلقائيًا إلى',
  stuHistoryTitle: 'سجل الحضور ومدة التواجد في المحاضرات',
  stuColCourse: 'المقرر / السيكشن',
  stuColStatus: 'الحالة',
  stuColEntryExit: 'الدخول / الخروج',
  stuColDuration: 'المدة',
  stuColLateDed: 'التأخير / الخصم',
  stuColNotes: 'ملاحظات',
  stuMinSuffix: 'دقيقة',
  stuPtsWord: 'نقطة',
  stuAutoVision: 'رصد بصري تلقائي',
  stuNoLogsYet: 'لا توجد سجلات حضور مسجلة حتى الآن.',
  stuDisputeTitle: 'تقديم شكوى دخول بوابة أو تضارب جدول (مراجعة بشرية)',
  stuDisputeDesc: 'تم رفض دخولك بسبب اكتمال القاعة 60/60 أو خطأ في الكشف؟ أرسل التفاصيل لمراجعة المحاضر أو الإدارة.',
  stuDisputeGeneral: 'مشكلة عامة / البوابة الرئيسية',
  stuReasonRoomFull: 'اكتمال القاعة 60/60',
  stuReasonWrongSec: 'توزيع سيكشن خاطئ',
  stuReasonRecogMismatch: 'خطأ تعرف على الوجه أو احتساب التأخير',
  stuDisputePh: 'اشرح ما حدث بالتفصيل...',
  stuSubmitBtn: 'إرسال الطلب',
  stuStaffNotePrefix: 'ملاحظة المراجع:',

  // Student Biometric Enrollment & Camera
  enrollBackBtn: 'العودة إلى بوابة الطالب',
  eraseBiometrics: 'مسح بصمتي الرقمية نهائيًا (قانون 151 لسنة 2020)',
  enrollHeading: 'تسجيل بصمة الوجه الإرشادي من 5 زوايا',
  enrollSubheading: 'يتم التشغيل بالكامل داخل جهازك باستخدام محرك الرؤية المحلي، ولا يتم حفظ أي صور غير موافق عليها خارج النطاق المحمي.',
  enrollNeedProfile: 'يرجى استكمال وربط رقم قيدك الجامعي في بوابة الطالب أولًا.',
  enrollSuspendedPrefix: 'الحساب موقوف إداريًا:',
  enrollSuspendedFallback: 'يرجى مراجعة شؤون الطلاب قبل تحديث البصمة.',
  enrollUploadingBanner: 'جاري رفع عينات التسجيل المشفرة وحفظ البصمة الرقمية 512...',
  enrollSuccessBanner: 'تم إرسال 5 زوايا للوجه بنجاح! تم إشعار الإدارة للمراجعة والاعتماد النهائي.',
  enrollErasedBanner: 'تم مسح كافة البصمات والصور الخاصة نهائيًا وفق قانون حماية البيانات المصري 151 لسنة 2020.',
  enrollConsentBold: 'إقرار الموافقة وفق قانون حماية البيانات الشخصية رقم 151 لسنة 2020:',
  enrollConsentBody: 'أوافق طواعية على استخراج متجه بصمة وجه رقمي لاستخدامه حصريًا في بوابات جامعة بدر وحضور المحاضرات، مع عدم حفظ بث كاميرات القاعات وحقي الكامل في مسح بياناتي في أي وقت.',
  enrollConsentPrompt: 'فعّل خانة الموافقة أعلاه لتشغيل الكاميرا والتقاط زوايا الوجه.',
  camInitializing: 'جاري تجهيز كاميرا الذكاء البصري...',
  camReady: 'الكاميرا جاهزة — ضع وجهك داخل الإطار البيضاوي بوضوح.',
  camBlockedFallback: 'تعذر الوصول للكاميرا — يمكنك رفع صورة من الزر بالأسفل.',
  camResetPoses: 'إعادة ضبط الزوايا',
  camStepLabel: 'الخطوة',
  camCaptureBtn: 'التقاط زاوية:',
  camAnalyzing: 'جاري تحليل الإطار...',
  camUploadBtn: 'رفع صورة جاهزة',
  camCapturedMsg: 'تم التقاط الزاوية بنجاح بجودة:',
  poseCenterLabel: 'أمام',
  poseLeftLabel: 'يسار',
  poseRightLabel: 'يمين',
  poseUpLabel: 'أعلى',
  poseDownLabel: 'أسفل',
  posePromptCenter: 'انظر مباشرة إلى الكاميرا',
  posePromptLeft: 'أدر وجهك قليلًا نحو اليسار',
  posePromptRight: 'أدر وجهك قليلًا نحو اليمين',
  posePromptUp: 'ارفع ذقنك للأعلى قليلًا',
  posePromptDown: 'اخفض ذقنك للأسفل قليلًا',

  // Teacher Portal
  tchTitle: 'لوحة متابعة المحاضرة المباشرة والتدقيق',
  tchSubtitle: 'تحديثات فورية لحظة بلحظة بمجرد عبور الطلاب لباب القاعة.',
  exportCsv: 'تصدير كشف الحضور CSV',
  tchFinalizeBtn: 'اعتماد غياب المتغيبين (-10 نقاط)',
  tchUncertainTitle: 'قائمة مراجعة التطابق غير المؤكد',
  tchFlaggedWord: 'حالات معلّقة',
  tchSimilarityPrefix: 'نسبة التطابق:',
  tchApprovePresent: 'اعتماد كحاضر',
  tchDismiss: 'استبعاد كغريب',
  tchLedgerTitle: 'كشف حضور المحاضرة',
  tchStudentsRecorded: 'طلاب مسجلين',
  tchOverridePresentOpt: 'حاضر (بدون خصم)',
  tchOverrideExcusedOpt: 'عذر مقبول (بدون خصم)',
  tchOverrideLateOpt: 'متأخر',
  tchOverrideAbsentOpt: 'غائب (خصم 10 نقاط)',
  tchOverrideReasonPh: 'اكتب سبب التعديل اليدوي (إلزامي للتدقيق)...',
  tchSaveOverride: 'حفظ التعديل',
  tchCancel: 'إلغاء',
  tchColStudent: 'الطالب',
  tchColLate: 'التأخير',
  tchColLadder: 'النقاط والإنذار',
  tchColAction: 'إجراء',
  tchWaitingStudents: 'في انتظار مرور الطلاب من بوابة المدرج...',
  tchAutoEdgeAi: 'رصد آلي بالذكاء البصري',
  tchOverrideLink: 'تعديل يدوي',
  tchDisputesTitle: 'شكاوى دخول مفتوحة تحتاج قرار المحاضر',
  confirmRight: 'تأكيد أحقية الطالب وإلغاء الخصم',
  confirmSystem: 'تأكيد صحة قرار النظام',
  tchOverrideCommitted: 'تم حفظ تعديل الحضور وتوثيقه بنجاح.',
  tchFinalizedMsgPrefix: 'تم إغلاق المحاضرة واعتماد الغياب لعدد:',
  tchVerifiedCrossing: 'تم اعتماد العبور وتسجيل الطالب حاضرًا.',
  tchDismissedCrossing: 'تم استبعاد حالة العبور غير المؤكدة.',

  // Operator Portal
  gateMode: 'بوابة الجامعة الرئيسية',
  classroomMode: 'بوابة مدرج أو سيكشن',
  registerNewStudent: 'تسجيل طالب جديد بالكارنيه',
  opOfflineSimOn: 'محاكاة قطع الإنترنت: مفعّل',
  opOfflineSimOff: 'محاكاة قطع الإنترنت: متوقف',
  opPackNotCached: 'الخزنة المحلية غير محمّلة',
  opPackLoadedPrefix: 'خزنة التشفير المحلية:',
  opPackStudentsSuffix: 'طالب',
  opSyncedPrefix: 'تمت مزامنة عمليات العبور المعلقة:',
  opActiveWindowPrefix: 'النافذة النشطة للقاعة:',
  opOpensPrefix: 'تفتح قبل الموعد بـ',
  opEarlySuffix: 'دقيقة',
  opGracePrefix: 'السماح',
  opAccessGranted: 'تم السماح بالدخول',
  opAccessDenied: 'تم رفض الدخول',
  opOfflineVaultTag: 'وضع بدون إنترنت',
  opMatchSuffix: 'تطابق',
  opSessionStatusPrefix: 'حالة الحضور للمحاضرة:',
  opOnTimeGrace: 'في الموعد أو داخل فترة السماح — بدون خصم',
  reportDispute: 'تقديم شكوى / مراجعة دخول',
  opRegTitle: 'التسجيل المؤقت على البوابة (كارنيه + صوت + 3 زوايا للوجه)',
  opRegDesc: 'يمنح الطالب دخولًا فوريًا لمدة 24 ساعة مع إرسال إشعار فوري للإدارة للاعتماد أو الرفض قبل الغد.',
  opCloseReg: 'إغلاق نموذج التسجيل',
  testGateNow: 'اختبار عبور البوابة الآن',
  scanIdCard: 'قراءة الكارنيه بالكاميرا',
  voiceDictate: 'إملاء صوتي بالاسم والرقم',
  opRegIdPh: 'الرقم الجامعي للطالب',
  opRegNamePh: 'الاسم الكامل للطالب',
  opRegEmailPh: 'البريد الإلكتروني (اختياري)',
  opRegDeptPh: 'القسم / التخصص',
  opAssignCoursesLabel: 'تسجيل مقررات الطالب (الموزع الذكي بسعة 60 مقعدًا):',
  opRegisteringBusy: 'جاري تسجيل الطالب...',
  submitProvisional: 'منح دخول مؤقت 24 ساعة وإشعار الإدارة',
  opScanEntryBtn: 'فحص دخول الآن',
  opScanExitBtn: 'فحص خروج الآن',
  opAutoScanOn: 'المسح التلقائي: يعمل',
  opAutoScanOff: 'المسح التلقائي: متوقف',
  opBodyTrackBtn: 'متتبع خط العبور للجسم',
  opUploadFrameBtn: 'رفع صورة للاختبار',
  opLineTip: 'تلميح: اضغط رأسيًا في أي مكان على شاشة الفيديو لتحريك خط العبور الوهمي بين الدخول والخروج.',
  opRecentFeedTitle: 'سجل النشاط الفوري للبوابة والمدرج',
  opWaitingFirstScan: 'في انتظار رصد أول طالب أمام الكاميرا...',
  opUnknownVisitor: 'شخص غير مسجل',
  opAllowedBadge: 'مسموح',
  opDeniedBadge: 'ممنوع',
  opCamReady: 'الكاميرا الحية جاهزة',
  opCamUnavailable: 'الكاميرا غير متاحة — ارفع صورة بالأسفل للفحص',
  opCamInit: 'جاري تشغيل كاميرا الماسح...',

  // Admin Portal
  admNotifTitle: 'إشعارات تتطلب إجراء فوري',
  admMarkAllRead: 'تعليم الكل كمقروء',
  admTabApprovals: 'الاعتماد والتصاريح المؤقتة',
  admTabStudents: 'الطلاب وحالات الإيقاف',
  admTabDisputes: 'مراجعة الشكاوى والاعتراضات',
  admTabSchedules: 'القاعات ومواعيد 60 مقعدًا',
  admTabRoles: 'صلاحيات وأدوار الحسابات',
  admTabAudit: 'سجل التدقيق غير القابل للتعديل',
  admNoPendingApprovals: 'لا توجد طلبات تسجيل بيومتري معلقة أو مؤقتة بانتظار المراجعة الآن.',
  admGateProvBadge: 'تصريح بوابة مؤقت 24 ساعة',
  admPosesWord: 'الزوايا:',
  admModelWord: 'النموذج:',
  admIdVerifiedWord: 'تحقق الكارنيه:',
  admYes: 'مؤكد من الكاميرا',
  admSelfSubmitted: 'تسجيل ذاتي',
  admInspectPhotos: 'فحص الصور الخاصة (رابط آمن 60 ثانية)',
  admApproveBtn: 'اعتماد الطالب بشكل دائم',
  admRejectPh: 'اكتب سبب الرفض الإلزامي ليظهر للطالب عند البوابة غدًا...',
  admRejectBtn: 'رفض وإيقاف',
  admSearchStudentPh: 'ابحث عن طالب بالاسم أو الرقم الجامعي...',
  admBlockReasonPrefix: 'سبب المنع النشط:',
  admSuspReasonPh: 'اكتب سبب الفصل أو الإيقاف ليظهر على البوابة...',
  admLiftSuspBtn: 'رفع الإيقاف والسماح بالدخول',
  admSuspendBtn: 'إيقاف ومنع الدخول',
  admWipeBtn: 'مسح البصمة',
  admNoDisputes: 'لا توجد شكاوى أو اعتراضات مقدمة حاليًا.',
  admSysReasonPrefix: 'سبب قرار النظام:',
  admComplaintPrefix: 'نص الشكوى:',
  admKeepSectionOpt: 'الإبقاء على السيكشن الحالي',
  admMoveToPrefix: 'نقل إلى',
  admCreateSlotTitle: 'إنشاء موعد محاضرة جديد (تجمع 60 مقعدًا)',
  admSectionPh: 'اسم السيكشن',
  admOpenSlotBtn: 'فتح موعد ساعتين الآن',
  admCapPrefix: 'السعة',
  admRoleGovTitle: 'حوكمة أدوار الحسابات (مبدأ أقل صلاحية)',
  admColTime: 'الوقت',
  admColAction: 'الإجراء',
  admColEntity: 'الجدول / الكيان',
  admColDetails: 'التفاصيل',
};

export const TRANSLATIONS: Record<Lang, Record<TranslationKey, string>> = {
  en: enDict,
  ar: arDict,
};

export function getRoleSpec(role: CampusRole): RoleDetailSpec {
  return ROLE_CATALOG.find((r) => r.id === role) ?? ROLE_CATALOG[0];
}

export function getRoleLabel(role: CampusRole, lang: Lang): string {
  return getRoleSpec(role)[lang].name;
}

export function getEnrollmentStatusLabel(status: string, lang: Lang): string {
  if (lang === 'en') return status.toUpperCase();
  const map: Record<string, string> = {
    unregistered: 'غير مسجل بصمته',
    provisional: 'مؤقت 24 ساعة',
    pending: 'بانتظار الاعتماد',
    approved: 'معتمد',
    rejected: 'مرفوض',
    suspended: 'موقوف إداريًا',
  };
  return map[status] ?? status;
}

export function getAttendanceStatusLabel(status: string, lang: Lang): string {
  if (lang === 'en') return status.toUpperCase();
  const map: Record<string, string> = {
    present: 'حاضر',
    excused: 'بعذر مقبول',
    late: 'متأخر',
    absent: 'غائب',
  };
  return map[status] ?? status;
}

export function getWarningLabel(tier: string, lang: Lang): string {
  if (lang === 'en') return tier.toUpperCase();
  const map: Record<string, string> = {
    none: 'سليم',
    yellow: 'إنذار أصفر',
    red: 'إنذار أحمر',
    black: 'إنذار أسود',
  };
  return map[tier] ?? tier;
}

export function getDisputeStatusLabel(status: string, lang: Lang): string {
  if (lang === 'en') return status;
  const map: Record<string, string> = {
    open: 'قيد المراجعة',
    confirmed_student_right: 'تم قبول حق الطالب',
    confirmed_system_correct: 'تأييد قرار النظام',
  };
  return map[status] ?? status;
}

export function getSystemReasonLabel(reason: string | null, lang: Lang): string {
  if (!reason) return '';
  if (lang === 'en') return reason;

  const trimmed = reason.trim();
  if (trimmed === 'section_full_60') return 'اكتمال سعة القاعة 60/60';
  if (trimmed === 'wrong_section') return 'تسجيل في سيكشن غير مطابق';
  if (trimmed === 'false_late_or_recognition') return 'تباين في التعرف البصري أو وقت التأخير';
  if (trimmed === 'section_full_or_schedule_conflict') return 'اكتمال القاعة أو تعارض الجدول';

  if (trimmed.startsWith('NO_FACE_DETECTED:')) return 'لم يتم رصد وجه واضح: وجّه الوجه نحو الكاميرا.';
  if (trimmed.startsWith('MULTIPLE_FACES_DETECTED:')) return 'تم رصد أكثر من وجه: يجب ظهور شخص واحد فقط أثناء التسجيل.';
  if (trimmed.startsWith('OFFLINE_VAULT_EMPTY:')) return 'الخزنة المحلية فارغة: قم بمزامنة البيانات المشفرة قبل العمل بدون إنترنت.';
  if (trimmed.startsWith('CAMERA_UNAVAILABLE:')) return 'الكاميرا غير معرفة في حزمة العمل بدون إنترنت.';
  if (trimmed.startsWith('UNRECOGNIZED_FACE:')) return 'وجه غير مطابق لأي طالب مسجل في قائمة هذا المسار.';
  if (trimmed.startsWith('SUSPENDED:')) {
    return `موقوف إداريًا: ${trimmed.replace(/^SUSPENDED:\s*/, '')}`;
  }
  if (trimmed.startsWith('REGISTRATION_REJECTED:')) {
    return `تم رفض التسجيل المؤقت من الإدارة: ${trimmed.replace(/^REGISTRATION_REJECTED:\s*/, '')}`;
  }
  if (trimmed.startsWith('PROVISIONAL_EXPIRED:')) return 'انتهت صلاحية التصريح المؤقت لمدة 24 ساعة بانتظار اعتماد الإدارة.';
  if (trimmed.startsWith('PENDING_APPROVAL:')) return 'طلب التسجيل قيد المراجعة الإدارية ولم يُعتمد بعد.';
  if (trimmed.startsWith('LOW_CONFIDENCE_FLAGGED:')) return 'نسبة تطابق منخفضة: تم تعليق الحالة للمراجعة اليدوية.';
  if (trimmed.startsWith('NO_ACTIVE_SESSION:')) return 'لا توجد محاضرة مفتوحة حاليًا في هذه القاعة (تفتح قبل الموعد بـ 15 دقيقة).';
  if (trimmed.startsWith('NOT_ENROLLED:')) return 'الطالب غير مسجل في المقرر المقام بهذه القاعة.';
  if (trimmed.startsWith('WRONG_SECTION:')) return 'الطالب مسجل في سيكشن أو قاعة مختلفة عن هذا الباب.';
  if (trimmed.startsWith('CROSS_POSE_MISMATCH')) return 'الوجه الملتقط يختلف عن الزاوية الأولى. أعد المحاولة من جديد.';
  if (trimmed.startsWith('POSE_HINT:')) return 'يرجى إمالة الوجه بالزاوية المطلوبة في الإرشاد الظاهر أعلى الكاميرا.';
  if (trimmed.includes('Blur') || trimmed.includes('blur')) return 'الصورة مهزوزة أو غير واضحة، ثبّت الوجه وحاول مرة أخرى.';
  if (trimmed.includes('small') || trimmed.includes('size')) return 'الوجه بعيد جدًا عن الكاميرا، اقترب قليلًا.';
  if (trimmed.includes('dark') || trimmed.includes('bright') || trimmed.includes('lighting')) {
    return 'الإضاءة غير مناسبة (مظلمة جدًا أو ساطعة جدًا)، حسّن الإضاءة.';
  }

  return trimmed;
}
