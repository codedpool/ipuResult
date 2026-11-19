# IPU Result Portal

A result portal for GGSIP University. Students look up their marksheet by
enrollment number; the examination office uploads the university's result PDFs,
publishes the parsed records to a database, and corrects any record that was
parsed wrongly.

The PDFs GGSIPU publishes are a fixed-layout text dump, not tabular data — so
extracting them needs a dedicated Python service. This repo holds both halves:
a pure-frontend Next.js app and a FastAPI backend that owns parsing, the API,
and all database access.

```text
client/                     Next.js 15 app — UI only; proxies /api/* to server/
├── app/                    pages (/, /admin, /admin/login)
├── components/             ResultViewer, AdminConsole, AdminUpload, AdminEdit
└── middleware.js           gates /admin by asking the backend to validate
                            the session cookie — no secrets in the frontend

server/                     FastAPI backend — API, auth, DB access, PDF parsing
├── prisma/                 schema.prisma — Prisma CLI runs migrations from here
├── app/
│   ├── main.py             app wiring (routers, CORS)
│   ├── config.py           env loading (server/.env)
│   ├── auth.py             login/logout, HMAC-signed session cookie
│   ├── db.py, models.py    SQLAlchemy against the Prisma-managed tables
│   ├── grading.py          grade points, SGPA/CGPA recompute
│   ├── serializers.py      Prisma-shaped JSON for the frontend
│   ├── result_parser.py    IPUResultParser — the PDF layout handling
│   └── routes/             results, batch_info, excel, admin_edit, ingest
├── tests/
├── data/
│   ├── input/              source PDFs (gitignored)
│   └── output/             generated JSON/CSV (gitignored)
├── .env.example
└── requirements.txt
```

## What it does

**Public** — `client/app/page.jsx`

- Look up a student by enrollment number and see every paper, semester by semester;
  latest reappear attempts are used for the main result, with attempt history available
- Internal / external / total marks, grade and credits per paper
- SGPA per semester and a running CGPA (shown as “CGPA”)
- Full record/semester print view and downloadable semester grade-sheet PDF
  with student, institution, exam, marks, credit, grade-point and cumulative GPA
  details. Downloaded PDFs are clearly marked as unofficial student copies.

**Analytics** — `client/app/stats/page.jsx` and `client/app/simulator/page.jsx`

- **Batch statistics** (`/stats`) — average SGPA per semester, average CGPA, pass
  percentage (best attempt per paper), grade distribution, CGPA distribution and
  % above 8/9. Filter by batch, college, branch and section. Top/bottom-10
  performer lists appear only for a signed-in admin.
- **CGPA simulator** (`/simulator`) — enter expected grades or marks for upcoming
  papers and see the projected SGPA/CGPA, optionally combined with the stored
  record for an enrollment number.

**Admin** — `client/app/admin/page.jsx`, protected by a username/password login

- **Upload & publish** — upload a result PDF; the server parses it in the
  background, shows a summary to review, then publishes to the database
  entirely server-side with live progress (the tab can close mid-publish)
- **Export** — download a batch's results as Excel, either one semester or all
- **Edit a record** — look up a student, correct a wrongly parsed detail;
  editing marks recomputes that semester's SGPA and the CGPA automatically
- **Maintain student records** — maintain regular/not-promoted status and, for
  not-promoted students, their current class/cohort; map an old roll number to a
  student's new roll number; add marks for a selected student
- **Sections** — import a CSV roster (`name`, `enrollment_number`, `branch`,
  `section`) to create or reuse sections and map existing students automatically;
  view each roster or assign students manually. College and batch come from the
  student's result record, and the CSV branch must match that student's branch.
- **Branch and college admin management** — Super Admins can add branches and
  create college admin accounts. College admins are scoped to their own college.
- **Natural Language SQL Academic Assistant** — ask questions about the results
  in plain English; a Groq-hosted model (default `openai/gpt-oss-120b`, set
  `GROQ_API_KEY` in `server/.env`) answers by running validated, read-only SQL
  (SELECT-only, read-only transaction, statement timeout, 50-row cap) and every
  executed query is shown alongside the answer

### Admin authentication

The Super Admin credentials live in `server/.env` (`ADMIN_USERNAME` /
`ADMIN_PASSWORD`). Super Admins can create college-scoped admin accounts from
the console. A successful login sets an HMAC-signed, HttpOnly session cookie
(7-day expiry, signed with `AUTH_SECRET`). FastAPI enforces authentication and
college scope on admin API routes;
`client/middleware.js` gates the /admin pages by forwarding the cookie to
`GET /api/auth/me` and acting on the answer, so the frontend holds no secrets.

## How a result gets in

```text
  Result PDF  (6-85 MB, ~8,000 students)
      │
      ▼
  POST /api/ingest            upload once; the server parses in a
      │                       background thread (state: parsing)
      ▼
  GET /api/ingest/{job}       poll until "parsed"; review the summary
      │
      ▼
  POST /api/ingest/{job}/publish
      │                       bulk upserts in 500-student chunks:
      ▼                       colleges, programmes, batches, exam sessions,
  TiDB / MySQL                papers, results, SGPA, CGPA
```

Everything happens inside the FastAPI process — the parsed JSON (~27 MB for a
big PDF) never leaves the server. The browser uploads one file and polls small
status payloads.

## Requirements

- Node.js 18.18+
- Python 3.12+
- TiDB Cloud (MySQL compatible; the application and Prisma schema use MySQL)

## Setup

### server (the backend — required)

```bash
cd server
python -m venv venv && venv\Scripts\activate     # PowerShell
pip install -r requirements.txt
```

Copy `.env.example` to `.env` and fill in `DATABASE_URL_MYSQL`, `ADMIN_USERNAME`,
`ADMIN_PASSWORD`, and `AUTH_SECRET` (generate one:
`python -c "import secrets; print(secrets.token_hex(32))"`). Apply the schema
(Prisma owns migrations; it reads `DATABASE_URL_MYSQL` from `server/.env`):

```bash
npx prisma@6 db push --skip-generate
```

Then:

```bash
uvicorn app.main:app --port 8000
```

The parser also runs standalone:

```bash
python -m app.result_parser result.pdf          # resolved from data/input/
python -m app.result_parser /some/other/file.pdf
```

Both commands run from `server/`. Drop source PDFs in `data/input/`; parsed
JSON and CSV are written to `data/output/`. Both directories are gitignored —
a single PDF and its output run to tens of megabytes.

### client (the frontend)

```bash
cd client
npm install
```

Create `client/.env` — the frontend's only configuration is where the
backend lives:

```ini
# where the FastAPI backend runs; /api/* is proxied there
API_URL="http://localhost:8000"
```

```bash
npm run dev
```


[http://localhost:3000](http://localhost:3000) for the student lookup,
[/admin](http://localhost:3000/admin) for the console (redirects to
/admin/login until you sign in).

## Deployment

`client/` deploys to Vercel with the project's Root Directory set to `client`.
The only env var it needs is `API_URL` (the deployed backend's URL).

`server/` must be deployed for the site to work — every `/api/*` request
proxies to it. Any host that runs uvicorn works (Railway, Render, Fly, a VM).
Set the same env vars as local (`server/.env.example`) and `COOKIE_SECURE=1`
behind HTTPS. Ingest jobs are held in process memory, so run a single
process (no multi-worker uvicorn) or publishing state won't be visible
across workers.

## API

All routes are served by `server/` (FastAPI). The client proxies `/api/*` to
it via a rewrite in `next.config.mjs`, so browser requests stay same-origin.

| Route | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/api/result/{rollno}` | GET | public | Full record for one enrollment number — papers, exam sessions, SGPA history |
| `/api/result/{rollno}/marksheet/{semester}` | GET | public | Download a print-ready, unofficial semester grade-sheet PDF |
| `/api/batch-info` | GET | public | Batch years, semesters, colleges, branches and sections for statistics filters |
| `/api/auth/login` | POST | public | `{username, password}` → sets the session cookie |
| `/api/auth/logout` | POST | public | Clears the session cookie |
| `/api/auth/me` | GET | public | `{authenticated, username}` |
| `/api/ingest` | POST | admin | Upload a result PDF; starts a background parse job |
| `/api/ingest/{job_id}` | GET | admin | Job state, review summary, publish progress |
| `/api/ingest/{job_id}/publish` | POST | admin | Write the parsed records to the database |
| `/api/admin/edit` | POST | admin | Edit student/result fields, maintain status/current cohort, map roll numbers, or add marks |
| `/api/admin/sections` | POST | admin | Create a section |
| `/api/admin/sections/assign` | POST | admin | Bulk-assign students to a section |
| `/api/admin/sections/import-csv` | POST | admin | Create/reuse sections and map existing students from a CSV roster |
| `/api/admin/sections/{section_id}/students` | GET | admin | List students assigned to a section |
| `/api/stats/sections` | GET | public | Section choices and student counts for a batch |
| `/api/admin/branch-options` | GET | admin | Branch choices for admin forms |
| `/api/admin/branches` | POST | Super Admin | Add a branch |
| `/api/auth/college-admins` | GET/POST | Super Admin | List or create college admin accounts |
| `/api/download-excel` | GET | admin | `?batch=YYYY&semester=N`, or `&downloadAll=true` for the whole batch |
| `/api/stats` | GET | public* | Batch aggregates; filter with batch, college, branch and section; *top/bottom performers only with an admin session |
| `/api/cgpa-simulator` | POST | public | what-if papers → projected SGPA/CGPA (optionally combined with a stored record) |
| `/api/admin/chat` | POST | admin | Natural Language SQL Academic Assistant (Groq) — plain-English question → read-only SQL → answer |

## Data model

Defined in `server/prisma/schema.prisma`; `server/app/models.py` mirrors it
with SQLAlchemy and must be kept in sync. Prisma remains the source of truth
for migrations (run `npx prisma@6 db push --skip-generate` from `server/`).

`College`, `Programme`, `Batch`, `Branch`, `Section` and `Paper` are the lookups.
A `Student` belongs to its college, programme and batch, and can be assigned a
branch and section. `MasterStudent` stores the student's maintained status and,
when applicable, current class/cohort. An `ExamSession` identifies one declared result (exam
name + programme + semester + batch). A `StudentResult` is one paper's marks for
one student in one exam session — unique on that triple, so re-publishing the
same PDF updates rather than duplicates. `StudentSgpa` holds per-semester SGPA;
`Student.cgpa` is the credit-weighted average across them.

### TiDB/MySQL notes

- **Idempotent.** Everything is upserted on natural keys, and a student's results
  for an exam session are deleted and rewritten as a unit. Re-uploading is safe.
- **Bulk.** Students are written in 500-row chunks — one multi-row upsert per
  entity per chunk — so a full PDF publishes in a handful of statements instead
  of per-student round-trips.
- Configure `DATABASE_ENGINE=mysql` and `DATABASE_URL_MYSQL` for TiDB/MySQL.
  The connection URL should include TiDB Cloud's required TLS option; the
  example uses `sslaccept=strict` for Prisma.
- **Semester spellings.** The same semester appears as `"01"` in some PDFs and
  `"1"` in others. `batch-info` coalesces them for display, and `download-excel`
  matches every variant so a request for `"1"` still finds results filed as `"01"`.

## Grading

Grade points: `O` 10, `A+` 9, `A` 8, `B+` 7, `B` 6, `C` 5, `P` 4, `F` 0. When a
grade is missing, points fall back to total marks (90+ → 10, 75+ → 9, 65+ → 8,
55+ → 7, 50+ → 6, 45+ → 5, 40+ → 4, else 0). SGPA is credit-weighted over a
semester's papers; CGPA is credit-weighted over the semesters.

## History

`server/` was previously a standalone repository at
[codedpool/ipu-result-parser](https://github.com/codedpool/ipu-result-parser),
merged here as a squashed subtree. Its full commit history remains in that repo.
It originally only parsed PDFs; the API routes and database access moved here
from `client/` when it became the single backend.

## Stack

Next.js 15 (App Router, Turbopack) · React 19 · Tailwind CSS 4 · FastAPI ·
SQLAlchemy 2 · TiDB/MySQL · Prisma (migrations) · PyMuPDF · pandas · openpyxl

## Remaining work

- Populate student status and current class/cohort values in the database. Existing
  rows are not assigned automatically; admins maintain these through the console.
- Create sections and assign students before section-wise analytics can show
  meaningful cohort statistics. Existing section assignments are currently empty.
- Create college admin accounts through the Super Admin console where needed.
- Add “Extra Time” classification for passout students who reappear. This is
  intentionally deferred for now.
- Exercise PDF upload, review and publish with representative source PDFs against
  the intended TiDB database before relying on that workflow in production.

The checked local configuration points to TiDB's `test` database. Production
database settings are environment-specific and are not updated by this README or
by local configuration changes.

