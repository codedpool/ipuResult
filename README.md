# IPU Result Portal

A result portal for GGSIP University. Students look up their marksheet by
enrollment number; the examination office uploads the university's result PDFs,
publishes the parsed records to a database, and corrects any record that was
parsed wrongly.

The PDFs GGSIPU publishes are a fixed-layout text dump, not tabular data — so
parsing them is a separate Python service, and this repo is the web half:
a Next.js app over PostgreSQL that stores, serves, edits and exports the results.

## What it does

**Public** ([`/`](app/page.jsx))

- Look up a student by enrollment number and see every paper, semester by semester
- Internal / external / total marks, grade and credits per paper
- SGPA per semester and a running CGPA

**Admin** ([`/admin`](app/admin/page.jsx))

- **Upload & publish** — send a result PDF to the parser service, review the
  parsed JSON, then publish it to the database in chunks with live progress
- **Export** — download a batch's results as Excel, either one semester or all
- **Edit a record** — look up a student, correct a wrongly parsed detail;
  editing marks recomputes that semester's SGPA and the CGPA automatically

There is no authentication on `/admin` yet — it is protected only by being an
unlinked route. Put it behind auth before deploying anywhere public.

## Architecture

```text
  Result PDF
      │
      ▼
  ipu-result-parser          separate repo — FastAPI + PyMuPDF
  POST localhost:8000/parse  https://github.com/codedpool/ipu-result-parser
      │
      │ parsed JSON
      ▼
  /api/push-to-db            upsert colleges, programmes, batches,
      │                      exam sessions, papers, results, SGPA, CGPA
      ▼
  PostgreSQL (Prisma)
      │
      ├── /api/result/[rollno]   public marksheet lookup
      ├── /api/admin/edit        correct a record, recompute SGPA/CGPA
      ├── /api/batch-info        batches and their semesters
      └── /api/download-excel    batch export as .xlsx
```

## Requirements

- Node.js 18.18+
- PostgreSQL (the deployed instance runs on Neon)
- The parser service from
  [ipu-result-parser](https://github.com/codedpool/ipu-result-parser),
  running on `localhost:8000` — only needed to upload new PDFs, not to serve results

## Setup

```bash
npm install
```

Create `.env`:

```ini
DATABASE_URL="postgresql://user:password@host:5432/ipu_results"
```

Apply the schema and generate the client:

```bash
npx prisma migrate dev     # or `npx prisma db push` against an existing database
npx prisma generate
```

Run the dev server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the student lookup, and
[http://localhost:3000/admin](http://localhost:3000/admin) for the console.

### Running the parser

Uploading a PDF needs the parser service listening on port 8000. From a clone of
[ipu-result-parser](https://github.com/codedpool/ipu-result-parser):

```bash
pip install -r requirements.txt
uvicorn backend:app --port 8000
```

It allows CORS from `http://localhost:3000` only, so change that if the app runs
on a different origin.

## API

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/result/[rollno]` | GET | Full record for one enrollment number — papers, exam sessions, SGPA history |
| `/api/push-to-db` | POST | Ingest parsed students; upserts every entity and recomputes SGPA/CGPA |
| `/api/admin/edit` | POST | `op: "student"` edits an identity field; `op: "result"` edits marks/grade and recomputes |
| `/api/batch-info` | GET | All batch years, or `?batch=YYYY` for that batch's semesters |
| `/api/download-excel` | GET | `?batch=YYYY&semester=N`, or `&downloadAll=true` for the whole batch |

## Data model

Defined in [prisma/schema.prisma](prisma/schema.prisma).

`College`, `Programme`, `Batch` and `Paper` are the lookups. A `Student` belongs
to all three of the first, and an `ExamSession` identifies one declared result
(exam name + programme + semester + batch). A `StudentResult` is one paper's
marks for one student in one exam session — unique on that triple, so
re-publishing the same PDF updates rather than duplicates. `StudentSgpa` holds
per-semester SGPA; `Student.cgpa` is the credit-weighted average across them.

### Ingestion notes

- **Idempotent.** Everything is upserted on natural keys, and a student's results
  for an exam session are deleted and rewritten as a unit. Re-uploading a PDF is safe.
- **Chunked.** The client posts 75 students at a time so progress is real and no
  single request carries the whole file.
- **Neon cold starts.** [`push-to-db`](app/api/push-to-db/route.js) warms the
  database first and retries transient connection errors with backoff, since Neon
  auto-suspends when idle.
- **Semester spellings.** The same semester appears as `"01"` in some PDFs and
  `"1"` in others. [`batch-info`](app/api/batch-info/route.js) coalesces them for
  display, and [`download-excel`](app/api/download-excel/route.js) matches every
  variant so a request for `"1"` still finds results filed under `"01"`.

## Grading

Grade points: `O` 10, `A+` 9, `A` 8, `B+` 7, `B` 6, `C` 5, `P` 4, `F` 0. When a
grade is missing, points fall back to total marks (90+ → 10, 75+ → 9, 65+ → 8,
55+ → 7, 50+ → 6, 45+ → 5, 40+ → 4, else 0). SGPA is credit-weighted over a
semester's papers; CGPA is credit-weighted over the semesters.

## Stack

Next.js 15 (App Router, Turbopack) · React 19 · Tailwind CSS 4 · Prisma 6 ·
PostgreSQL · SheetJS for Excel export · lucide-react icons
