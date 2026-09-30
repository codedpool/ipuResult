"""JSON shapes matching what the old Prisma routes returned.

The React components (ResultViewer, AdminEdit) were written against Prisma's
include output, so key names and nesting must stay byte-compatible.
"""
from datetime import datetime
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session, selectinload

from app.models import MasterStudent, Student, StudentResult


def _iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    # Prisma serializes DateTime as ISO-8601 with a Z suffix.
    return dt.isoformat() + ("Z" if dt.tzinfo is None else "")


def college_json(c) -> Dict[str, Any]:
    return {"id": c.id, "code": c.code, "name": c.name}


def programme_json(p) -> Dict[str, Any]:
    return {"id": p.id, "code": p.code, "name": p.name}


def batch_json(b) -> Dict[str, Any]:
    return {"id": b.id, "year": b.year}


def paper_json(p) -> Dict[str, Any]:
    return {
        "id": p.id,
        "code": p.code,
        "name": p.name,
        "credits": p.credits,
        "semester": p.semester,
        "programmeId": p.programmeId,
    }


def exam_session_json(e) -> Dict[str, Any]:
    return {
        "id": e.id,
        "exam_name": e.exam_name,
        "semester": e.semester,
        "batchId": e.batchId,
        "examination_type": e.examination_type,
        "result_date": _iso(e.result_date),
        "programmeId": e.programmeId,
    }


def result_json(r: StudentResult) -> Dict[str, Any]:
    paper = paper_json(r.paper)
    # SchemePaper is the authoritative title/credit definition for newly
    # ingested results. Paper remains for backward compatibility with records
    # created before scheme-aware storage was introduced.
    if r.schemePaper is not None:
        paper["name"] = r.schemePaper.name
        paper["credits"] = r.schemePaper.credits
        paper["semester"] = r.schemePaper.semester or paper["semester"]
    return {
        "id": r.id,
        "studentId": r.studentId,
        "paperId": r.paperId,
        "examSessionId": r.examSessionId,
        "internal_marks": r.internal_marks,
        "external_marks": r.external_marks,
        "total_marks": r.total_marks,
        "grade": r.grade,
        "has_internal": r.has_internal,
        "credits_secured": r.credits_secured,
        "inserted_at": _iso(r.inserted_at),
        "paper": paper,
        "examSession": exam_session_json(r.examSession),
    }


def sgpa_json(s) -> Dict[str, Any]:
    return {
        "id": s.id,
        "student_id": s.student_id,
        "semester": s.semester,
        "sgpa": s.sgpa,
        "total_credits": s.total_credits,
        "created_at": _iso(s.created_at),
    }


def student_json(student: Student) -> Dict[str, Any]:
    # Prisma ordered by examSession.semester asc, then paper.code asc —
    # string (lexicographic) ordering, reproduced here.
    results = sorted(
        student.studentResults,
        key=lambda r: (r.examSession.semester or "", r.paper.code or ""),
    )
    return {
        "id": student.id,
        "roll_number": student.roll_number,
        "enrollment_number": (
            student.masterStudent.enrollment_number
            if student.masterStudent is not None else student.roll_number
        ),
        "name": student.name,
        "sid": student.sid,
        "scheme_id": student.scheme_id,
        "collegeId": student.collegeId,
        "programmeId": student.programmeId,
        "batchId": student.batchId,
        "cgpa": student.cgpa,
        "academic_status": student.academic_status,
        "current_status": (
            student.masterStudent.current_status if student.masterStudent is not None else None
        ),
        "current_batch": (
            batch_json(student.masterStudent.currentBatch)
            if student.masterStudent is not None and student.masterStudent.currentBatch is not None
            else None
        ),
        "branch": (
            {"id": student.branch.id, "name": student.branch.name}
            if student.branch is not None else None
        ),
        "section": (
            {"id": student.section.id, "name": student.section.name}
            if student.section is not None else None
        ),
        "scheme": (
            {"id": student.scheme.id, "code": student.scheme.code}
            if student.scheme is not None else None
        ),
        "college": college_json(student.college),
        "programme": programme_json(student.programme),
        "batch": batch_json(student.batch),
        "studentResults": [result_json(r) for r in results],
        "sgpaHistory": [sgpa_json(s) for s in student.sgpaHistory],
    }


def load_student(db: Session, *, roll_number: Optional[str] = None,
                 student_id: Optional[int] = None) -> Optional[Student]:
    """Fetch a student with everything the marksheet view needs."""
    q = db.query(Student).options(
        selectinload(Student.college),
        selectinload(Student.programme),
        selectinload(Student.batch),
        selectinload(Student.masterStudent).selectinload(MasterStudent.currentBatch),
        selectinload(Student.branch),
        selectinload(Student.section),
        selectinload(Student.scheme),
        selectinload(Student.studentResults).selectinload(StudentResult.paper),
        selectinload(Student.studentResults).selectinload(StudentResult.schemePaper),
        selectinload(Student.studentResults).selectinload(StudentResult.examSession),
        selectinload(Student.sgpaHistory),
    )
    if roll_number is not None:
        return q.filter(Student.roll_number == roll_number).first()
    return q.filter(Student.id == student_id).first()
