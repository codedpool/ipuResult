"""Server-side ingestion. Admin-only.

Replaces the old two-hop flow (browser downloads 27 MB of parsed JSON from
/parse, then re-uploads it to Next.js /api/push-to-db in ~107 chunks) with a
job that lives entirely in this process:

    POST /api/ingest                 upload a PDF -> {job_id}, parsing starts
    GET  /api/ingest/{job_id}        state + summary + publish progress
    POST /api/ingest/{job_id}/publish  write the parsed records to Postgres

The browser only ever moves the PDF up and small JSON status payloads down,
and the tab can close once publishing has started.
"""
import os
import tempfile
import threading
import time
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import delete, func, text, tuple_
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import OperationalError

from app.auth import require_admin
from app.db import SessionLocal
from app.models import (
    Batch,
    College,
    ExamSession,
    Paper,
    Programme,
    Student,
    StudentResult,
    StudentSgpa,
)
from app.result_parser import IPUResultParser

router = APIRouter(prefix="/api", tags=["ingest"])

# ── in-memory job store ────────────────────────────────────────────────
# Fine for a single-process deployment; jobs are transient working state.
_jobs: Dict[str, Dict[str, Any]] = {}
_jobs_lock = threading.Lock()
_MAX_JOBS = 8

STUDENT_CHUNK = 500


def _new_job(filename: str) -> Dict[str, Any]:
    job = {
        "id": uuid.uuid4().hex,
        "filename": filename,
        "state": "parsing",  # parsing | parsed | publishing | done | error
        "error": None,
        "summary": None,
        "processed": 0,
        "total": 0,
        "stats": None,
        "created_at": time.time(),
        "_students": None,  # parsed payload, server-side only
    }
    with _jobs_lock:
        # Drop the oldest finished jobs so memory can't grow unbounded.
        if len(_jobs) >= _MAX_JOBS:
            for jid in sorted(_jobs, key=lambda j: _jobs[j]["created_at"]):
                if _jobs[jid]["state"] in ("done", "error", "parsed"):
                    del _jobs[jid]
                if len(_jobs) < _MAX_JOBS:
                    break
        _jobs[job["id"]] = job
    return job


def _public_view(job: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in job.items() if not k.startswith("_")}


def _summarize(parsed: Dict[str, Any]) -> Dict[str, Any]:
    """Small review payload — mirrors what AdminUpload used to compute."""
    students = parsed.get("students") or []
    ov = parsed.get("overview") or {}
    papers = 0
    named = 0
    for s in students:
        for p in s.get("papers") or []:
            papers += 1
            if p.get("paper_name"):
                named += 1
    count = lambda o: len(o) if isinstance(o, dict) else 0
    sample = [
        {
            "roll_number": s.get("roll_number"),
            "name": s.get("name"),
            "page_stream": s.get("page_stream"),
            "page_programme_name": s.get("page_programme_name"),
            "page_semester_num": s.get("page_semester_num"),
            "papers": len(s.get("papers") or []),
            "sgpa": (s.get("semester_sgpas") or [{}])[0].get("sgpa"),
        }
        for s in students[:12]
    ]
    return {
        "students": ov.get("total_students", len(students)),
        "papers": ov.get("total_papers", papers),
        "named": named,
        "colleges": count(ov.get("colleges")),
        "programmes": count(ov.get("programmes")),
        "batches": count(ov.get("batches")),
        "format": ov.get("detected_format") or "—",
        "examTypes": ", ".join((ov.get("examination_types") or {}).keys()) or "—",
        "sample": sample,
    }


# ── parse stage ────────────────────────────────────────────────────────

def _parse_worker(job: Dict[str, Any], tmp_path: str):
    try:
        parsed = IPUResultParser().parse_pdf(tmp_path)
        students = parsed.get("students") or []
        job["_students"] = students
        job["summary"] = _summarize(parsed)
        job["total"] = len(students)
        job["state"] = "parsed"
    except Exception as e:  # surfaced to the admin UI
        job["state"] = "error"
        job["error"] = f"Parse failed: {e}"
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass


@router.post("/ingest")
async def start_ingest(
    file: UploadFile = File(...), _admin: str = Depends(require_admin)
):
    suffix = os.path.splitext(file.filename or "upload.pdf")[-1] or ".pdf"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    job = _new_job(file.filename or "upload.pdf")
    threading.Thread(
        target=_parse_worker, args=(job, tmp_path), daemon=True
    ).start()
    return {"job_id": job["id"], "state": job["state"]}


@router.get("/ingest/{job_id}")
def job_status(job_id: str, _admin: str = Depends(require_admin)):
    job = _jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return _public_view(job)


# ── publish stage ──────────────────────────────────────────────────────

def _exam_name_of(s) -> str:
    return f"{s.get('page_examination_month_year')} {s.get('page_examination_type')}"


def _exam_key_of(s):
    return (
        _exam_name_of(s),
        s.get("page_programme_code"),
        s.get("page_semester_num"),
        s.get("page_batch"),
    )


def _with_retry(fn, tries: int = 5):
    """Retry transient connection errors — patient enough for a Neon cold start."""
    last = None
    for t in range(tries):
        try:
            return fn()
        except OperationalError as e:
            last = e
            time.sleep(min(0.5 * 2**t, 5))
    raise last


def _upsert_lookups(db, students: List[dict]) -> Dict[str, Dict]:
    """De-duplicate and upsert colleges/programmes/batches/exams/papers once.

    Returns natural-key -> id maps for the student pass.
    """
    colleges: Dict[str, str] = {}
    programmes: Dict[str, str] = {}
    batches = set()
    exams: Dict[tuple, dict] = {}
    papers: Dict[tuple, dict] = {}

    for s in students:
        if s.get("college_code"):
            colleges[s["college_code"]] = s.get("college_name")
        prog = s.get("page_programme_code")
        if prog:
            programmes[prog] = s.get("page_programme_name")
        if s.get("page_batch"):
            batches.add(s["page_batch"])
        if prog:
            exams[_exam_key_of(s)] = {
                "exam_name": _exam_name_of(s),
                "prog_code": prog,
                "semester": s.get("page_semester_num"),
                "batch": s.get("page_batch"),
                "type": s.get("page_examination_type"),
            }
            for p in s.get("papers") or []:
                k = (p.get("paper_code"), prog)
                if k not in papers:
                    papers[k] = {
                        "code": p.get("paper_code"),
                        "name": p.get("paper_name"),
                        "credits": p.get("credits"),
                        "prog_code": prog,
                        "semester": s.get("page_semester_num"),
                    }

    college_id: Dict[str, int] = {}
    prog_id: Dict[str, int] = {}
    batch_id: Dict[str, int] = {}
    exam_id: Dict[tuple, int] = {}
    paper_id: Dict[tuple, int] = {}

    if colleges:
        stmt = pg_insert(College).values(
            [{"code": c, "name": n or ""} for c, n in colleges.items()]
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=["code"], set_={"name": stmt.excluded.name}
        ).returning(College.id, College.code)
        for rid, code in db.execute(stmt):
            college_id[code] = rid

    if programmes:
        stmt = pg_insert(Programme).values(
            [{"code": c, "name": n or ""} for c, n in programmes.items()]
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=["code"], set_={"name": stmt.excluded.name}
        ).returning(Programme.id, Programme.code)
        for rid, code in db.execute(stmt):
            prog_id[code] = rid

    if batches:
        stmt = pg_insert(Batch).values([{"year": y} for y in batches])
        stmt = stmt.on_conflict_do_update(
            index_elements=["year"], set_={"year": stmt.excluded.year}
        ).returning(Batch.id, Batch.year)
        for rid, year in db.execute(stmt):
            batch_id[year] = rid

    exam_rows = []
    for key, e in exams.items():
        pid = prog_id.get(e["prog_code"])
        bid = batch_id.get(e["batch"])
        if pid is None or bid is None:
            continue
        exam_rows.append(
            {
                "exam_name": e["exam_name"],
                "programmeId": pid,
                "semester": e["semester"],
                "batchId": bid,
                "examination_type": e["type"],
                "result_date": datetime.now(),
            }
        )
    if exam_rows:
        stmt = pg_insert(ExamSession).values(exam_rows)
        # Touch a no-op column so RETURNING covers pre-existing rows too;
        # examination_type/result_date keep their original (create-time) values.
        stmt = stmt.on_conflict_do_update(
            index_elements=["exam_name", "programmeId", "semester", "batchId"],
            set_={"exam_name": stmt.excluded.exam_name},
        ).returning(
            ExamSession.id,
            ExamSession.exam_name,
            ExamSession.programmeId,
            ExamSession.semester,
            ExamSession.batchId,
        )
        prog_code_by_id = {v: k for k, v in prog_id.items()}
        batch_year_by_id = {v: k for k, v in batch_id.items()}
        for rid, exam_name, pid, semester, bid in db.execute(stmt):
            exam_id[
                (exam_name, prog_code_by_id.get(pid), semester, batch_year_by_id.get(bid))
            ] = rid

    paper_rows = []
    for (code, prog_code), p in papers.items():
        pid = prog_id.get(prog_code)
        if pid is None or code is None:
            continue
        paper_rows.append(
            {
                "code": code,
                "name": p["name"],
                "credits": p["credits"] or 0,
                "programmeId": pid,
                "semester": p["semester"],
            }
        )
    if paper_rows:
        stmt = pg_insert(Paper).values(paper_rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=["code", "programmeId"],
            set_={
                "credits": stmt.excluded.credits,
                "semester": stmt.excluded.semester,
                # Only overwrite the name when the new PDF actually has one.
                "name": func.coalesce(stmt.excluded.name, Paper.name),
            },
        ).returning(Paper.id, Paper.code, Paper.programmeId)
        prog_code_by_id = {v: k for k, v in prog_id.items()}
        for rid, code, pid in db.execute(stmt):
            paper_id[(code, prog_code_by_id.get(pid))] = rid

    return {
        "college": college_id,
        "programme": prog_id,
        "batch": batch_id,
        "exam": exam_id,
        "paper": paper_id,
    }


def _publish_chunk(db, chunk: List[dict], ids: Dict[str, Dict], stats: Dict):
    """Upsert one chunk of students with their results and SGPA records."""
    # De-dup by roll number — a student can appear more than once in one PDF
    # (e.g. regular + reappear sessions) and a multi-row ON CONFLICT DO UPDATE
    # must not touch the same row twice.
    rows_by_roll: Dict[str, dict] = {}
    valid_students = []
    for s in chunk:
        cid = ids["college"].get(s.get("college_code"))
        pid = ids["programme"].get(s.get("page_programme_code"))
        bid = ids["batch"].get(s.get("page_batch"))
        eid = ids["exam"].get(_exam_key_of(s))
        if cid is None or pid is None or bid is None:
            stats["errors"].append(
                f"Student {s.get('roll_number')}: missing college/programme/batch"
            )
            continue
        rows_by_roll[s["roll_number"]] = {
            "roll_number": s["roll_number"],
            "name": s.get("name") or "",
            "sid": s.get("sid"),
            "scheme_id": s.get("scheme_id"),
            "collegeId": cid,
            "programmeId": pid,
            "batchId": bid,
        }
        valid_students.append((s, eid))
    if not rows_by_roll:
        return

    stmt = pg_insert(Student).values(list(rows_by_roll.values()))
    stmt = stmt.on_conflict_do_update(
        index_elements=["roll_number"],
        set_={
            "name": stmt.excluded.name,
            "sid": stmt.excluded.sid,
            "scheme_id": stmt.excluded.scheme_id,
            "collegeId": stmt.excluded.collegeId,
            "programmeId": stmt.excluded.programmeId,
            "batchId": stmt.excluded.batchId,
        },
    ).returning(Student.id, Student.roll_number)
    student_id = {roll: sid for sid, roll in db.execute(stmt)}

    # Results: refresh each (student, exam session) as a unit — delete then
    # insert — so re-publishing the same PDF can never duplicate.
    del_pairs = []
    result_rows = []
    sgpa_by_key: Dict[tuple, dict] = {}
    for s, eid in valid_students:
        sid = student_id.get(s["roll_number"])
        if sid is None:
            continue
        if eid is not None:
            del_pairs.append((sid, eid))
            for p in s.get("papers") or []:
                ppid = ids["paper"].get(
                    (p.get("paper_code"), s.get("page_programme_code"))
                )
                if ppid is None:
                    continue
                result_rows.append(
                    {
                        "studentId": sid,
                        "paperId": ppid,
                        "examSessionId": eid,
                        "internal_marks": p.get("internal_marks"),
                        "external_marks": p.get("external_marks"),
                        "total_marks": p.get("total_marks") or 0,
                        "grade": p.get("grade") or "",
                        "has_internal": bool(p.get("has_internal")),
                        "credits_secured": s.get("credits_secured"),
                    }
                )
        for sg in s.get("semester_sgpas") or []:
            sgpa_by_key[(sid, sg.get("semester"))] = {
                "student_id": sid,
                "semester": sg.get("semester"),
                "sgpa": sg.get("sgpa") or 0,
                "total_credits": sg.get("total_credits") or 0,
            }
    sgpa_rows = list(sgpa_by_key.values())

    if del_pairs:
        db.execute(
            delete(StudentResult).where(
                tuple_(StudentResult.studentId, StudentResult.examSessionId).in_(
                    del_pairs
                )
            )
        )
    if result_rows:
        stmt = pg_insert(StudentResult).values(result_rows)
        db.execute(stmt.on_conflict_do_nothing())
    if sgpa_rows:
        stmt = pg_insert(StudentSgpa).values(sgpa_rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=["student_id", "semester"],
            set_={
                "sgpa": stmt.excluded.sgpa,
                "total_credits": stmt.excluded.total_credits,
            },
        )
        db.execute(stmt)

    # CGPA: credit-weighted average over every SGPA row the student has.
    chunk_ids = list(student_id.values())
    cgpa_count = 0
    if chunk_ids:
        db.execute(
            text(
                'UPDATE "Student" s SET cgpa = sub.c FROM ('
                'SELECT student_id, ROUND((SUM(sgpa * total_credits) / '
                'NULLIF(SUM(total_credits), 0))::numeric, 2) AS c '
                'FROM "StudentSgpa" WHERE student_id = ANY(:ids) '
                "GROUP BY student_id) sub WHERE s.id = sub.student_id"
            ),
            {"ids": chunk_ids},
        )
        cgpa_count = db.execute(
            text(
                'SELECT COUNT(*) FROM "Student" '
                "WHERE id = ANY(:ids) AND cgpa IS NOT NULL"
            ),
            {"ids": chunk_ids},
        ).scalar()

    stats["students"] += len(student_id)
    stats["papers"] += len(result_rows)
    stats["results"] += len(result_rows)
    stats["sgpa_records"] += len(sgpa_rows)
    stats["cgpa_records"] += cgpa_count or 0


def _publish_worker(job: Dict[str, Any]):
    students: List[dict] = job["_students"] or []
    stats = {
        "students": 0,
        "papers": 0,
        "results": 0,
        "sgpa_records": 0,
        "cgpa_records": 0,
        "errors": [],
    }
    job["stats"] = stats
    db = SessionLocal()
    try:
        # Wake the database first so a Neon cold start doesn't fail the batch.
        _with_retry(lambda: db.execute(text("SELECT 1")))

        def lookups():
            ids = _upsert_lookups(db, students)
            db.commit()
            return ids

        ids = _with_retry(lookups)

        for i in range(0, len(students), STUDENT_CHUNK):
            chunk = students[i : i + STUDENT_CHUNK]

            def write_chunk():
                _publish_chunk(db, chunk, ids, stats)
                db.commit()

            try:
                _with_retry(write_chunk)
            except Exception as e:
                db.rollback()
                stats["errors"].append(f"Students {i + 1}-{i + len(chunk)}: {e}")
            job["processed"] = min(i + STUDENT_CHUNK, len(students))

        job["state"] = "done"
        job["_students"] = None  # free the parsed payload
    except Exception as e:
        job["state"] = "error"
        job["error"] = f"Publish failed: {e}"
    finally:
        db.close()


@router.post("/ingest/{job_id}/publish")
def publish(job_id: str, _admin: str = Depends(require_admin)):
    job = _jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    if job["state"] != "parsed":
        raise HTTPException(
            status_code=409, detail=f"Job is not ready to publish (state: {job['state']})"
        )
    job["state"] = "publishing"
    job["processed"] = 0
    threading.Thread(target=_publish_worker, args=(job,), daemon=True).start()
    return {"ok": True, "state": job["state"]}
