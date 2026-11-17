"""Batch statistics — aggregates over published results.

Public aggregates; top/bottom performer lists (which name students) are
included only when the request carries a valid admin session.

Correctness notes baked into the queries:
- Pass/failure uses BEST-ATTEMPT semantics per (student, paper): the same
  paper can appear in a regular and a reappear exam session; a paper counts
  as passed if ANY attempt passed, and failed only if NO attempt did.
- The same semester is stored as "01" in some PDFs and "1" in others; groups
  are coalesced on the normalized number.
- Stats only reflect what has been ingested; the response reports coverage
  (student count, semesters present) so partial batches aren't misread.
"""
from collections import defaultdict
from typing import Optional

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from app.auth import COLLEGE_ADMIN, _principal, verify_token
from app.config import SESSION_COOKIE
from app.db import get_db
from app.models import Batch
from app.routes.batch_info import norm_sem

router = APIRouter(prefix="/api", tags=["stats"])

PASSING_GRADES = ("O", "A+", "A", "B+", "B", "C", "P")
GRADE_ORDER = ["O", "A+", "A", "B+", "B", "C", "P", "F"]
CGPA_BINS = [(9, 10), (8, 9), (7, 8), (6, 7), (5, 6), (0, 5)]

# Best-attempt pass/fail, shared by every pass-% query below (the main
# endpoint, the per-subject breakdown, and the comparison table) so the
# semantics never drift between them. Expects a `sr` alias on StudentResult
# and the `good`/`known` expanding bindparams (PASSING_GRADES / +"F").
PASSED_CASE = (
    "MAX(CASE WHEN sr.grade IN :good "
    "OR (sr.grade NOT IN :known AND sr.total_marks >= 40) "
    "THEN 1 ELSE 0 END)"
)

# A batch needs at least this many students before its statistics mean
# anything. Below it, the "batch" is usually just stray reappear candidates
# from an old year who happened to appear in a newer result PDF.
MIN_STUDENTS = 100


@router.get("/stats/batches")
def stats_batches(db: Session = Depends(get_db)):
    """Batches with enough published data to show statistics for."""
    rows = db.execute(text(
        'SELECT b.year, COUNT(s.id) AS students '
        'FROM `Batch` b JOIN `Student` s ON s.`batchId` = b.id '
        'GROUP BY b.year HAVING COUNT(s.id) >= :min '
        'ORDER BY b.year DESC'), {"min": MIN_STUDENTS}).mappings()
    return {"batches": [{"year": r["year"], "students": r["students"]} for r in rows]}


@router.get("/stats/sections")
def stats_sections(batch: str, db: Session = Depends(get_db)):
    """Sections with assigned students for one batch."""
    batch_record = db.query(Batch).filter(Batch.year == batch).first()
    if batch_record is None:
        return JSONResponse({"error": "Batch not found"}, status_code=404)
    rows = db.execute(text(
        'SELECT sec.id, sec.name, COUNT(s.id) AS students '
        'FROM `Section` sec LEFT JOIN `Student` s '
        'ON s.`sectionId` = sec.id AND s.`batchId` = :bid '
        'WHERE sec.`batchId` = :bid '
        'GROUP BY sec.id, sec.name ORDER BY sec.name, sec.id'
    ), {"bid": batch_record.id}).mappings()
    return {"sections": [
        {"id": r["id"], "name": r["name"], "students": r["students"]}
        for r in rows
    ]}


@router.get("/stats/filters")
def stats_filters(batch: str, db: Session = Depends(get_db)):
    """College and branch filters available for a batch's statistics."""
    batch_record = db.query(Batch).filter(Batch.year == batch).first()
    if batch_record is None:
        return JSONResponse({"error": "Batch not found"}, status_code=404)
    bid = batch_record.id
    colleges = db.execute(text(
        'SELECT c.id, c.name, c.code, COUNT(s.id) AS students '
        'FROM `College` c JOIN `Student` s ON s.`collegeId` = c.id '
        'WHERE s.`batchId` = :bid GROUP BY c.id, c.name, c.code ORDER BY c.name'
    ), {"bid": bid}).mappings()
    branches = db.execute(text(
        'SELECT b.id, b.name, COUNT(s.id) AS students, '
        'GROUP_CONCAT(DISTINCT s.`collegeId`) AS college_ids '
        'FROM `Branch` b JOIN `Student` s ON s.`branchId` = b.id '
        'WHERE s.`batchId` = :bid GROUP BY b.id, b.name ORDER BY b.name'
    ), {"bid": bid}).mappings()
    sections = db.execute(text(
        'SELECT sec.id, sec.name, sec.`collegeId` AS college_id, '
        'sec.`branchId` AS branch_id, COUNT(s.id) AS students '
        'FROM `Section` sec LEFT JOIN `Student` s '
        'ON s.`sectionId` = sec.id AND s.`batchId` = :bid '
        'WHERE sec.`batchId` = :bid '
        'GROUP BY sec.id, sec.name, sec.`collegeId`, sec.`branchId` '
        'ORDER BY sec.name'
    ), {"bid": bid}).mappings()
    return {
        "colleges": [{"id": r["id"], "name": r["name"], "code": r["code"], "students": r["students"]} for r in colleges],
        "branches": [{
            "id": r["id"], "name": r["name"], "students": r["students"],
            "college_ids": [int(i) for i in (r["college_ids"] or "").split(",") if i],
        } for r in branches],
        "sections": [{
            "id": r["id"], "name": r["name"], "college_id": r["college_id"],
            "branch_id": r["branch_id"], "students": r["students"],
        } for r in sections],
    }


@router.get("/stats")
def batch_stats(
    batch: str,
    request: Request,
    college_id: Optional[int] = None,
    branch_id: Optional[int] = None,
    section_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    batch_record = db.query(Batch).filter(Batch.year == batch).first()
    if batch_record is None:
        return JSONResponse({"error": "Batch not found"}, status_code=404)
    bid = batch_record.id
    section_record = None
    if college_id is not None and not db.execute(text(
        'SELECT 1 FROM `Student` WHERE `batchId` = :bid AND `collegeId` = :college_id LIMIT 1'
    ), {"bid": bid, "college_id": college_id}).first():
        return JSONResponse({"error": "College not found for this batch"}, status_code=404)
    if branch_id is not None and not db.execute(text(
        'SELECT 1 FROM `Student` WHERE `batchId` = :bid AND `branchId` = :branch_id '
        'AND (:college_id IS NULL OR `collegeId` = :college_id) LIMIT 1'
    ), {"bid": bid, "branch_id": branch_id, "college_id": college_id}).first():
        return JSONResponse({"error": "Branch not found for this batch and college"}, status_code=404)
    if section_id is not None:
        section_record = db.execute(text(
            'SELECT id, name FROM `Section` WHERE id = :sid AND `batchId` = :bid '
            'AND (:college_id IS NULL OR `collegeId` = :college_id) '
            'AND (:branch_id IS NULL OR `branchId` = :branch_id)'
        ), {"sid": section_id, "bid": bid, "college_id": college_id,
            "branch_id": branch_id}).mappings().first()
        if section_record is None:
            return JSONResponse({"error": "Section not found for this batch"}, status_code=404)
    scope = (
        ' AND (:college_id IS NULL OR `collegeId` = :college_id)'
        ' AND (:branch_id IS NULL OR `branchId` = :branch_id)'
        ' AND (:section_id IS NULL OR `sectionId` = :section_id)'
    )
    student_scope = (
        ' AND (:college_id IS NULL OR s.`collegeId` = :college_id)'
        ' AND (:branch_id IS NULL OR s.`branchId` = :branch_id)'
        ' AND (:section_id IS NULL OR s.`sectionId` = :section_id)'
    )
    params = {
        "bid": bid, "college_id": college_id, "branch_id": branch_id,
        "section_id": section_id,
    }

    username = verify_token(request.cookies.get(SESSION_COOKIE))
    principal = _principal(username) if username else None
    is_admin = principal is not None

    # ── coverage + CGPA aggregates ─────────────────────────────────
    row = db.execute(text(
        'SELECT COUNT(*) AS students, COUNT(cgpa) AS with_cgpa, '
        'AVG(cgpa) AS avg_cgpa, '
        'SUM(CASE WHEN cgpa > 8 THEN 1 ELSE 0 END) AS gt8, '
        'SUM(CASE WHEN cgpa > 9 THEN 1 ELSE 0 END) AS gt9, '
        'SUM(CASE WHEN cgpa > 9.5 THEN 1 ELSE 0 END) AS gt9_5 '
        'FROM `Student` WHERE `batchId` = :bid' + scope), params).mappings().one()
    students, with_cgpa = row["students"], row["with_cgpa"]
    if (college_id is None and branch_id is None and section_id is None
            and students < MIN_STUDENTS):
        return JSONResponse(
            {"error": f"Not enough published data for batch {batch} — statistics "
                      "are shown only for batches with substantial ingested results."},
            status_code=422)
    if section_id is not None and students == 0:
        return JSONResponse(
            {"error": f"No students are assigned to section {section_record['name']} yet."},
            status_code=422)
    avg_cgpa = round(float(row["avg_cgpa"]), 2) if row["avg_cgpa"] is not None else None

    # ── CGPA histogram ─────────────────────────────────────────────
    cgpas = [r[0] for r in db.execute(text(
        'SELECT cgpa FROM `Student` WHERE `batchId` = :bid' + scope + ' AND cgpa IS NOT NULL'),
        params)]
    distribution = []
    for lo, hi in CGPA_BINS:
        n = sum(1 for c in cgpas if (lo <= c <= hi if hi == 10 else lo <= c < hi))
        distribution.append({
            "range": f"{lo}–{hi}", "count": n,
            "pct": round(100 * n / len(cgpas), 1) if cgpas else 0.0,
        })

    # ── average SGPA per semester (coalescing "01"/"1") ────────────
    sem_rows = db.execute(text(
        'SELECT g.semester, SUM(g.sgpa) AS total, COUNT(*) AS n '
        'FROM `StudentSgpa` g JOIN `Student` s ON s.id = g.student_id '
        'WHERE s.`batchId` = :bid' + student_scope + ' '
        'GROUP BY g.semester'), params).mappings()
    merged = defaultdict(lambda: [0.0, 0])
    for r in sem_rows:
        key = norm_sem(r["semester"])
        merged[key][0] += float(r["total"])
        merged[key][1] += r["n"]
    semester_avg_sgpa = [
        {"semester": sem, "avg_sgpa": round(tot / n, 2), "students": n}
        for sem, (tot, n) in sorted(
            merged.items(), key=lambda kv: int(kv[0]) if kv[0].isdigit() else 99)
        if n > 0
    ]

    # ── pass / failure %, best attempt per (student, paper) ────────
    pass_stmt = text(
        'SELECT COUNT(*) AS pairs, COALESCE(SUM(q.passed), 0) AS passed FROM ('
        '  SELECT sr.`studentId`, sr.`paperId`, '
        '         MAX(CASE WHEN sr.grade IN :good '
        '                   OR (sr.grade NOT IN :known AND sr.total_marks >= 40) '
        '              THEN 1 ELSE 0 END) AS passed '
        '  FROM `StudentResult` sr JOIN `Student` s ON s.id = sr.`studentId` '
        '  WHERE s.`batchId` = :bid' + student_scope + ' '
        '  GROUP BY sr.`studentId`, sr.`paperId`) q'
    ).bindparams(bindparam("good", expanding=True), bindparam("known", expanding=True))
    pass_row = db.execute(pass_stmt, {
        **params, "good": list(PASSING_GRADES),
        "known": list(PASSING_GRADES) + ["F"],
    }).mappings().one()
    pairs, passed = pass_row["pairs"], int(pass_row["passed"])
    pass_pct = round(100 * passed / pairs, 2) if pairs else None
    fail_pct = round(100 - pass_pct, 2) if pass_pct is not None else None

    # ── grade distribution (all recorded attempts) ─────────────────
    grade_rows = db.execute(text(
        'SELECT sr.grade, COUNT(*) AS n '
        'FROM `StudentResult` sr JOIN `Student` s ON s.id = sr.`studentId` '
        'WHERE s.`batchId` = :bid' + student_scope + ' '
        'GROUP BY sr.grade'), params).mappings()
    counts = {r["grade"]: r["n"] for r in grade_rows}
    total_results = sum(counts.values())
    grade_distribution = [
        {"grade": g, "count": counts.get(g, 0),
         "pct": round(100 * counts.get(g, 0) / total_results, 1) if total_results else 0.0}
        for g in GRADE_ORDER
    ]
    other = sum(n for g, n in counts.items() if g not in GRADE_ORDER)
    if other:
        grade_distribution.append({
            "grade": "Other", "count": other,
            "pct": round(100 * other / total_results, 1)})

    payload = {
        "batch": batch,
        "section": ({"id": section_record["id"], "name": section_record["name"]}
                    if section_record is not None else None),
        "coverage": {
            "students": students,
            "students_with_cgpa": with_cgpa,
            "semesters_ingested": [s["semester"] for s in semester_avg_sgpa],
            "total_results": total_results,
        },
        "avg_cgpa": avg_cgpa,
        "cgpa_above_8_pct": round(100 * int(row["gt8"]) / with_cgpa, 2) if with_cgpa else None,
        "cgpa_above_9_pct": round(100 * int(row["gt9"]) / with_cgpa, 2) if with_cgpa else None,
        "cgpa_above_9_5_pct": round(100 * int(row["gt9_5"]) / with_cgpa, 2) if with_cgpa else None,
        "pass_pct": pass_pct,
        "fail_pct": fail_pct,
        "semester_avg_sgpa": semester_avg_sgpa,
        "grade_distribution": grade_distribution,
        "cgpa_distribution": distribution,
    }

    # ── top / bottom performers (admin only — names students) ──────
    if is_admin:
        def performers(order: str):
            college_scope = " AND `collegeId` = :college_id" if principal.role == COLLEGE_ADMIN else ""
            performer_params = {**params}
            if principal.role == COLLEGE_ADMIN:
                performer_params["college_id"] = principal.college_id
            rows = db.execute(text(
                'SELECT roll_number, name, cgpa FROM `Student` '
                'WHERE `batchId` = :bid' + scope + college_scope + ' AND cgpa IS NOT NULL '
                f'ORDER BY cgpa {order}, roll_number ASC LIMIT 10'),
                performer_params).mappings()
            return [{"roll_number": r["roll_number"], "name": r["name"],
                     "cgpa": r["cgpa"]} for r in rows]
        payload["top_performers"] = performers("DESC")
        payload["bottom_performers"] = performers("ASC")

    return payload


@router.get("/stats/subjects")
def stats_subjects(
    batch: str,
    college_id: Optional[int] = None,
    branch_id: Optional[int] = None,
    section_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    """Per-paper breakdown: student count, best-attempt pass %, average
    marks, and the single topper for each paper in scope."""
    batch_record = db.query(Batch).filter(Batch.year == batch).first()
    if batch_record is None:
        return JSONResponse({"error": "Batch not found"}, status_code=404)
    bid = batch_record.id
    student_scope = (
        ' AND (:college_id IS NULL OR s.`collegeId` = :college_id)'
        ' AND (:branch_id IS NULL OR s.`branchId` = :branch_id)'
        ' AND (:section_id IS NULL OR s.`sectionId` = :section_id)'
    )
    params = {
        "bid": bid, "college_id": college_id, "branch_id": branch_id,
        "section_id": section_id,
    }

    breakdown_stmt = text(
        'SELECT p.id AS paper_id, p.code, p.name, p.credits, p.semester, '
        '       COUNT(*) AS students, '
        '       SUM(q.passed) AS passed, AVG(q.best_marks) AS avg_marks '
        'FROM ('
        '  SELECT sr.`studentId`, sr.`paperId`, '
        f'        {PASSED_CASE} AS passed, '
        '         MAX(sr.total_marks) AS best_marks '
        '  FROM `StudentResult` sr JOIN `Student` s ON s.id = sr.`studentId` '
        '  WHERE s.`batchId` = :bid' + student_scope + ' '
        '  GROUP BY sr.`studentId`, sr.`paperId`) q '
        'JOIN `Paper` p ON p.id = q.`paperId` '
        'GROUP BY p.id, p.code, p.name, p.credits, p.semester'
    ).bindparams(bindparam("good", expanding=True), bindparam("known", expanding=True))
    rows = db.execute(breakdown_stmt, {
        **params, "good": list(PASSING_GRADES),
        "known": list(PASSING_GRADES) + ["F"],
    }).mappings().all()

    topper_stmt = text(
        'SELECT paper_id, roll_number, name, total_marks FROM ('
        '  SELECT sr.`paperId` AS paper_id, s.roll_number, s.name, sr.total_marks, '
        '         ROW_NUMBER() OVER (PARTITION BY sr.`paperId` '
        '                            ORDER BY sr.total_marks DESC, s.roll_number ASC) AS rn '
        '  FROM `StudentResult` sr JOIN `Student` s ON s.id = sr.`studentId` '
        '  WHERE s.`batchId` = :bid' + student_scope + ') t '
        'WHERE rn = 1'
    )
    toppers = {
        r["paper_id"]: {"roll_number": r["roll_number"], "name": r["name"],
                        "total_marks": r["total_marks"]}
        for r in db.execute(topper_stmt, params).mappings()
    }

    subjects = []
    for r in rows:
        students = r["students"]
        passed = int(r["passed"] or 0)
        subjects.append({
            "paper_id": r["paper_id"], "code": r["code"], "name": r["name"],
            "credits": r["credits"], "semester": norm_sem(r["semester"]),
            "students": students,
            "pass_pct": round(100 * passed / students, 2) if students else None,
            "avg_marks": round(float(r["avg_marks"]), 1) if r["avg_marks"] is not None else None,
            "topper": toppers.get(r["paper_id"]),
        })
    subjects.sort(key=lambda s: (
        int(s["semester"]) if s["semester"].isdigit() else 99,
        s["pass_pct"] if s["pass_pct"] is not None else 101,
    ))
    return {"batch": batch, "subjects": subjects}


COMPARE_DIMENSIONS = {
    "college": ("College", "collegeId"),
    "branch": ("Branch", "branchId"),
    "section": ("Section", "sectionId"),
}
DIMENSION_ORDER = ["college", "branch", "section"]


@router.get("/stats/compare")
def stats_compare(
    batch: str,
    compare_by: str,
    college_id: Optional[int] = None,
    branch_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    """Every college/branch/section in a batch, side by side, instead of
    picking one at a time. Narrowed only by levels ABOVE compare_by — e.g.
    comparing branches can be scoped to one college, but comparing colleges
    ignores any college_id/branch_id passed in."""
    if compare_by not in COMPARE_DIMENSIONS:
        return JSONResponse(
            {"error": "compare_by must be college, branch or section"}, status_code=400)
    batch_record = db.query(Batch).filter(Batch.year == batch).first()
    if batch_record is None:
        return JSONResponse({"error": "Batch not found"}, status_code=404)
    bid = batch_record.id
    table, fk = COMPARE_DIMENSIONS[compare_by]

    above = DIMENSION_ORDER[:DIMENSION_ORDER.index(compare_by)]
    scope_sql = ""
    params = {"bid": bid}
    if "college" in above:
        scope_sql += ' AND (:college_id IS NULL OR s.`collegeId` = :college_id)'
        params["college_id"] = college_id
    if "branch" in above:
        scope_sql += ' AND (:branch_id IS NULL OR s.`branchId` = :branch_id)'
        params["branch_id"] = branch_id

    cgpa_stmt = text(
        f'SELECT d.id, d.name, COUNT(s.id) AS students, COUNT(s.cgpa) AS with_cgpa, '
        f'       AVG(s.cgpa) AS avg_cgpa, '
        f'       SUM(CASE WHEN s.cgpa > 8 THEN 1 ELSE 0 END) AS gt8 '
        f'FROM `{table}` d JOIN `Student` s ON s.`{fk}` = d.id '
        'WHERE s.`batchId` = :bid' + scope_sql + ' '
        'GROUP BY d.id, d.name'
    )
    cgpa_rows = {r["id"]: r for r in db.execute(cgpa_stmt, params).mappings()}

    pass_stmt = text(
        'SELECT dim_id, COUNT(*) AS pairs, COALESCE(SUM(passed), 0) AS passed FROM ('
        f'  SELECT sr.`studentId`, sr.`paperId`, s.`{fk}` AS dim_id, '
        f'         {PASSED_CASE} AS passed '
        '  FROM `StudentResult` sr JOIN `Student` s ON s.id = sr.`studentId` '
        '  WHERE s.`batchId` = :bid' + scope_sql + ' '
        f'  GROUP BY sr.`studentId`, sr.`paperId`, s.`{fk}`) q '
        'WHERE dim_id IS NOT NULL '
        'GROUP BY dim_id'
    ).bindparams(bindparam("good", expanding=True), bindparam("known", expanding=True))
    pass_rows = {r["dim_id"]: r for r in db.execute(pass_stmt, {
        **params, "good": list(PASSING_GRADES), "known": list(PASSING_GRADES) + ["F"],
    }).mappings()}

    rows = []
    for dim_id, c in cgpa_rows.items():
        students = c["students"]
        with_cgpa = c["with_cgpa"]
        p = pass_rows.get(dim_id)
        pass_pct = round(100 * int(p["passed"]) / p["pairs"], 2) if p and p["pairs"] else None
        rows.append({
            "id": dim_id, "name": c["name"], "students": students,
            "avg_cgpa": round(float(c["avg_cgpa"]), 2) if c["avg_cgpa"] is not None else None,
            "cgpa_above_8_pct": round(100 * int(c["gt8"]) / with_cgpa, 2) if with_cgpa else None,
            "pass_pct": pass_pct,
        })
    rows.sort(key=lambda r: r["name"])
    return {"batch": batch, "compare_by": compare_by, "rows": rows}


@router.get("/stats/semester-trend")
def stats_semester_trend(
    semester: str,
    college_id: Optional[int] = None,
    branch_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    """Average SGPA for one semester, compared across every batch year.
    Section scoping isn't offered — a Section row belongs to exactly one
    batch, so "the same section across batches" isn't a meaningful
    comparison."""
    target = norm_sem(semester)
    rows = db.execute(text(
        'SELECT ba.year AS batch_year, g.semester, g.sgpa '
        'FROM `StudentSgpa` g JOIN `Student` s ON s.id = g.student_id '
        'JOIN `Batch` ba ON s.`batchId` = ba.id '
        'WHERE (:college_id IS NULL OR s.`collegeId` = :college_id) '
        '  AND (:branch_id IS NULL OR s.`branchId` = :branch_id)'
    ), {"college_id": college_id, "branch_id": branch_id}).mappings()

    by_batch = defaultdict(lambda: [0.0, 0])
    for r in rows:
        if norm_sem(r["semester"]) != target:
            continue
        tot, n = by_batch[r["batch_year"]]
        by_batch[r["batch_year"]] = [tot + float(r["sgpa"]), n + 1]

    trend = [
        {"batch": year, "avg_sgpa": round(tot / n, 2), "students": n}
        for year, (tot, n) in sorted(by_batch.items())
        if n > 0
    ]
    return {"semester": target, "trend": trend}
