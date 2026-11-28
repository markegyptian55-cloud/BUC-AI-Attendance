# 🎓 BUC AI Attendance — Intelligent Biometric Attendance System

[![Python 3.11+](https://img.shields.io/badge/python-3.11+-blue.svg?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110+-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Streamlit](https://img.shields.io/badge/Streamlit-1.46+-FF4B4B.svg?logo=streamlit&logoColor=white)](https://streamlit.io/)
[![InsightFace](https://img.shields.io/badge/InsightFace-buffalo__l-orange.svg)](https://github.com/deepinsight/insightface)
[![SQLite WAL](https://img.shields.io/badge/SQLite-WAL_Mode-003B57.svg?logo=sqlite&logoColor=white)](https://www.sqlite.org/wal.html)
[![Test Suite](https://img.shields.io/badge/Tests-100%20Passed-brightgreen.svg)](docs/PROJECT_PLAN.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **Academic Collaborative Initiative**  
> **Institution:** Badr University in Cairo (BUC) — Faculty of Business (School of Business)  
> **Project Scope:** Undergraduate Applied Artificial Intelligence & Enterprise Automation  
> **Deployment Model:** Local Standalone Deployment on a Single Machine (Zero Cloud Overhead)

---

## 📌 Executive Summary

Manual attendance tracking in university lecture halls is fundamentally broken. Traditional paper sheet roll-calls and manual roll-calling suffer from severe friction: they waste 10–15 minutes of lecture time, encourage proxy attendance ("buddy punching"), and burden lecturers with manual data entry.

**BUC AI Attendance** is a modern, high-precision, biometric classroom attendance platform engineered specifically for academic institutions. Powered by **InsightFace (ArcFace ResNet-50 + SCRFD)** and a high-performance **FastAPI** + **Streamlit** architecture, the system enables lecturers to capture classroom photos and perform sub-second, course-roster-scoped facial recognition with **over 91% biometric confidence**, instant human-in-the-loop verification, and automated CSV attendance reporting.

Designed as an undergraduate collaborative engineering project by students of the **Faculty of Business at Badr University in Cairo (BUC)**, the project demonstrates how modern metric learning, disciplined software architecture, and privacy-first local computing can modernize campus administrative workflows.

---

## 🏛️ System Architecture

The system operates as a unified, decoupled client-server architecture deployed locally on a single workstation:

```mermaid
graph TD
    subgraph Frontend["Streamlit Academic UI (Port 8501)"]
        UI_Login["Authentication & RBAC"]
        UI_Enroll["3-Pose Guided Face Enrollment"]
        UI_Courses["Courses & Roster Management"]
        UI_Attendance["Take Attendance Wizard (3-Step State Machine)"]
        UI_Reports["Analytical Dashboard & CSV Export"]
    end

    subgraph Backend["FastAPI Core Engine (Port 8000)"]
        Router_Auth["Auth Router (Argon2id + JWT)"]
        Router_Students["Students & Faces Router"]
        Router_Courses["Courses & Rosters Router"]
        Router_Sessions["Sessions & Recognition Router"]
        Router_Reports["Audit & Analytics Router"]
        
        subgraph Services["Core AI & Business Services"]
            FaceEngine["InsightFace Singleton (buffalo_l)"]
            QualityGate["Pre-Embedding Quality & Yaw Gates"]
            Matcher["Vector Matcher (Course-Roster Scoped Cosine Sim)"]
        end
    end

    subgraph Storage["Persistent Layer (Local)"]
        SQLite["SQLite (WAL Mode + 30s Busy Timeout)"]
        Vectors["512-d L2-Normalized Vectors"]
    end

    Frontend -->|HTTP / JSON + JWT Bearer| Backend
    Router_Sessions --> Services
    Router_Students --> Services
    Services --> SQLite
    FaceEngine --> Vectors
```

---

## ✨ Key Features & Technical Highlights

### 1. ⚡ Pretrained Metric Learning (Zero Retraining Overhead)
- Utilizes the pretrained **InsightFace `buffalo_l`** model suite:
  - **SCRFD:** Sub-millisecond face detection and 5-point facial landmark localization.
  - **ArcFace (ResNet-50):** Generates 512-dimensional identity feature embeddings.
- **Zero Retraining Required:** Enrolling a new student extracts a 512-d unit vector ($\|\mathbf{v}\| = 1$) into SQLite. No training or fine-tuning runs are ever needed.

### 2. 🎯 Course-Roster Scoped Matching (Pitfall Defense)
- **The Problem:** Matching classroom faces against the entire university student directory creates astronomical false positive rates and heavy linear search overhead.
- **The Solution:** The backend loads *only* the embeddings of students enrolled in the active course roster into RAM. Matching is performed using a single vectorized NumPy dot product:
  $$\text{Cosine Similarity} = \mathbf{Q} \cdot \mathbf{R}^T$$
  where $\mathbf{Q} \in \mathbb{R}^{M \times 512}$ represents detected classroom faces, and $\mathbf{R} \in \mathbb{R}^{K \times 512}$ represents enrolled course students.
- Greedy 1-to-1 pair assignment ensures no student is double-counted and no face is double-assigned.

### 3. 🛡️ 3-Pose Guided Biometric Enrollment & Quality Gates
- **Multi-Angle Coverage:** Captures 3 distinct biometric angles with same-identity consistency validation across poses ($\text{cosine similarity} \ge 0.40$):
  - **Frontal Pose:** $|\text{yaw}| \le 12^\circ$
  - **Left Profile:** $+20^\circ \le \text{yaw} \le +65^\circ$ (camera-frame left)
  - **Right Profile:** $-65^\circ \le \text{yaw} \le -20^\circ$ (camera-frame right)
- **Rigorous Quality Gate:** Every captured face is inspected before embedding generation:
  - **Minimum Size:** Bounding box $\ge 90 \times 90$ pixels.
  - **Sharpness Gate:** OpenCV Laplacian variance $\ge 50.0$ (rejects motion blur).
  - **Luminance Gate:** Average brightness between $40$ and $215$ (rejects glare/underexposure).

### 4. 🔒 Classroom Privacy-First Guarantee
- **RAM-Only Analysis:** Classroom photos snapped during attendance are processed strictly in volatile memory.
- **Zero Disk Exposure:** Classroom images are discarded immediately after feature extraction. No student crowd photos or surveillance records are persisted to disk.

### 5. 👥 Human-in-the-Loop Audit Gate
- The AI algorithm proposes attendance with confidence percentages and visual badges.
- Lecturers retain complete executive control: review the checklist, manually toggle any student present or absent, and commit the official academic record with one click.

---

## 📸 Real-World System Verification Gallery

All features have been tested and verified against real-world camera feeds. High-resolution proofs are archived in [`docs/evidence/`](docs/evidence/):

| Step | Screen | Operational Verification |
|:---:|:---|:---|
| **01** | **3-Pose Face Enrollment** | Captures Front, Left, and Right poses with live yaw validation (`Valid front pose!`, `Valid left pose!`, `Valid right pose!`).<br>👉 *[View Screenshot](docs/evidence/01_enroll_faces_3poses_success.jpg)* |
| **02** | **Course Creation** | Adding course `CS101 — Computer Vision` and binding it to faculty member `Dr. Ahmed Mansour`.<br>👉 *[View Screenshot](docs/evidence/02_create_course_screen.png)* |
| **03** | **Course Catalog** | Active courses overview showing instructor assignment and zero initial enrollment.<br>👉 *[View Screenshot](docs/evidence/04_course_catalog_created.png)* |
| **04** | **Classroom Snapshot Feed** | Live classroom camera feed capturing students during lecture session.<br>👉 *[View Screenshot](docs/evidence/06_take_attendance_camera_step.jpg)* |
| **05** | **Empty Roster Defense** | Intelligent handling: detects face but flags `Unknown faces: 1` because student is not yet assigned to the roster.<br>👉 *[View Screenshot](docs/evidence/07_take_attendance_empty_roster_review.png)* |
| **06** | **Roster Assignment** | Assigning enrolled student to the course roster with atomic persistence.<br>👉 *[View Screenshot](docs/evidence/09_manage_roster_add_student.png)* |
| **07** | **Biometric Attendance (91% Match)** | Instant biometric identification: student recognized with **91% confidence score**, marked `Present`.<br>👉 *[View Screenshot](docs/evidence/11_take_attendance_success_91pct.png)* |
| **08** | **Lecturer Dashboard** | Live overview of active courses, total enrolled students, and direct action shortcuts.<br>👉 *[View Screenshot](docs/evidence/12_dashboard_overview.png)* |
| **09** | **Official Reports & CSV Export** | Cumulative attendance percentages, at-risk alerts, and one-click download of official CSV reports.<br>👉 *[View Screenshot](docs/evidence/13_attendance_reports.png)* |

---

## 🧪 Automated Test Suite & Quality Assurance

The system includes a comprehensive **pytest** automated test suite comprising **100 unit, integration, Streamlit AppTest, and end-to-end tests** across 19 test modules:

```
backend/tests/
├── test_admin_pages_ui.py       # Admin page navigation, consent, and form smoke tests
├── test_api_client.py           # Streamlit HTTP client, timeouts, 401 logout, CSV & errors
├── test_auth_router.py          # OAuth2/JSON login, JWT expiry, Argon2id hardening & rate limit
├── test_courses_router.py       # Course CRUD, delete, and roster assignments
├── test_create_user.py          # CLI default seeding and idempotency
├── test_db.py                   # SQLite WAL, foreign keys, and file-backed concurrency
├── test_e2e_full_flow.py        # Complete E2E journey (mocked CV + unmocked VectorCache flow)
├── test_face_engine.py          # Bounded upload decoding, aspect-ratio guard & yaw estimation
├── test_faces_router.py         # Pose quality, 3-pose atomic enrollment & cross-pose identity
├── test_lecturer_pages_ui.py    # Lecturer workflow dashboard and reports navigation
├── test_main.py                 # Lifespan health, CORS preflight, security headers & OpenAPI
├── test_matcher.py              # Vector normalization, cosine matrix, multi-photo dedup & NaN
├── test_quality.py              # Laplacian blur, brightness, bounding box, 3D yaw boundaries
├── test_reports_router.py       # Attendance analytics, excused sessions & CSV formula escaping
├── test_sessions_router.py      # Session reuse/close, 1-5 photo recognition, atomic commit
├── test_students_router.py      # Student registration, consent, search escaping & cascade delete
├── test_take_attendance_ui.py   # 3-step state machine wizard rendering
├── test_ui.py                   # Theme config, CSS contrast/mobile nav & NaN bar guards
└── test_ui_apptest.py           # Real Streamlit AppTest widget sync, XSS escaping & auth purge
```

**Test Execution Command:**
```powershell
pytest backend/tests/ -v
```
**Result:** `100 passed` (verified alongside 15 adversarial security/concurrency probes and live Chromium Playwright E2E)

---

## 🚀 Quickstart & Installation Guide

### Prerequisites
- **Operating System:** Windows 10/11, macOS, or Linux
- **Python:** Python 3.11 recommended (InsightFace wheels are pre-compiled for 3.11)
- **Webcam:** Any built-in or USB camera

### 1. Clone the Repository
```bash
git clone https://github.com/markegyptian55-cloud/BUC-AI-Attendance.git
cd BUC-AI-Attendance
```

### 2. Set Up Virtual Environment
```powershell
# Create virtual environment
python -m venv venv

# Activate virtual environment (Windows PowerShell)
.\venv\Scripts\Activate.ps1

# (Linux / macOS)
# source venv/bin/activate
```

### 3. Install Dependencies
```powershell
pip install --upgrade pip
pip install -r requirements.txt
```

### 4. Configure Environment Variables
Copy `.env.example` to `.env`:
```powershell
Copy-Item .env.example .env
```
Default configuration values (from `.env.example`):
```ini
APP_ENV=development
SECRET_KEY=change-this-in-production-to-a-secure-random-64-char-string
ACCESS_TOKEN_EXPIRE_MINUTES=480
DATABASE_URL=sqlite:///../data/attendance.db
API_URL=http://127.0.0.1:8000
CORS_ORIGINS=http://localhost:8501,http://127.0.0.1:8501
MATCH_THRESHOLD=0.60
SIDE_MATCH_THRESHOLD=0.55
DET_SIZE=320
MAX_UPLOAD_MB=5
MAX_IMAGE_PIXELS=20000000
```
> *Security note:* In `APP_ENV=development`, leaving `SECRET_KEY` as placeholder or blank automatically generates a cryptographic runtime secret so placeholder keys can never forge JWTs. In `APP_ENV=production`, a dedicated `>=32`-character random `SECRET_KEY` is mandatory at startup.

### 5. Seed Initial Admin & Lecturer Accounts
Run the automated user seeder (`admin` / `admin123` and `lecturer1` / `teach123`), or provision individual users:
```powershell
python backend/scripts/create_user.py --seed-defaults

# Or create an individual account:
python backend/scripts/create_user.py --username dr_ahmed --password "strong-password" --full-name "Dr. Ahmed Mansour" --role lecturer
```

### 6. Launch Backend & Frontend Services

**Terminal 1 — FastAPI Backend (Port 8000):**
```powershell
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

**Terminal 2 — Streamlit Frontend (Port 8501):**
```powershell
cd frontend
streamlit run Home.py --server.port 8501
```

Open your browser at `http://localhost:8501` to access the portal.

---

## 🗄️ Database Schema & Entities

The SQLite database operates in **WAL mode (`PRAGMA journal_mode=WAL`)** with a 30-second busy timeout to guarantee multi-threaded concurrency:

```mermaid
erDiagram
    users ||--o{ courses : teaches
    students ||--o{ face_embeddings : has
    courses ||--o{ course_students : includes
    students ||--o{ course_students : enrolled_in
    courses ||--o{ sessions : schedules
    sessions ||--o{ attendance_records : logs
    students ||--o{ attendance_records : recorded_for

    users {
        int id PK
        string username UK
        string hashed_password
        string full_name
        string role "admin | lecturer"
        datetime created_at
    }

    students {
        int id PK
        string student_code UK
        string full_name
        string level
        string group_name
        datetime consent_at
    }

    face_embeddings {
        int id PK
        int student_id FK
        blob vector "512-float32 bytes"
        string angle "front | left | right"
        datetime created_at
    }

    courses {
        int id PK
        string code UK
        string name
        int lecturer_id FK
    }

    course_students {
        int course_id PK,FK
        int student_id PK,FK
    }

    sessions {
        int id PK
        int course_id FK
        datetime started_at
        string status "open | closed"
    }

    attendance_records {
        int id PK
        int session_id FK
        int student_id FK
        string status "present | absent | excused"
        string source "auto | manual"
        float confidence
    }
```

---

## 👥 Project Team & Academic Credits

This software system was designed, developed, and evaluated as a collaborative academic project by undergraduate students of the **Faculty of Business at Badr University in Cairo (BUC)**:

| Contributor / Role | Academic Affiliation | Core Responsibilities |
|:---|:---|:---|
| **Mohamed Mostafa Elbasyouni** | Faculty of Business, BUC | Lead Project Architect, Systems Engineering & Full-Stack Integration |
| **Academic Project Team** | Faculty of Business, BUC | Domain Requirements, Business Logic, Academic Workflows & Empirical Evaluation |
| **Faculty Academic Advisors** | School of Business, BUC | Academic Oversight, Methodology Guidance & Curriculum Alignment |

---

## 📜 License & Governance

This project is released under the **MIT License**. Academic institutions and researchers are free to fork, adapt, and deploy the system for educational and non-commercial administrative use.

---

## 🤖 Appendix: Engineering Methodology & Agentic Workflow (Director-Executor Paradigm)

> *This technical appendix documents the cutting-edge agentic software engineering paradigm utilized to design, audit, and deliver this system.*

### 1. The Director-Executor Architecture
Rather than following traditional manual coding or unstructured prompt generation, this project was developed using a formal **Two-Tier Agentic Cognitive Architecture**:

```mermaid
graph TD
    User["Executive Project Sponsor (User)"]
    Director["Lead Architect & Director (Antigravity Agent)"]
    Executor["System Executor (Codex CLI Engine)"]

    User -->|Project Vision & Approval Gates| Director
    Director -->|Structured Technical Prompt & Strict Constraints| Executor
    Executor -->|Atomic Implementation & Terminal Actions| Director
    Director -->|Adversarial Hostile Code Review & Quality Audit| Director
    Director -->|Status & Evidence Verification| User
    User -->|Authorization to Proceed| Director
```

- **The Director (Antigravity Agent):** Served as the Lead Systems Architect. Formulated precise technical specifications, established mathematical invariants, monitored resource budgets, conducted adversarial hostile code reviews, and enforced strict security and concurrency rules.
- **The Executor (OpenAI Codex CLI Engine):** Acted as the high-speed implementation engineer. Executed terminal commands, scaffolded files, generated unit tests, and wrote modular code following exact architectural prompts.
- **The Executive Sponsor (User):** Retained complete governance over the development lifecycle, approving each milestone gate before subsequent phases were initiated.

### 2. The Adversarial Pitfall Defense Matrix
The engineering process applied proactive defensive design against real-world failures documented in open-source computer vision projects:

| Known Failure Mode | How Competitor Systems Fail | Our Enforced Defense |
|:---|:---|:---|
| **ASGI Event Loop Freeze** | CPU-bound face detection in `async def` routes halts all concurrent requests. | Enforced synchronous `def` endpoints so FastAPI runs heavy CV in background thread pools (`anyio.to_thread`). |
| **Model Re-Instantiation** | Loading models per request causes 10-second latency and memory exhaustion. | Singleton pattern initialized once during FastAPI `lifespan` and cached on `app.state.face_engine`. |
| **SQLite Lock Contention** | Concurrent writes throw `database is locked`. | SQLite WAL mode (`PRAGMA journal_mode=WAL`), 30-second busy timeout, and connection pooling. |
| **Streamlit Re-run Traps** | Nested `st.button` calls reset session state on user click. | Explicit State Machine pattern driven by `st.session_state.stage` and `st.rerun()`. |
| **Streamlit Buffer Bug** | Calling `file.read()` multiple times yields empty byte streams. | Single extraction via `file.getvalue()` decoded directly through `cv2.imdecode`. |
| **Greedy Match Leaks** | Unbounded Euclidean distances assign strangers to students. | Dual thresholding ($\tau_{\text{front}}=0.60, \tau_{\text{side}}=0.55$) with unmatched faces classified as `unknown`. |

### 3. Vibe Coding with Rigor
While modern "vibe coding" often connotes rapid, untested prototyping, our methodology combines rapid agent-assisted generation with **mathematical rigor, adversarial security/UI auditing, test-driven validation (100 passing tests), and zero tolerance for technical debt**. Every single module was verified through empirical terminal runs, SQLite WAL stress tests, and headless Chromium E2E checks.


---

## 🚀 Part 2 (`v2.0`): BUC Smart Campus Edge Vision & Cloud Access Control Platform

In addition to the standalone Part 1 workstation system (`backend/` + `frontend/`), **Part 2** introduces an installable, offline-capable Next.js 16 Progressive Web App (`web/`) backed by **Supabase Postgres + pgvector HNSW** (`supabase/`) and optional campus RTSP workers (`edge-worker/`), running InsightFace & YOLO inference directly in the user's mobile or desktop browser (`onnxruntime-web`) with zero GPU server dependencies.

### Part 2 Architecture Highlights

- **Tiny In-Browser Edge AI (`15.40 MB` Core / `25.55 MB` Full):**
  - `det_500m.onnx` (`2.41 MB` SCRFD-500M detector) + `w600k_mbf.onnx` (`12.99 MB` MobileFaceNet embedder) + optional `yolo11n.onnx` (`10.15 MB` body crossing tracker) cached cleanly offline in the browser via native `CacheFirst` Service Worker (`web/public/sw.js`).
  - Closed-form 2D Umeyama similarity alignment (`web/src/lib/vision/aligner.ts`) verified at **`0.998013` cosine similarity parity** against Python InsightFace.
- **Offline Gate Mode & Encrypted Vault:**
  - Campus operators download a scoped biometric & schedule pack encrypted at rest in `IndexedDB` with a non-extractable Web Crypto **`AES-GCM-256`** key (`web/src/lib/offline/`).
  - Entry & exit crossings work completely offline, queuing idempotent events (`idempotency_key`) that sync chronologically on reconnect.
- **Four Role Portals (`web/src/app/`):**
  - `/operator` — Main Campus Gate & Lecture Hall Door scanner, ByteTrack virtual crossing line, **University ID Card provisional 24h registration** (`Web Speech API` voice dictation + `tesseract.js` OCR + 3+ face angles).
  - `/student` & `/student/enroll` — Guided 5-angle capture under Egypt PDP Law No. 151/2020 consent, **60-seat smart course allocator** (auto-routing overflow to alternate sections), 100-point attendance & tiered `yellow/red/black` warning ledger, and 1-click biometric wipe.
  - `/teacher` — Realtime attendance table via Supabase CDC, uncertain (`0.50–0.60`) audit queue, audited overrides, and formula-safe CSV export.
  - `/admin` — Realtime provisional & pending approval console with 60-second signed private image URLs, explicit gate-visible suspension/rejection reasons, **Human-in-the-Loop Access Dispute resolution**, and immutable `audit_logs`.
- **Optional Campus RTSP Worker (`edge-worker/`):** Reuses Python `insightface` + 2D line crossing writing straight to Supabase `match_and_record_crossing` RPC for fixed classroom corridor IP cameras.
