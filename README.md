# IPU Result Portal

A result portal for GGSIP University. Students look up their marksheet by
enrollment number; the examination office uploads the university's result PDFs,
publishes the parsed records to a database, and corrects any record that was
parsed wrongly.

The PDFs GGSIPU publishes are a fixed-layout text dump, not tabular data — so
extracting them needs a dedicated Python service. This repo holds both halves.

```text
client/                     Next.js 15 app — UI, API routes, Prisma, schema
└── app/, components/, prisma/, lib/

server/                     FastAPI service — parses a result PDF into JSON
├── app/
│   ├── main.py             FastAPI app, POST /parse
│   └── result_parser.py    IPUResultParser — the PDF layout handling
├── tests/
├── data/
│   ├── input/              source PDFs (gitignored)
│   └── output/             generated JSON/CSV (gitignored)
└── requirements.txt
```

> **Note on naming.** Today `client/` is full-stack: it owns the API routes and
> all database access, while `server/` only converts PDFs. The names anticipate
> moving the backend work into `server/` so it becomes the single backend. Until
> that happens, read `client/` as "the web app" and `server/` as "the parser".

## What it does

**Public** — `client/app/page.jsx`

- Look up a student by enrollment number and see every paper, semester by semester
- Internal / external / total marks, grade and credits per paper
- SGPA per semester and a running CGPA

**Admin** — `client/app/admin/page.jsx`

- **Upload & publish** — send a result PDF to the parser, review the parsed
  JSON, then publish it to the database in chunks with live progress
- **Export** — download a batch's results as Excel, either one semester or all
- **Edit a record** — look up a student, correct a wrongly parsed detail;
  editing marks recomputes that semester's SGPA and the CGPA automatically

There is no authentication on `/admin` yet — it is protected only by being an
unlinked route. Put it behind auth before deploying anywhere public.

## How a result gets in

```text
  Result PDF  (6-85 MB, ~8,000 students)
      │
      ▼
  server/  POST :8000/parse          FastAPI + PyMuPDF
      │
      │ parsed JSON (~27 MB)
      ▼
  client/  POST /api/push-to-db      posted in 75-student chunks
      │                              upserts colleges, programmes, batches,
      ▼                              exam sessions, papers, results, SGPA, CGPA
  PostgreSQL (Prisma)
      │
      ├── /api/result/[rollno]   public marksheet lookup
      ├── /api/admin/edit        correct a record, recompute SGPA/CGPA
      ├── /api/batch-info        batches and their semesters
      └── /api/download-excel    batch export as .xlsx
```

The parsed JSON currently round-trips through the browser, which is why ingest
is chunked into ~107 sequential requests and why the tab has to stay open. That
is the next thing to fix — see [Planned](#planned).

## Requirements

- Node.js 18.18+
- Python 3.12
- PostgreSQL (the deployed instance runs on Neon)

## Setup

### client

```bash
cd client
npm install
```

Create `client/.env`:

```ini
DATABASE_URL="postgresql://user:password@host:5432/ipu_results"
```

Apply the schema and generate the client:

```bash
npx prisma migrate dev     # or `npx prisma db push` against an existing database
npx prisma generate
npm run dev
```

[http://localhost:3000](http://localhost:3000) for the student lookup,
[/admin](http://localhost:3000/admin) for the console.

### server

Only needed to upload new PDFs — serving existing results does not touch it.

```bash
cd server
python -m venv venv && venv\Scripts\activate     # PowerShell
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

It allows CORS from `http://localhost:3000` only, so widen that if the app runs
on another origin. The parser also runs standalone:

```bash
python -m app.result_parser result.pdf          # resolved from data/input/
python -m app.result_parser /some/other/file.pdf
```

Both commands run from `server/`. Drop source PDFs in `data/input/`; parsed
JSON and CSV are written to `data/output/`. Both directories are gitignored —
a single PDF and its output run to tens of megabytes.

## Deployment

`client/` deploys to Vercel. **Set the project's Root Directory to `client`** —
it was the repo root before this restructure, so an existing project will fail
to build until that's changed.

`server/` is not deployed; it runs locally when the examination office ingests a
new PDF. Uploading from a deployed frontend won't work until it is, since
`AdminUpload` points at `http://localhost:8000`.

## API

All routes live in `client/app/api/`.

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/result/[rollno]` | GET | Full record for one enrollment number — papers, exam sessions, SGPA history |
| `/api/push-to-db` | POST | Ingest parsed students; upserts every entity and recomputes SGPA/CGPA |
| `/api/admin/edit` | POST | `op: "student"` edits an identity field; `op: "result"` edits marks/grade and recomputes |
| `/api/batch-info` | GET | All batch years, or `?batch=YYYY` for that batch's semesters |
| `/api/download-excel` | GET | `?batch=YYYY&semester=N`, or `&downloadAll=true` for the whole batch |

## Data model

Defined in `client/prisma/schema.prisma`.

`College`, `Programme`, `Batch` and `Paper` are the lookups. A `Student` belongs
to the first three, and an `ExamSession` identifies one declared result (exam
name + programme + semester + batch). A `StudentResult` is one paper's marks for
one student in one exam session — unique on that triple, so re-publishing the
same PDF updates rather than duplicates. `StudentSgpa` holds per-semester SGPA;
`Student.cgpa` is the credit-weighted average across them.

### Ingestion notes

- **Idempotent.** Everything is upserted on natural keys, and a student's results
  for an exam session are deleted and rewritten as a unit. Re-uploading is safe.
- **Chunked.** The client posts 75 students at a time so progress is real and no
  single request carries the whole file.
- **Neon cold starts.** `push-to-db` warms the database first and retries
  transient connection errors with backoff, since Neon auto-suspends when idle.
- **Semester spellings.** The same semester appears as `"01"` in some PDFs and
  `"1"` in others. `batch-info` coalesces them for display, and `download-excel`
  matches every variant so a request for `"1"` still finds results filed as `"01"`.

## Grading

Grade points: `O` 10, `A+` 9, `A` 8, `B+` 7, `B` 6, `C` 5, `P` 4, `F` 0. When a
grade is missing, points fall back to total marks (90+ → 10, 75+ → 9, 65+ → 8,
55+ → 7, 50+ → 6, 45+ → 5, 40+ → 4, else 0). SGPA is credit-weighted over a
semester's papers; CGPA is credit-weighted over the semesters.

## Planned

Move ingestion into `server/` so it parses and writes to Postgres in one
long-lived process. That removes the 27 MB browser round-trip, the ~107
sequential requests, the dependency on the tab staying open, and most of the
serverless workarounds in `push-to-db`. Read and edit routes stay in `client/`.

## History

`server/` was previously a standalone repository at
[codedpool/ipu-result-parser](https://github.com/codedpool/ipu-result-parser),
merged here as a squashed subtree. Its full commit history remains in that repo.

## Stack

Next.js 15 (App Router, Turbopack) · React 19 · Tailwind CSS 4 · Prisma 6 ·
PostgreSQL · SheetJS · FastAPI · PyMuPDF · pandas
