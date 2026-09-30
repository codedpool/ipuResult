"""Public marksheet lookup — port of client/app/api/result/[rollno]."""
import re

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session

from app.db import get_db
from app.serializers import load_student, student_json

router = APIRouter(prefix="/api", tags=["results"])


def _norm_sem(value: str) -> str:
    match = re.search(r"\d+", str(value or ""))
    return str(int(match.group())) if match else str(value or "")


def _attempt_key(row):
    """Sort result attempts by exam sitting, then result/import recency."""
    session = row.examSession
    sitting = str(session.exam_name or "")
    year = re.search(r"20\d{2}", sitting)
    month_names = {
        "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
        "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
    }
    month = re.search(
        r"jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec", sitting.lower()
    )
    sitting_order = (
        int(year.group()) * 12 + month_names[month.group()]
        if year else -1
    )
    result_date = session.result_date
    inserted_at = row.inserted_at
    return (
        sitting_order,
        result_date.timestamp() if result_date else 0,
        inserted_at.timestamp() if inserted_at else 0,
        row.id or 0,
    )


def _same_paper(left, right) -> bool:
    """Match duplicate scheme/college codes for the same paper."""
    left_credits = left.schemePaper.credits if left.schemePaper else left.paper.credits
    right_credits = right.schemePaper.credits if right.schemePaper else right.paper.credits
    if left_credits != right_credits:
        return False
    left_title = left.schemePaper.name if left.schemePaper and left.schemePaper.name else left.paper.name or ""
    right_title = right.schemePaper.name if right.schemePaper and right.schemePaper.name else right.paper.name or ""
    left_name = re.sub(r"[^A-Z0-9]", "", left_title.upper())
    right_name = re.sub(r"[^A-Z0-9]", "", right_title.upper())
    if left_name and left_name == right_name:
        return True
    left_code = re.search(r"(\d{3,})$", left.paper.code or "")
    right_code = re.search(r"(\d{3,})$", right.paper.code or "")
    return bool(left_code and right_code and left_code.group()[-3:] == right_code.group()[-3:])


@router.get("/result/{rollno}")
def get_result(rollno: str, db: Session = Depends(get_db)):
    student = load_student(db, roll_number=rollno)
    if student is None:
        return JSONResponse({"error": "Student not found"}, status_code=404)
    return {"student": student_json(student)}


@router.get("/result/{rollno}/marksheet/{semester}")
def download_marksheet(rollno: str, semester: str, db: Session = Depends(get_db)):
    """Download an unofficial, print-ready semester grade sheet PDF."""
    student = load_student(db, roll_number=rollno)
    if student is None:
        return JSONResponse({"error": "Student not found"}, status_code=404)

    target_semester = _norm_sem(semester)
    semester_rows = [
        result for result in student.studentResults
        if _norm_sem(result.examSession.semester) == target_semester
    ]
    if not semester_rows:
        return JSONResponse({"error": "No results for that semester"}, status_code=404)

    # Match the public result view: merge alias codes for a paper and retain
    # only the latest attempt in the statement.
    groups = []
    for row in semester_rows:
        group = next((g for g in groups if _same_paper(g[0], row)), None)
        if group is None:
            groups.append([row])
        else:
            group.append(row)
    latest_rows = [max(group, key=_attempt_key) for group in groups]
    latest_rows.sort(key=lambda row: (row.paper.code or "").lower())
    latest_session = max(semester_rows, key=_attempt_key).examSession

    try:
        from app.marksheet_pdf import create_semester_pdf
        pdf_bytes = create_semester_pdf(
            student, target_semester, latest_rows, latest_session
        )
    except ImportError as exc:
        return JSONResponse(
            {"error": "PDF generation is unavailable. Install the server requirements."},
            status_code=503,
        )

    safe_roll = re.sub(r"[^A-Za-z0-9_-]", "_", student.roll_number)
    filename = f"{safe_roll}-semester-{target_semester}-grade-sheet.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
