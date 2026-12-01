<div align="center">

<img src="docs/media/hero-banner.svg" alt="BUC Smart Campus & AI Attendance Animated Banner" width="100%" />

<br />
<br />

[![Live App](https://img.shields.io/badge/LIVE_DEMO-buc--ai--attendance.vercel.app-065F46?style=for-the-badge&logo=vercel&logoColor=white)](https://buc-ai-attendance.vercel.app)
[![Web CI](https://github.com/markegyptian55-cloud/BUC-AI-Attendance/actions/workflows/ci-web.yml/badge.svg)](https://github.com/markegyptian55-cloud/BUC-AI-Attendance/actions/workflows/ci-web.yml)
[![Python CI](https://github.com/markegyptian55-cloud/BUC-AI-Attendance/actions/workflows/ci-python.yml/badge.svg)](https://github.com/markegyptian55-cloud/BUC-AI-Attendance/actions/workflows/ci-python.yml)
[![Next.js 16](https://img.shields.io/badge/Next.js-16.4-14213D?style=flat-square&logo=nextdotjs&logoColor=white)](web/package.json)
[![Supabase pgvector](https://img.shields.io/badge/Supabase-Postgres_17_%2B_pgvector-065F46?style=flat-square&logo=supabase&logoColor=white)](supabase/migrations)
[![Edge ONNX](https://img.shields.io/badge/Edge_ONNX-15.40_MB_Core-B5570B?style=flat-square&logo=onnx&logoColor=white)](web/src/lib/vision)
[![FastAPI](https://img.shields.io/badge/FastAPI_%2B_Streamlit-Local_v1-009688?style=flat-square&logo=fastapi&logoColor=white)](backend/app/main.py)
[![License: MIT](https://img.shields.io/badge/License-MIT-F29B4A?style=flat-square)](LICENSE)

<h3>
  Badr University in Cairo (BUC) · Bilingual (EN / AR RTL) Offline-Capable Campus Gate Vision, Smart 60-Seat Scheduling &amp; Verified Academic Attendance Platform
</h3>

<p>
  <a href="https://buc-ai-attendance.vercel.app"><strong>Launch Live Site</strong></a> ·
  <a href="#-live-system-walkthrough--testing-guide"><strong>4-Role Live Demo</strong></a> ·
  <a href="#-architecture--edge-ai-pipeline"><strong>Edge AI Architecture</strong></a> ·
  <a href="#-live-visual-gallery"><strong>Screenshots &amp; Video</strong></a> ·
  <a href="#-database-schema--security-governance"><strong>Postgres + RLS</strong></a> ·
  <a href="#-quickstart-local-development"><strong>Local Setup</strong></a>
</p>

</div>

---

## 🌐 Live Deployment & Repository Navigation Matrix

> Every link below points directly to a live cloud deployment endpoint, active CI/CD pipeline, or verified repository artifact.

| Resource / Endpoint | Description | Link |
| :--- | :--- | :--- |
| **Live Production Web App (PWA)** | Full-viewport Next.js 16 Edge Vision platform hosted on Vercel (`iad1` edge + CDN) | [`https://buc-ai-attendance.vercel.app`](https://buc-ai-attendance.vercel.app) |
| **Role-First Login & Capabilities Explorer** | Mandatory 4-role selector, live permissions guide, 100% EN / AR RTL switcher, **Midnight Dark Mode** & quick testing box | [`/login`](https://buc-ai-attendance.vercel.app/login) |
| **Student Portal & 5-Pose Enroll** | **17-Faculty / 36-Major / 139-Course Multi-Term Catalog** (`Fall/Spring/Summer`), **DB-Locked Faculty** + Transfer Request, 60-seat slot cards (`Seat #`), `1–7y` validity | [`/student`](https://buc-ai-attendance.vercel.app/student) · [`/student/enroll`](https://buc-ai-attendance.vercel.app/student/enroll) |
| **Lecturer Live Console** | Realtime CDC attendance roster, uncertain match review, audited overrides & CSV export | [`/teacher`](https://buc-ai-attendance.vercel.app/teacher) |
| **Gate & Door Edge Scanner** | **Always-On Auto-Detect + Live Face `✓` / `✗` Stamps & Gate Chime**, simplified BUC Faculty + Standing (`1–7Y`) gate form, Transfer Queue, popup `@buc.edu.eg` account & AES-GCM vault | [`/operator`](https://buc-ai-attendance.vercel.app/operator) |
| **Campus Admin Governance** | Signed private photo approvals with configurable **`1–7` year pass validity** (`4Y–7Y` tracks), faculty transfers, gate suspensions, dispute resolution & RBAC | [`/admin`](https://buc-ai-attendance.vercel.app/admin) |
| **Runtime Login Config API** | Dynamic GoTrue provider discovery + server-gated sandbox testing endpoint | [`/api/login-config`](https://buc-ai-attendance.vercel.app/api/login-config) |
| **Offline PWA Manifest & Service Worker** | Installable mobile web app manifest + `CacheFirst` Edge AI ONNX cache worker | [`/manifest.webmanifest`](https://buc-ai-attendance.vercel.app/manifest.webmanifest) · [`/sw.js`](https://buc-ai-attendance.vercel.app/sw.js) |
| **Complete Team Engineering Blueprint (`v2.8`)** | Unified architecture, 18-table Postgres schema, Edge AI math, 17 faculties & Q&A prep | [`Markdown Blueprint`](docs/BUC_AI_Attendance_Complete_Blueprint.md) · [`Mobile PDF`](docs/BUC_AI_Attendance_Complete_Blueprint.pdf) |
| **Full HD Narrated Video Walkthrough** | Recorded end-to-end demonstration of Part 1 enrollment, roster scoping & attendance reports | [`docs/evidence/attendance_ai_tutorial.mp4`](docs/evidence/attendance_ai_tutorial.mp4) · [`20 Verified Captures`](docs/evidence/README.md) |
| **GitHub Actions CI Pipelines** | Automated TypeScript / ESLint / Vitest / Next Build & Python `pytest` quality gates | [`ci-web.yml`](.github/workflows/ci-web.yml) · [`ci-python.yml`](.github/workflows/ci-python.yml) |

---

## 🎬 Live Animated Walkthrough — Part 2 (`v2.8`)

<div align="center">
  <img src="docs/media/v2_live_walkthrough.gif" alt="BUC Smart Campus v2.0 Live Production Walkthrough GIF across Role Explorer, Arabic RTL, Student, Teacher, Operator and Admin Portals" width="100%" />
  <br />
  <sub><em>Recorded directly against live <code>buc-ai-attendance.vercel.app</code>: Role-First Selector (EN) → Role Capability Explorer → Arabic RTL (100% localized) → Student 100-Pt Ledger → Lecturer Console → Offline Edge Gate Scanner → Admin Governance.</em></sub>
</div>

---

## 📌 Executive Overview & Dual-Generation Architecture

Manual lecture roll-calls consume 10–15 minutes per class, invite proxy attendance ("buddy punching"), fail when halls exceed capacity, and break completely when campus Wi-Fi fluctuates. **BUC AI Attendance** solves the full university attendance lifecycle across **two cohesive architectural generations** preserved side-by-side in one repository:

| Capability Dimension | Part 1 — Local Workstation (`backend/` + `frontend/`) | Part 2 — Smart Campus Cloud & Edge PWA (`web/` + `supabase/` + `edge-worker/`) |
| :--- | :--- | :--- |
| **Runtime & Compute** | FastAPI + Streamlit + Python `insightface` (`buffalo_l` on CPU) | **Next.js 16 App Router PWA** running **`onnxruntime-web` WASM directly inside mobile & laptop browsers** (`0` GPU server costs) |
| **AI Footprint** | Local Python ONNX models (`det_10g` / `w600k_r50`) | **`15.40 MB` Core (`det_500m.onnx` `2.41 MB` + `w600k_mbf.onnx` `12.99 MB`)**, optional **`yolo11n.onnx` `+10.15 MB`**, `0.998013` cosine parity |
| **Persistence & Security** | Local SQLite WAL (`PRAGMA busy_timeout=30000`) + Argon2id JWT | **Supabase Postgres 17 + `pgvector` HNSW** (`18` RLS-protected tables, `12` migrations) + Private signed URL bucket + Realtime CDC |
| **Offline Resilience** | Runs offline on single LAN workstation | **`CacheFirst` Service Worker + Encrypted `AES-GCM-256` IndexedDB Vault** & idempotent outbox sync at gates with zero internet |
| **Academic Governance** | 3-pose check, course-scoped matching, Human-in-the-Loop CSV | **Always-On Gate Auto-Detect + Live Face `✓`/`✗` Stamps & Chime**, **Locked BUC Faculty Integrity**, **17-School / 36-Major / 139-Course Multi-Term Catalog** (`4–7Y`), **1–7y Pass Validity**, **100-Pt Ladder** |
| **Languages & Theme** | English light console | **100% Bilingual EN (`LTR`) / AR (`RTL`)** + **Warm Linen Light / Midnight Slate Dark Mode** (`Moon/Sun` toggle beside Language) |

---

## ⚙️ Architecture & Edge AI Pipeline

<div align="center">
  <img src="docs/media/edge-pipeline.svg" alt="Animated Edge AI Browser Pipeline Diagram" width="100%" />
</div>

```mermaid
flowchart TB
    subgraph Client["Browser Edge Layer (Next.js 16 PWA · Web Crypto + ONNX Runtime WASM)"]
        direction LR
        Cam["Webcam / Mobile Camera / Upload"] --> YOLO["Optional YOLO11n + ByteTrack Virtual Crossing Line"]
        Cam --> SCRFD["SCRFD det_500m.onnx (2.41 MB) · 5-Point Landmarks"]
        YOLO --> SCRFD
        SCRFD --> Quality["Quality Gate: Blur Variance + Luminance + 5-Pose Yaw/Pitch"]
        Quality --> Align["Closed-Form 2D Umeyama Similarity Alignment"]
        Align --> Embed["MobileFaceNet w600k_mbf.onnx (12.99 MB) · 512-d L2 Unit Vector"]
    end

    subgraph Offline["Offline Gate Resilience (Zero Wi-Fi Mode)"]
        SW["Service Worker (/sw.js CacheFirst ONNX + WASM)"]
        Vault["IndexedDB Encrypted Pack (Non-Extractable WebCrypto AES-GCM-256)"]
        Outbox["Idempotent Crossing Queue (UUID idempotency_key)"]
        Vault --> Outbox
    end

    subgraph Cloud["Supabase Cloud Backend (Postgres 17 + pgvector 0.8.2 HNSW)"]
        RPC["Transactional RPCs (pg_advisory_xact_lock + FOR UPDATE)"]
        Tables["18 RLS-Protected Tables (Zero-Client-Read Biometric Policies)"]
        Storage["Private Storage Bucket (enrollment-images · 60s Signed URLs)"]
        CDC["Supabase Realtime Postgres CDC (Live Attendance & Notifications)"]
        RPC --> Tables
        Tables --> CDC
    end

    Embed -->|"Online: Vector Only (Zero Raw Video Persisted)"| RPC
    Embed -->|"Offline: Local Vector Matrix Match"| Vault
    Outbox -->|"Auto-Flush on Reconnect"| RPC
    OperatorExtra["Optional Campus RTSP Worker (edge-worker/worker.py)"] -->|"Python InsightFace + Line Counter"| RPC
```

### Engineering & Algorithmic Guarantees

- **Course- & Gate-Scoped Matrix Matching (`0.998013` Parity):** Classroom scans never match against the entire campus directory blindly. Embeddings are L2-normalized ($\|\mathbf{v}\|_2 = 1$) and filtered by course/session roster (`K` enrolled students) via:
  $$\text{Cosine Similarity} = \mathbf{Q} \cdot \mathbf{R}^T, \quad \mathbf{Q} \in \mathbb{R}^{M \times 512},\; \mathbf{R} \in \mathbb{R}^{K \times 512}$$
  with greedy 1-to-1 assignment and dual thresholds ($\tau_{\text{front}} = 0.60$, $\tau_{\text{side}} = 0.55$, flagged manual audit range `0.50–0.60`).
- **60-Seat Smart Auto-Allocator (`student_enroll_course_smart` RPC):** Protected with PostgreSQL transaction advisory locks (`pg_advisory_xact_lock`) and `FOR UPDATE` row locks. Prevents race-condition overcrowding and seamlessly routes overflowing students into alternate sections.
- **BUC Fairness Timing & 100-Point Ledger:**
  - Classroom doors open **15 minutes before scheduled start**.
  - First **10 minutes** of lecture enjoy a **0-point grace window**.
  - Late entries past `+10m` incur progressive calibrated point deductions (`-2` to `-8 pts`); full unexcused absence deducts **`-10 pts`** triggering transparent `yellow` ($\le 90$), `red` ($\le 70$), and `black` ($\le 50$) warning tiers.
- **Campus Privacy & Egypt PDP Law No. `151/2020`:** Gate/hall video frames remain strictly in volatile RAM and are never stored. Reference enrollment images sit in a private Storage bucket accessible only to Admins via 60-second expiring signed URLs, and students can wipe all biometric vectors + images in one click (`delete_student_biometrics` RPC).

---

## 🧪 Live System Walkthrough & Testing Guide

Opening [`https://buc-ai-attendance.vercel.app/login`](https://buc-ai-attendance.vercel.app/login) enforces a **Role-First Onboarding Flow**:

1. **Step 1 — Pick Your Role First:** Select one of the 4 campus cards (`Student`, `Lecturer / Teacher`, `Gate Operator`, `Campus Admin`) to dynamically reveal its dedicated **Role Mission, Capabilities & Access Boundaries** briefing.
2. **Step 2 — Use the Temporary `"For Testing Only"` Sandbox Panel:** On the live login card, click **`Fill & Sign In`** next to any of the 4 pre-confirmed test accounts (`student@buc.edu.eg`, `lecturer@buc.edu.eg`, `operator@buc.edu.eg`, `admin@buc.edu.eg`).
3. **Strict Role-Lock Verification:** Signing into a different role's credentials under the wrong top role tab intentionally halts access and offers a 1-click **`Switch Role & Enter Portal`** correction action.
4. **Personal Student Self-Signup:** Selecting **Student → Create Student Account** lets personal emails register (`defaults strictly to student role` via `private.prevent_role_self_escalation`). *(For Google OAuth SSO, configure Client ID/Secret in Supabase Dashboard + add `https://buc-ai-attendance.vercel.app/auth/callback` to Redirect URLs; `/api/login-config` detects activation automatically without redeploying code).*
5. **Turning Off Sandbox Mode Before Commercial Launch:** Delete or set `DEMO_SANDBOX_ENABLED=false` in Vercel environment variables (`zero secrets live in Git source code`).

### 🎓 End-to-End Student Gate-to-Lecture Lifecycle (`v2.8`)

1. **Always-On Gate Vision with Live Face Stamps & Audio Chime (`/operator`):** Opens directly onto **`BUC Main Gate Scanner`** (`facingMode: 'user'`) with **Live Auto-Detect ON** and 1-tap location pills (`Main Gate` vs `Room 1 · BUS-101` / `Room 2 · BUS-204`). When a student steps in front of the lens, a brief face-tracking halo stabilizes (~1s), then stamps a crisp **green `✓` checkmark (`+ chime`)** or **`1.25s` red `✗` overlay (`+ soft alert`)** directly over the detected face while keeping continuous live watch active.
2. **Simplified Gate Onboarding (`Faculty + Standing` Only) & Popup Credentials:** When registering a new student at the Gate, the operator selects ONLY **Official BUC Faculty** (all `17` schools with verified `4Y–7Y` bylaws) and **Academic Standing** (dynamically bounded from `New Student / Prep Year` up to `Year 7 Clinical Internship` for Medicine, `6Y` for Dentistry/Pharmacy/PT, `5Y` for Engineering/Applied Arts/Nursing/Vet, `4Y` for Business/Health Sciences/Law). Guided 3-pose front camera capture (`●` / `←` / `→` arrows + auto-capture) provisions a ready `@buc.edu.eg` Student Account in a centered Pop-Up Modal.
3. **Database-Enforced Faculty Lock & Multi-Term Student Scheduling (`/student`):** Inside `/student`, the student's Gate-chosen Faculty is **strictly locked at Postgres trigger + RPC level** (`FACULTY_MISMATCH` blocks cross-faculty course enrollment; zero cross-faculty bleed). Students choose their **Major** within that school (`student_set_major`), browse authentic **Academic Years (`1..N`)**, filter by **Term (`All Terms`, `Fall-2026`, `Spring-2027`, `Summer-2027`)**, pick from **`139` faculty-scoped courses & `278` 60-seat lectures**, and submit a **Faculty Transfer Request** to Admin/Operations whenever an official transfer is needed.
4. **Midnight Slate Dark Mode (`ThemeProvider`):** Every screen includes a compact **`Moon / Sun`** toggle beside the Language button (`العربية` / `EN`), switching cleanly between Warm Linen Light and Midnight Slate Dark with distinct role-tinted accents (`zero` blinding white glare).
5. **Admin `1–7` Year Validity Governance (`/admin`):** Administration inspects 60s signed photos, approves with **`1–7` Year Pass Validity** (`valid_until` matching 4Y–7Y schools), resolves Faculty Transfer requests (`staff_transfer_student_faculty`), manages gate suspensions, and audits disputes.
6. **Lecturer Live Audit (`/teacher`):** Monitors real-time CDC attendance events, reviews `0.50–0.60` uncertain flags, overrides attendance with audit trail, and exports CSV reports.

---

## 📸 Live Visual Gallery

### Part 2 (`v2.8`) Live Production Captures — [`buc-ai-attendance.vercel.app`](https://buc-ai-attendance.vercel.app)

| View | Live Verification Screenshot |
| :--- | :--- |
| **Role-First Login & Capabilities Explorer (EN Default)** | ![Login Role Selector EN](docs/media/v2_login_role_en.png) |
| **100% Arabic RTL Localization (`dir="rtl"`)** | ![Login Role Selector AR](docs/media/v2_login_role_ar.png) |
| **Student Portal — 100-Pt Ledger & 60-Seat Allocator** | ![Student Portal](docs/media/v2_student_portal.png) |
| **Lecturer Live Lecture Attendance & Audit Console** | ![Teacher Console](docs/media/v2_teacher_console.png) |
| **Gate Operator — Browser Edge AI & AES-GCM Vault** | ![Operator Scanner](docs/media/v2_operator_scanner.png) |
| **Campus Admin — Approvals, Disputes & RBAC Governance** | ![Admin Governance](docs/media/v2_admin_governance.png) |

### 📱 Real-Hardware Live Field Verification (`Desktop Webcam` + `Android Phone` + `Admin Approval`)

Tested end-to-end against live production [`https://buc-ai-attendance.vercel.app`](https://buc-ai-attendance.vercel.app) using standard consumer cameras without cloud GPU servers:

| Hardware Test Stage | Live Field Capture | Verified Result |
| :--- | :---: | :--- |
| **1. Desktop Gate Auto-Detect (`80% Match`)** | <img src="docs/evidence/15_v28_pc_autodetect_granted_80pct.jpg" alt="Desktop Webcam Auto-Detect 80% Match" width="420" /> | Zero-click continuous webcam scan detected student `#20268801` at **`80% match`**, stamped green `✓`, chimed audio feedback, and logged `ACCESS GRANTED` (`Edge AI Cached 15.4 MB`). |
| **2. Low-Light Fail-Safe Defense (`22%` Rejected -> Recovered)** | <img src="docs/evidence/14_v28_pc_lowlight_denied_22pct.jpg" alt="Desktop Low-Light Unrecognized Defense" width="420" /> | Under severe low-light webcam grain and extreme frame crop, similarity dropped to `22%` and cleanly triggered `UNRECOGNIZED_FACE` (`✗` overlay) with zero false-positive admit and immediate stream recovery. |
| **3. Android Mobile Browser Edge Stabilizer HUD** | <img src="docs/evidence/16_v28_mobile_stabilizing_hud.jpg" alt="Mobile Phone Stabilizing HUD Reticle" width="220" /> | Running directly in Brave on Android, the `15.4 MB` ONNX WASM pipeline displayed the live amber stabilizing reticle (`Face detected — stabilizing & verifying...`) over front camera video. |
| **4. Cross-Device Mobile Verification (`80% Match`)** | <img src="docs/evidence/17_v28_mobile_autodetect_granted_80pct.jpg" alt="Mobile Phone 80% Match Granted" width="220" /> | Achieved the exact same **`80% match`** confidence on Android hardware as Desktop Chrome (`80%`), stamping green `✓` and syncing cleanly online (`Online Synced`). |
| **5. Admin Provisional Queue (`Poses: 3`, `4Y` Track)** | <img src="docs/evidence/18_v28_admin_provisional_review.jpg" alt="Admin Portal Pending Gate Approval" width="420" /> | Actionable notification surfaced `#20268801` (`PROVISIONAL 24H`, `Poses: 3`, `Model: buffalo_sc_mbf_v1`, `ID Verified: Yes`) with configurable `1–7` year pass selector. |
| **6. Permanent Approval & RBAC Lock (`2030-12-01`)** | <img src="docs/evidence/19_v28_admin_approved_4y_validity.jpg" alt="Admin Approved 4-Year Pass Validity" width="420" /> | Approved permanently (`Valid Until: 2030-12-01 (4Y)`, `100 pts`); [`Access Roles`](docs/evidence/20_v28_admin_rbac_roles_verified.jpg) verified provisioned `mohamed.20268801@buc.edu.eg` locked cleanly to `Student`. |

> Full 20-item verification archive (Part 1 workstation + Part 2 cloud field captures + narrated walkthrough video): [`docs/evidence/README.md`](docs/evidence/README.md).

<details>
<summary><strong>📱 Mobile Viewport Check (390x844 Pixel 7) + Part 1 Local Workstation Proofs & Tutorial Video</strong></summary>

<br />

| Mobile Responsive PWA (`390x844` — Zero Horizontal Overflow) | Full HD Narrated Video Demo (`Part 1` Local Stack) |
| :---: | :--- |
| <img src="docs/media/v2_mobile_responsive.png" alt="Mobile Responsive BUC Login" width="260" /> | 🎥 Watch [`docs/evidence/attendance_ai_tutorial.mp4`](docs/evidence/attendance_ai_tutorial.mp4) and inspect archived proofs in [`docs/evidence/README.md`](docs/evidence/README.md):<br/>• [3-Pose Face Enrollment](docs/evidence/01_enroll_faces_3poses_success.jpg)<br/>• [Course Creation (`CS101`)](docs/evidence/02_create_course_screen.png)<br/>• [Classroom Camera Recognition](docs/evidence/06_take_attendance_camera_step.jpg)<br/>• [Empty Roster Defense (`Unknown faces: 1`)](docs/evidence/07_take_attendance_empty_roster_review.png)<br/>• [Biometric Match at 91% Confidence](docs/evidence/11_take_attendance_success_91pct.png)<br/>• [Lecturer Dashboard & CSV Export](docs/evidence/13_attendance_reports.png) |

</details>

---

## 🗄️ Database Schema & Security Governance

### Cloud Supabase Schema (`18` Tables · `12` Migrations · Zero `anon` `SECURITY DEFINER` Exposure)

```mermaid
erDiagram
    faculties ||--o{ majors : contains
    faculties ||--o{ courses : offers
    majors ||--o{ courses : scopes
    profiles ||--o| students : claims
    students ||--o{ face_enrollments : submits
    face_enrollments ||--o{ face_samples : stores_private_refs
    students ||--o{ face_embeddings : indexes_512d_hnsw
    courses ||--o{ class_sessions : schedules
    classrooms ||--o{ class_sessions : hosts
    classrooms ||--o{ camera_devices : monitors
    courses ||--o{ course_enrollments : rosters
    students ||--o{ course_enrollments : books_60_seats
    courses ||--o{ teaching_assignments : assigns
    profiles ||--o{ teaching_assignments : teaches
    class_sessions ||--o{ attendance_events : streams_cdc
    class_sessions ||--o{ attendance_records : computes_ladder
    students ||--o{ access_disputes : appeals
    profiles ||--o{ audit_logs : traces
```

<details>
<summary><strong>🛡️ View Security Hardening & Adversarial Pitfall Defense Matrix (Part 1 & Part 2)</strong></summary>

| Domain / Threat | Common Real-World Failure | Our Implemented Defense |
| :--- | :--- | :--- |
| **Role Escalation** | Client mutating `profiles.role` to `'admin'` via API | `private.prevent_role_self_escalation()` BEFORE UPDATE trigger rejects non-admin role writes; `ensure_user_profile` enforces `'student'` default. |
| **Student Record & Faculty Tampering** | Student manually raising `attendance_points` or switching Faculties via API | `private.protect_student_columns()` BEFORE UPDATE trigger locks `faculty_id`, `faculty`, `attendance_points`, `warning_level`, `enrollment_status`, `valid_until`, `membership_years`; `student_enroll_course_smart` blocks `FACULTY_MISMATCH`. |
| **Credential Provisioning & Expiry** | Storing plaintext passwords in DB or honoring graduated/expired campus passes | `operator_provisional_register` hashes passwords with `pgcrypto` bcrypt into `auth.users` & returns temporary password once; `match_and_record_crossing` + IndexedDB enforce `MEMBERSHIP_EXPIRED`. |
| **60-Seat Race Conditions** | Simultaneous course signups exceeding room `max_capacity = 60` | `pg_advisory_xact_lock` + `FOR UPDATE` inside `student_enroll_course_smart` guarantees strict serialized `seat_number` allocation. |
| **Vision Concurrency & XSS** | Unhandled Canvas/ORT locks or formula-injection payloads in CSV downloads | `withVisionLock()` serialized mutex inside [`modelLoader.ts`](web/src/lib/vision/modelLoader.ts); formula prefix neutralizing in [`csvExport.ts`](web/src/lib/csvExport.ts). |
| **Offline Roster Leak** | Plaintext student biometric vectors stored in `localStorage` | AES-GCM-256 encryption backed by a **non-extractable Web Crypto `CryptoKey`** in IndexedDB ([`cryptoStore.ts`](web/src/lib/offline/cryptoStore.ts)), wiped cleanly on sign-out. |
| **FastAPI Blocking & SQLite Locks (Part 1)** | CPU detection in `async def` freezes ASGI loop; concurrent writes lock SQLite | Standard thread-pooled `def` routes + Lifespan `app.state.face_engine` singleton + `PRAGMA journal_mode=WAL` (`busy_timeout=30000`). |

</details>

---

## 🧪 Automated Verification & CI Quality Gates

All test suites ran and passed cleanly against the latest live architecture:

| Verification Layer | Command Executed | Observed Result | Workflow File |
| :--- | :--- | :--- | :--- |
| **TypeScript & Static Lint** | `cd web && npm run typecheck && npm run lint` | `0` type errors · `0` ESLint errors/warnings | [`ci-web.yml`](.github/workflows/ci-web.yml) |
| **Edge AI ONNX vs Python Parity & Catalog Logic** | `cd web && npm test` (`vitest run`) | **`12 passed (4 files)`** — SCRFD + MobileFaceNet cosine **`0.998013`** (`>= 0.995` gate), strict faculty isolation (`0` cross-faculty bleed), dynamic `4–7Y` standing, ByteTrack, `AES-GCM-256` crypto | [`ci-web.yml`](.github/workflows/ci-web.yml) |
| **Production Bundle Compilation** | `cd web && npm run build` | Clean Next.js 16 Turbopack build (`10` App Router routes + Proxy middleware) | [`ci-web.yml`](.github/workflows/ci-web.yml) |
| **Live Production E2E (`Desktop + Pixel 7`)** | `E2E_BASE_URL=https://buc-ai-attendance.vercel.app npx playwright test` | **`8 passed`** — `.wasm` `application/wasm` MIME, `/models/*.onnx` bytes, `/api/login-config` `200`, 4-portal RBAC redirects, 100% EN/AR RTL isolation, `0` horizontal overflow | [`e2e.spec.ts`](web/tests/e2e.spec.ts) |
| **Authenticated 4-Portal Live Audit (`v2.8`)** | Playwright Chromium across `/login`, `/student`, `/teacher`, `/operator`, `/admin` | **`0` console/page errors**, Midnight Dark Mode, live Gate auto-detect + face stamp HUD, `17` Faculties (`4–7Y`) in Gate form, locked Student Faculty + Multi-Term filter, `1–7Y` Admin validity | [`login/page.tsx`](web/src/app/login/page.tsx) |
| **Python FastAPI + Streamlit + Edge Worker** | `pytest backend/tests edge-worker/tests -q` | **`101 passed`** across auth, matcher math, quality gates, SQLite concurrency & line crossing | [`ci-python.yml`](.github/workflows/ci-python.yml) |

---

## 📂 Repository Architecture Layout

```text
BUC AI Attendance/
├── .github/workflows/
│   ├── ci-web.yml                   # Automated TypeScript, ESLint, Vitest & Next.js build CI
│   └── ci-python.yml                # Automated Pytest suite for Part 1 & RTSP Edge Worker
├── web/                             # Part 2: Next.js 16 Smart Campus PWA (Vercel Root Directory)
│   ├── public/
│   │   ├── models/                  # det_500m.onnx (2.41 MB), w600k_mbf.onnx (12.99 MB), yolo11n.onnx (10.15 MB)
│   │   ├── ort/                     # WASM binaries copied cleanly during npm postinstall
│   │   └── sw.js                    # CacheFirst Edge AI Service Worker + Offline Gate Navigation
│   ├── src/
│   │   ├── app/                     # /login, /student, /student/enroll, /teacher, /operator, /admin, /api/login-config
│   │   ├── components/              # PortalNav, FaceEnrollCamera, Student/Teacher/Operator/Admin portals
│   │   ├── lib/
│   │   │   ├── academic/            # BUC 17-school 4–7Y standing generator & strict faculty/term filter
│   │   │   ├── audio/               # Lightweight Web Audio API gate verification & denial chimes
│   │   │   ├── i18n.ts              # 100% Bilingual EN/AR dictionary, role catalog & enum translators
│   │   │   ├── offline/             # AES-GCM-256 non-extractable Web Crypto store & offline outbox
│   │   │   ├── supabase/            # SSR/Middleware/Browser clients with cookie preservation
│   │   │   └── vision/              # SCRFD, MobileFaceNet, YOLO11n, Umeyama aligner, ByteTrack & quality gates
│   │   └── types/supabase.ts        # Generated database schema TypeScript types
│   └── tests/                       # Vitest ONNX parity + academic isolation + Playwright E2E tests
├── supabase/
│   └── migrations/                  # 12 idempotent SQL migrations (pgvector HNSW, 18 RLS tables, 17 schools, 139 multi-term courses, RPCs, triggers)
├── edge-worker/                     # Optional classroom corridor RTSP camera Python worker
├── backend/                         # Part 1: FastAPI REST backend, InsightFace buffalo_l singleton & SQLite WAL
├── frontend/                        # Part 1: Streamlit multi-page portal (BUC Warm Linen theme)
├── docs/
│   ├── media/                       # Hero SVG banner, animated Edge pipeline SVG, showcase GIF & live screenshots
│   └── evidence/                    # Archived Part 1 verification screenshots & Full HD tutorial video
├── AGENTS.md                        # Director-Executor engineering rules & architectural contract
└── LICENSE                          # MIT License
```

---

## 🚀 Quickstart (Local Development)

### Option A — Run Part 2 Cloud & Edge Web PWA (`web/`)

```bash
git clone https://github.com/markegyptian55-cloud/BUC-AI-Attendance.git
cd BUC-AI-Attendance/web
npm ci
```

Create `web/.env.local` (never commit secrets):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-publishable-or-anon-key
DEMO_SANDBOX_ENABLED=false
```

Start development or run verification:

```bash
npm run dev          # http://localhost:3000
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint check
npm test             # Vitest unit & ONNX parity suite
```

### Option B — Run Part 1 Standalone Local Workstation (`backend/` + `frontend/`)

<details>
<summary><strong>Expand Local FastAPI + Streamlit Setup Commands (Python 3.11)</strong></summary>

```powershell
# 1. Setup virtual environment & dependencies
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt

# 2. Configure local environment
Copy-Item .env.example .env

# 3. Seed local SQLite admin & lecturer accounts (admin/admin123, lecturer1/teach123)
python backend/scripts/create_user.py --seed-defaults

# 4. Terminal 1 — Start FastAPI backend (http://127.0.0.1:8000)
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

# 5. Terminal 2 — Start Streamlit academic UI (http://localhost:8501)
cd frontend
streamlit run Home.py --server.port 8501
```

</details>

---

## 👥 Project Credits & Engineering Governance

- **Lead Architect & Systems Engineer:** **Mohamed Mostafa Elbasyouni** — Faculty of Business, Badr University in Cairo (BUC)
- **Methodology:** Built under strict **Two-Tier Agentic Engineering Governance** ([`AGENTS.md`](AGENTS.md)), combining structured human approval gates, adversarial security/UI code audits, reproducible Python-to-WASM mathematical parity benchmarks, and automated E2E verification.
- **License:** Released under the [`MIT License`](LICENSE).
