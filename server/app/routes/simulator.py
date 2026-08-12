"""CGPA simulator — what-if projection for a hypothetical semester. Public.

The student enters expected grades (or total marks) and credits for upcoming
papers. The projected SGPA uses the same grade-point rules as the portal
(app.grading); if an enrollment number is supplied, the projection is
combined with the stored SGPA history to produce a projected CGPA.
"""
from typing import List, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.grading import grade_point
from app.models import Student, StudentSgpa

router = APIRouter(prefix="/api", tags=["simulator"])


class SimPaper(BaseModel):
    credits: int = Field(ge=0, le=40)
    grade: Optional[str] = None
    total_marks: Optional[int] = Field(default=None, ge=0, le=100)


class SimBody(BaseModel):
    roll_number: Optional[str] = None
    papers: List[SimPaper] = Field(min_length=1, max_length=30)


@router.post("/cgpa-simulator")
def simulate(body: SimBody, db: Session = Depends(get_db)):
    # ── hypothetical semester SGPA ─────────────────────────────────
    num = 0.0
    den = 0
    skipped = 0
    for p in body.papers:
        grade = p.grade.strip().upper() if p.grade else None
        gp = grade_point(grade or None, p.total_marks)
        if gp is None or p.credits <= 0:
            skipped += 1
            continue
        num += gp * p.credits
        den += p.credits
    if den == 0:
        return JSONResponse(
            {"error": "No usable papers — each needs credits plus a grade or total marks."},
            status_code=400)
    sim_sgpa = round(num / den, 2)

    result = {
        "simulated_sgpa": sim_sgpa,
        "simulated_credits": den,
        "papers_counted": len(body.papers) - skipped,
        "papers_skipped": skipped,
        "current_cgpa": None,
        "projected_cgpa": sim_sgpa,  # with no history, CGPA == this semester
        "prior_credits": 0,
    }

    # ── combine with stored history for a projected CGPA ──────────
    if body.roll_number:
        student = (db.query(Student)
                   .filter(Student.roll_number == body.roll_number.strip())
                   .first())
        if student is None:
            return JSONResponse({"error": "Student not found"}, status_code=404)
        history = (db.query(StudentSgpa)
                   .filter(StudentSgpa.student_id == student.id).all())
        ws = sum(s.sgpa * s.total_credits for s in history)
        tc = sum(s.total_credits for s in history)
        result["current_cgpa"] = student.cgpa
        result["prior_credits"] = tc
        result["projected_cgpa"] = round((ws + num) / (tc + den), 2) if (tc + den) else sim_sgpa
        result["student_name"] = student.name

    return result
