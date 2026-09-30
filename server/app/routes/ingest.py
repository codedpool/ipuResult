"""Server-side ingestion. Admin-only.

Replaces the old two-hop flow (browser downloads 27 MB of parsed JSON from
/parse, then re-uploads it to Next.js /api/push-to-db in ~107 chunks) with a
job that lives entirely in this process:

    POST /api/ingest                 upload a PDF -> {job_id}, parsing starts
    GET  /api/ingest/{job_id}        state + summary + publish progress
    POST /api/ingest/{job_id}/publish  write the parsed records to TiDB/MySQL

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
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.exc import OperationalError

from app.auth import AdminPrincipal, COLLEGE_ADMIN, require_admin
from app.db import SessionLocal
from app.models import (
    Batch,
    Branch,
    College,
    ExamSession,
    MasterStudent,
    Paper,
    Programme,
    Scheme,
    SchemePaper,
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


def _upsert(db, model, rows: List[dict], update_columns: List[str]) -> None:
    """Bulk MySQL/TiDB upsert without PostgreSQL's RETURNING dependency."""
    if not rows:
        return
    stmt = mysql_insert(model).values(rows)
    updates = {column: getattr(stmt.inserted, column) for column in update_columns}
    # A no-op primary-key assignment gives us idempotent inserts for lookup
    # rows where an existing value must be preserved.
    if not updates:
        updates = {"id": model.id}
    db.execute(stmt.on_duplicate_key_update(**updates))


def _new_job(filename: str) -> Dict[str, Any]:
    job = {
        "id": uuid.uuid4().hex,
        "filename": filename,
        "_owner_college_id": None,
        "state": "parsing",  # parsing | parsed | publishing | done | error
        "error": None,
        "summary": None,
        "processed": 0,
        "total": 0,
        "stats": None,
        "created_at": time.time(),
        "_students": None,  # parsed payload, server-side only
        "_scheme_papers": None,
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
        owner_college_id = job.get("_owner_college_id")
        if owner_college_id is not None:
            db = SessionLocal()
            try:
                college = db.query(College).filter(
                    College.id == owner_college_id
                ).first()
                expected_code = college.code.strip().casefold() if college else None
            finally:
                db.close()
            uploaded_codes = {
                str(s.get("college_code") or "").strip().casefold()
                for s in students
            }
            if expected_code is None or uploaded_codes != {expected_code}:
                raise ValueError(
                    "PDF must contain results only for your assigned college."
                )
        job["_students"] = students
        job["_scheme_papers"] = parsed.get("scheme_papers") or []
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
    file: UploadFile = File(...), _admin: AdminPrincipal = Depends(require_admin)
):
    suffix = os.path.splitext(file.filename or "upload.pdf")[-1] or ".pdf"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    job = _new_job(file.filename or "upload.pdf")
    if _admin.role == COLLEGE_ADMIN:
        job["_owner_college_id"] = _admin.college_id or -1
    threading.Thread(
        target=_parse_worker, args=(job, tmp_path), daemon=True
    ).start()
    return {"job_id": job["id"], "state": job["state"]}


@router.get("/ingest/{job_id}")
def job_status(job_id: str, _admin: AdminPrincipal = Depends(require_admin)):
    job = _jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    if (_admin.role == COLLEGE_ADMIN
            and job.get("_owner_college_id") != _admin.college_id):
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


def _upsert_lookups(db, students: List[dict], scheme_papers: List[dict]) -> Dict[str, Dict]:
    """De-duplicate and upsert colleges/programmes/batches/exams/papers once.

    Returns natural-key -> id maps for the student pass.
    """
    colleges: Dict[str, str] = {}
    programmes: Dict[str, str] = {}
    batches = set()
    exams: Dict[tuple, dict] = {}
    papers: Dict[tuple, dict] = {}
    branches: Dict[tuple, dict] = {}
    schemes: Dict[str, dict] = {}

    for s in students:
        if s.get("college_code"):
            colleges[s["college_code"]] = s.get("college_name")
        prog = s.get("page_programme_code")
        if prog:
            programmes[prog] = s.get("page_programme_name")
            stream = (s.get("page_stream") or "").strip()
            if stream:
                branches[(prog, stream)] = {"prog_code": prog, "name": stream}
            scheme_code = (s.get("scheme_id") or "").strip()
            if scheme_code:
                schemes[scheme_code] = {"prog_code": prog, "stream": stream}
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
    branch_id: Dict[tuple, int] = {}
    scheme_id: Dict[str, int] = {}
    scheme_paper_id: Dict[tuple, int] = {}

    if colleges:
        _upsert(db, College, [{"code": c, "name": n or ""} for c, n in colleges.items()], ["name"])
        college_id = {code: rid for rid, code in db.query(College.id, College.code).filter(College.code.in_(colleges)).all()}

    if programmes:
        _upsert(db, Programme, [{"code": c, "name": n or ""} for c, n in programmes.items()], ["name"])
        prog_id = {code: rid for rid, code in db.query(Programme.id, Programme.code).filter(Programme.code.in_(programmes)).all()}

    if branches:
        branch_rows = [
            {"name": b["name"], "programmeId": prog_id[b["prog_code"]]}
            for b in branches.values() if b["prog_code"] in prog_id
        ]
        if branch_rows:
            _upsert(db, Branch, branch_rows, [])
            prog_code_by_id = {v: k for k, v in prog_id.items()}
            for rid, pid, name in db.query(Branch.id, Branch.programmeId, Branch.name).filter(Branch.programmeId.in_(prog_id.values())).all():
                branch_id[(prog_code_by_id[pid], name)] = rid

    if schemes:
        scheme_rows = []
        for code, s in schemes.items():
            pid = prog_id.get(s["prog_code"])
            if pid is None:
                continue
            scheme_rows.append({
                "code": code,
                "programmeId": pid,
                "branchId": branch_id.get((s["prog_code"], s["stream"])),
            })
        if scheme_rows:
            _upsert(db, Scheme, scheme_rows, ["programmeId", "branchId"])
            for rid, code in db.query(Scheme.id, Scheme.code).filter(Scheme.code.in_(schemes)).all():
                scheme_id[code] = rid

    if batches:
        _upsert(db, Batch, [{"year": y} for y in batches], [])
        for rid, year in db.query(Batch.id, Batch.year).filter(Batch.year.in_(batches)).all():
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
        _upsert(db, ExamSession, exam_rows, [])
        prog_code_by_id = {v: k for k, v in prog_id.items()}
        batch_year_by_id = {v: k for k, v in batch_id.items()}
        for rid, exam_name, pid, semester, bid in db.query(
            ExamSession.id, ExamSession.exam_name, ExamSession.programmeId,
            ExamSession.semester, ExamSession.batchId,
        ).filter(ExamSession.programmeId.in_(prog_id.values())).all():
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
        # A parsed name is authoritative; PDFs without a name leave the
        # existing value intact via MySQL's IFNULL expression.
        stmt = mysql_insert(Paper).values(paper_rows)
        db.execute(stmt.on_duplicate_key_update(
            credits=stmt.inserted.credits,
            semester=stmt.inserted.semester,
            name=func.ifnull(stmt.inserted.name, Paper.name),
        ))
        prog_code_by_id = {v: k for k, v in prog_id.items()}
        for rid, code, pid in db.query(Paper.id, Paper.code, Paper.programmeId).filter(Paper.programmeId.in_(prog_id.values())).all():
            paper_id[(code, prog_code_by_id.get(pid))] = rid

    if scheme_papers:
        scheme_paper_rows = []
        for paper in scheme_papers:
            sid = scheme_id.get(paper.get("scheme_code"))
            if sid is None or not paper.get("official_code"):
                continue
            scheme_paper_rows.append({
                "schemeId": sid,
                "official_code": paper["official_code"],
                "legacy_code": paper.get("legacy_code"),
                "name": paper.get("name") or "",
                "credits": paper.get("credits") or 0,
                "semester": None,
            })
        if scheme_paper_rows:
            _upsert(db, SchemePaper, scheme_paper_rows, ["legacy_code", "name", "credits"])
            scheme_code_by_id = {v: k for k, v in scheme_id.items()}
            for rid, sid, official, legacy in db.query(
                SchemePaper.id, SchemePaper.schemeId, SchemePaper.official_code,
                SchemePaper.legacy_code,
            ).filter(SchemePaper.schemeId.in_(scheme_id.values())).all():
                code = scheme_code_by_id[sid]
                scheme_paper_id[(code, official)] = rid
                if legacy:
                    scheme_paper_id[(code, legacy)] = rid

    return {
        "college": college_id,
        "programme": prog_id,
        "batch": batch_id,
        "exam": exam_id,
        "paper": paper_id,
        "branch": branch_id,
        "scheme": scheme_id,
        "scheme_paper": scheme_paper_id,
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

    master_rows = [
        {
            "enrollment_number": roll,
            "name": row["name"],
            "sid": row["sid"],
        }
        for roll, row in rows_by_roll.items()
    ]
    _upsert(db, MasterStudent, master_rows, ["name", "sid"])
    master_id = {
        enrollment: mid
        for mid, enrollment in db.query(
            MasterStudent.id, MasterStudent.enrollment_number
        ).filter(MasterStudent.enrollment_number.in_(rows_by_roll)).all()
    }

    for roll, row in rows_by_roll.items():
        source = next((s for s, _ in valid_students if s["roll_number"] == roll), None)
        if source is None:
            continue
        prog_code = source.get("page_programme_code")
        stream = (source.get("page_stream") or "").strip()
        row["masterStudentId"] = master_id.get(roll)
        row["branchId"] = ids["branch"].get((prog_code, stream))
        row["schemeId"] = ids["scheme"].get(source.get("scheme_id"))

    _upsert(db, Student, list(rows_by_roll.values()), [
        "name", "sid", "scheme_id", "collegeId", "programmeId", "batchId",
        "masterStudentId", "branchId", "schemeId",
    ])
    student_id = {
        roll: sid for sid, roll in db.query(Student.id, Student.roll_number)
        .filter(Student.roll_number.in_(rows_by_roll)).all()
    }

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
                        "schemePaperId": ids["scheme_paper"].get(
                            (s.get("scheme_id"), p.get("scheme_paper_code") or p.get("paper_code"))
                        ),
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
        # The delete above refreshes this student/session unit. IGNORE keeps a
        # malformed PDF with duplicate paper rows from aborting its whole chunk.
        db.execute(mysql_insert(StudentResult).values(result_rows).prefix_with("IGNORE"))
    if sgpa_rows:
        _upsert(db, StudentSgpa, sgpa_rows, ["sgpa", "total_credits"])

    # CGPA: credit-weighted average over every SGPA row the student has.
    chunk_ids = list(student_id.values())
    cgpa_count = 0
    if chunk_ids:
        sgpas = db.query(StudentSgpa).filter(StudentSgpa.student_id.in_(chunk_ids)).all()
        totals: Dict[int, list] = {}
        for sgpa in sgpas:
            weighted, credits = totals.setdefault(sgpa.student_id, [0.0, 0])
            totals[sgpa.student_id] = [
                weighted + sgpa.sgpa * sgpa.total_credits,
                credits + sgpa.total_credits,
            ]
        for sid, (weighted, credits) in totals.items():
            db.query(Student).filter(Student.id == sid).update({
                "cgpa": round(weighted / credits, 2) if credits else None
            })
        cgpa_count = sum(1 for _, (_, credits) in totals.items() if credits)

    stats["students"] += len(student_id)
    stats["papers"] += len(result_rows)
    stats["results"] += len(result_rows)
    stats["sgpa_records"] += len(sgpa_rows)
    stats["cgpa_records"] += cgpa_count or 0


def _publish_worker(job: Dict[str, Any]):
    students: List[dict] = job["_students"] or []
    scheme_papers: List[dict] = job["_scheme_papers"] or []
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
        if job.get("_owner_college_id") is not None:
            college = db.query(College).filter(
                College.id == job["_owner_college_id"]
            ).first()
            expected_code = college.code.strip().casefold() if college is not None else None
            uploaded_codes = {
                str(s.get("college_code") or "").strip().casefold()
                for s in students
            }
            if expected_code is None or uploaded_codes != {expected_code}:
                job["state"] = "error"
                job["error"] = (
                    "This PDF must contain results only for your assigned college. "
                    "No records were published."
                )
                return
        # Wake the database first so a Neon cold start doesn't fail the batch.
        _with_retry(lambda: db.execute(text("SELECT 1")))

        def lookups():
            ids = _upsert_lookups(db, students, scheme_papers)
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
        job["_scheme_papers"] = None
    except Exception as e:
        job["state"] = "error"
        job["error"] = f"Publish failed: {e}"
    finally:
        db.close()


@router.post("/ingest/{job_id}/publish")
def publish(job_id: str, _admin: AdminPrincipal = Depends(require_admin)):
    job = _jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    if (_admin.role == COLLEGE_ADMIN
            and job.get("_owner_college_id") != _admin.college_id):
        raise HTTPException(status_code=404, detail="Job not found")
    if job["state"] != "parsed":
        raise HTTPException(
            status_code=409, detail=f"Job is not ready to publish (state: {job['state']})"
        )
    job["state"] = "publishing"
    job["processed"] = 0
    threading.Thread(target=_publish_worker, args=(job,), daemon=True).start()
    return {"ok": True, "state": job["state"]}
