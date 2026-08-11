"""Grade-point rules and SGPA/CGPA recomputation.

Mirror of the grading table in the README and the old admin/edit route: named
grades map directly; otherwise points fall back to total marks. A paper with
no usable grade or marks is excluded from SGPA entirely.
"""
from collections import defaultdict
from typing import Optional

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session, selectinload

from app.models import Student, StudentResult, StudentSgpa

GRADE_POINTS = {"O": 10, "A+": 9, "A": 8, "B+": 7, "B": 6, "C": 5, "P": 4, "F": 0}


def gp_from_marks(marks: Optional[int]) -> int:
    if marks is None:
        return 0
    if marks >= 90:
        return 10
    if marks >= 75:
        return 9
    if marks >= 65:
        return 8
    if marks >= 55:
        return 7
    if marks >= 50:
        return 6
    if marks >= 45:
        return 5
    if marks >= 40:
        return 4
    return 0


def grade_point(grade: Optional[str], total: Optional[int]) -> Optional[int]:
    """None means the paper has no usable result and is excluded from SGPA."""
    if grade and grade in GRADE_POINTS:
        return GRADE_POINTS[grade]
    if total is None:
        return None
    return gp_from_marks(total)


def recompute_for_student(db: Session, student_id: int) -> None:
    """Recompute every semester SGPA and the CGPA for one student.

    Runs inside the caller's transaction (no commit here).
    """
    results = (
        db.query(StudentResult)
        .options(
            selectinload(StudentResult.paper),
            selectinload(StudentResult.examSession),
        )
        .filter(StudentResult.studentId == student_id)
        .all()
    )

    by_sem = defaultdict(list)
    for r in results:
        sem = r.examSession.semester if r.examSession and r.examSession.semester else "N/A"
        by_sem[sem].append(r)

    for semester, rows in by_sem.items():
        num = 0.0
        den = 0
        for r in rows:
            gp = grade_point(r.grade, r.total_marks)
            if gp is None:
                continue
            credits = r.paper.credits if r.paper and r.paper.credits else 0
            num += gp * credits
            den += credits
        sgpa = round(num / den, 2) if den > 0 else 0.0

        stmt = pg_insert(StudentSgpa).values(
            student_id=student_id,
            semester=semester,
            sgpa=sgpa,
            total_credits=den,
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=["student_id", "semester"],
            set_={"sgpa": sgpa, "total_credits": den},
        )
        db.execute(stmt)

    sgpas = (
        db.query(StudentSgpa).filter(StudentSgpa.student_id == student_id).all()
    )
    ws = sum(s.sgpa * s.total_credits for s in sgpas)
    tc = sum(s.total_credits for s in sgpas)
    cgpa = round(ws / tc, 2) if tc > 0 else None
    db.query(Student).filter(Student.id == student_id).update({"cgpa": cgpa})
