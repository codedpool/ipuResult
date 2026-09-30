"""Batch export as .xlsx — port of client/app/api/download-excel. Admin-only."""
import io
import re
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.orm import Session, selectinload

from app.auth import AdminPrincipal, COLLEGE_ADMIN, require_admin
from app.db import get_db
from app.models import Batch, ExamSession, Paper, Student, StudentResult

router = APIRouter(prefix="/api", tags=["excel"])

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def sem_variants(value) -> list:
    """Every stored spelling of a semester number — so a coalesced request for
    "1" still matches results filed under "01" (and vice-versa)."""
    s = str(value if value is not None else "").strip()
    m = re.search(r"\d+", s)
    bare = str(int(m.group(0))) if m else s
    return list({s, bare, bare.zfill(2)})


@router.get("/download-excel")
def download_excel(
    batch: Optional[str] = None,
    semester: Optional[str] = None,
    downloadAll: str = "false",
    db: Session = Depends(get_db),
    _admin: AdminPrincipal = Depends(require_admin),
):
    download_all = downloadAll == "true"

    if not batch:
        return JSONResponse({"error": "Batch is required"}, status_code=400)

    batch_record = db.query(Batch).filter(Batch.year == batch).first()
    if batch_record is None:
        return JSONResponse({"error": "Batch not found"}, status_code=404)

    q = (
        db.query(StudentResult)
        .join(Student, StudentResult.studentId == Student.id)
        .join(ExamSession, StudentResult.examSessionId == ExamSession.id)
        .join(Paper, StudentResult.paperId == Paper.id)
        .options(
            selectinload(StudentResult.student).selectinload(Student.college),
            selectinload(StudentResult.student).selectinload(Student.programme),
            selectinload(StudentResult.student).selectinload(Student.batch),
            selectinload(StudentResult.paper),
            selectinload(StudentResult.examSession),
        )
        .filter(Student.batchId == batch_record.id)
    )
    if _admin.role == COLLEGE_ADMIN:
        q = q.filter(Student.collegeId == _admin.college_id)
    if not download_all and semester:
        q = q.filter(ExamSession.semester.in_(sem_variants(semester)))

    results = q.order_by(
        Student.roll_number.asc(), ExamSession.semester.asc(), Paper.code.asc()
    ).all()

    if not results:
        return JSONResponse(
            {"error": "No results found for the specified criteria"}, status_code=404
        )

    rows = [
        {
            "Roll Number": r.student.roll_number,
            "Student Name": r.student.name,
            "SID": r.student.sid or "N/A",
            "College Code": r.student.college.code,
            "College Name": r.student.college.name,
            "Programme Code": r.student.programme.code,
            "Programme Name": r.student.programme.name,
            "Batch": r.student.batch.year,
            "Semester": r.examSession.semester,
            "Exam Name": r.examSession.exam_name,
            "Paper Code": r.paper.code,
            "Credits": r.paper.credits,
            "Internal Marks": r.internal_marks if r.has_internal else "N/A",
            "External Marks": r.external_marks if r.has_internal else "N/A",
            "Total Marks": r.total_marks,
            "Grade": r.grade,
            "Credits Secured": r.credits_secured or "N/A",
            "CGPA": r.student.cgpa or "N/A",
        }
        for r in results
    ]

    df = pd.DataFrame(rows)
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        df.to_excel(writer, index=False, sheet_name="Results")
        ws = writer.sheets["Results"]
        # Auto-size columns (capped), mirroring the old SheetJS export.
        for idx, col in enumerate(df.columns, start=1):
            max_len = max(
                [len(str(col))] + [len(str(v)) for v in df[col].head(2000)]
            )
            ws.column_dimensions[ws.cell(row=1, column=idx).column_letter].width = min(
                max_len + 2, 50
            )
    buf.seek(0)

    filename = (
        f"Results_Batch_{batch}_All_Semesters.xlsx"
        if download_all
        else f"Results_Batch_{batch}_Semester_{semester}.xlsx"
    )
    return StreamingResponse(
        buf,
        media_type=XLSX_MIME,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
