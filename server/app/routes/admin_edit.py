"""Correct a record — port of client/app/api/admin/edit. Admin-only."""
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import (
    AdminPrincipal,
    require_admin,
    require_college_access,
    require_super_admin,
)
from app.db import get_db
from app.grading import recompute_for_student
from app.models import Batch, Branch, ExamSession, Paper, Programme, SchemePaper, Student, StudentResult
from app.routes.batch_info import norm_sem
from app.serializers import load_student, student_json

router = APIRouter(prefix="/api/admin", tags=["admin"])

STUDENT_FIELDS = {"name", "roll_number", "sid", "scheme_id"}
STUDENT_STATUS_VALUES = {"regular", "not_promoted"}


def to_int_or_none(v) -> Optional[int]:
    if v == "" or v is None:
        return None
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


class EditBody(BaseModel):
    op: str
    old_roll_number: Optional[str] = None
    new_roll_number: Optional[str] = None
    # op == "student"
    roll_number: Optional[str] = None
    field: Optional[str] = None
    value: Optional[Any] = None
    # op == "result"
    resultId: Optional[int] = None
    fields: Optional[Dict[str, Any]] = None


class AddResultBody(BaseModel):
    roll_number: str
    paper_id: int
    exam_session_id: int
    internal_marks: Optional[int] = None
    external_marks: Optional[int] = None
    total_marks: Optional[int] = None
    grade: str


class AddBranchBody(BaseModel):
    programme_id: int
    name: str


@router.get("/branch-options")
def branch_options(db: Session = Depends(get_db),
                   _admin: AdminPrincipal = Depends(require_super_admin)):
    programmes = db.query(Programme).order_by(Programme.name).all()
    branches = db.query(Branch).join(Programme).order_by(Programme.name, Branch.name).all()
    return {
        "programmes": [{"id": p.id, "code": p.code, "name": p.name} for p in programmes],
        "branches": [{
            "id": b.id, "name": b.name,
            "programme": {"id": b.programme.id, "code": b.programme.code, "name": b.programme.name},
        } for b in branches],
    }


@router.post("/branches")
def add_branch(body: AddBranchBody, db: Session = Depends(get_db),
               _admin: AdminPrincipal = Depends(require_super_admin)):
    programme = db.query(Programme).filter(Programme.id == body.programme_id).first()
    if programme is None:
        return JSONResponse({"ok": False, "error": "Programme not found"}, status_code=404)
    name = body.name.strip()
    if not name:
        return JSONResponse({"ok": False, "error": "Branch name is required"}, status_code=400)
    existing = db.query(Branch).filter(
        Branch.programmeId == programme.id, Branch.name == name
    ).first()
    if existing is not None:
        return JSONResponse({"ok": False, "error": "This branch already exists for the programme"}, status_code=409)
    branch = Branch(name=name, programmeId=programme.id)
    db.add(branch)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return JSONResponse({"ok": False, "error": "This branch already exists for the programme"}, status_code=409)
    return {"ok": True, "branch": {
        "id": branch.id, "name": branch.name,
        "programme": {"id": programme.id, "code": programme.code, "name": programme.name},
    }}


@router.get("/result-options/{roll_number}")
def result_options(roll_number: str, db: Session = Depends(get_db),
                   _admin: AdminPrincipal = Depends(require_admin)):
    student = db.query(Student).filter(Student.roll_number == roll_number).first()
    if student is None:
        return JSONResponse({"error": "Student not found"}, status_code=404)
    require_college_access(_admin, student.collegeId)
    papers = db.query(Paper).filter(
        Paper.programmeId == student.programmeId
    ).order_by(Paper.semester, Paper.code).all()
    sessions = db.query(ExamSession).filter(
        ExamSession.programmeId == student.programmeId,
        or_(ExamSession.batchId == student.batchId, ExamSession.batchId.is_(None)),
    ).order_by(ExamSession.semester, ExamSession.exam_name).all()
    return {
        "papers": [{
            "id": p.id, "code": p.code, "name": p.name,
            "semester": p.semester, "credits": p.credits,
        } for p in papers],
        "exam_sessions": [{
            "id": e.id, "exam_name": e.exam_name, "semester": e.semester,
            "examination_type": e.examination_type,
        } for e in sessions],
    }


@router.post("/add-result")
def add_result(body: AddResultBody, db: Session = Depends(get_db),
               _admin: AdminPrincipal = Depends(require_admin)):
    student = db.query(Student).filter(Student.roll_number == body.roll_number.strip()).first()
    paper = db.query(Paper).filter(Paper.id == body.paper_id).first()
    session = db.query(ExamSession).filter(ExamSession.id == body.exam_session_id).first()
    if student is None:
        return JSONResponse({"ok": False, "error": "Student not found"}, status_code=404)
    require_college_access(_admin, student.collegeId)
    if paper is None or session is None:
        return JSONResponse({"ok": False, "error": "Paper or exam session not found"}, status_code=404)
    if paper.programmeId != student.programmeId or session.programmeId != student.programmeId:
        return JSONResponse(
            {"ok": False, "error": "Paper and exam session must match the student's programme"},
            status_code=400,
        )
    if session.batchId is not None and session.batchId != student.batchId:
        return JSONResponse(
            {"ok": False, "error": "Exam session batch must match the student's batch"},
            status_code=400,
        )
    if (paper.semester and session.semester
            and norm_sem(paper.semester) != norm_sem(session.semester)):
        return JSONResponse(
            {"ok": False, "error": "Paper and exam session semesters must match"},
            status_code=400,
        )
    if db.query(StudentResult.id).filter(
        StudentResult.studentId == student.id,
        StudentResult.paperId == paper.id,
        StudentResult.examSessionId == session.id,
    ).first():
        return JSONResponse(
            {"ok": False, "error": "A result for this paper and exam session already exists"},
            status_code=409,
        )
    total = body.total_marks
    if total is None and (body.internal_marks is not None or body.external_marks is not None):
        total = (body.internal_marks or 0) + (body.external_marks or 0)
    if total is None:
        return JSONResponse(
            {"ok": False, "error": "Enter total marks or at least one component mark"},
            status_code=400,
        )
    grade = body.grade.strip().upper()
    if not grade:
        return JSONResponse({"ok": False, "error": "Grade is required"}, status_code=400)

    scheme_paper = None
    if student.schemeId is not None:
        scheme_paper = db.query(SchemePaper).filter(
            SchemePaper.schemeId == student.schemeId,
            or_(SchemePaper.official_code == paper.code,
                SchemePaper.legacy_code == paper.code),
        ).first()
    db.add(StudentResult(
        studentId=student.id,
        paperId=paper.id,
        schemePaperId=scheme_paper.id if scheme_paper else None,
        examSessionId=session.id,
        internal_marks=body.internal_marks,
        external_marks=body.external_marks,
        total_marks=total,
        grade=grade,
        has_internal=body.internal_marks is not None,
        credits_secured=None,
    ))
    try:
        db.flush()
        recompute_for_student(db, student.id)
        db.commit()
    except IntegrityError:
        db.rollback()
        return JSONResponse(
            {"ok": False, "error": "A result for this paper and exam session already exists"},
            status_code=409,
        )
    return {"ok": True, "student": student_json(load_student(db, student_id=student.id))}


@router.post("/edit")
def edit(body: EditBody, db: Session = Depends(get_db),
         _admin: AdminPrincipal = Depends(require_admin)):
    if body.op == "map_roll":
        old_roll = (body.old_roll_number or "").strip()
        new_roll = (body.new_roll_number or "").strip()
        if not old_roll or not new_roll or old_roll == new_roll:
            return JSONResponse(
                {"ok": False, "error": "Enter two different enrollment numbers"},
                status_code=400,
            )
        old_student = db.query(Student).filter(Student.roll_number == old_roll).first()
        new_student = db.query(Student).filter(Student.roll_number == new_roll).first()
        if old_student is None or new_student is None:
            return JSONResponse(
                {"ok": False, "error": "Both enrollment numbers must have a student record"},
                status_code=404,
            )
        require_college_access(_admin, old_student.collegeId)
        require_college_access(_admin, new_student.collegeId)
        if old_student.masterStudentId is None or new_student.masterStudentId is None:
            return JSONResponse(
                {"ok": False, "error": "Both student records need a master identity record"},
                status_code=409,
            )
        old_student.masterStudentId = new_student.masterStudentId
        db.commit()
        student = load_student(db, student_id=new_student.id)
        return {"ok": True, "student": student_json(student)}

    # ── edit a student identity field ──────────────────────────────
    if body.op == "student":
        if body.field not in STUDENT_FIELDS | {"current_status", "current_batch"}:
            return JSONResponse(
                {"ok": False, "error": f'Field "{body.field}" is not editable'},
                status_code=400,
            )
        v = body.value.strip() if isinstance(body.value, str) else body.value
        if body.field == "roll_number" and not v:
            return JSONResponse(
                {"ok": False, "error": "Enrollment number cannot be empty"},
                status_code=400,
            )
        existing = (
            db.query(Student).filter(Student.roll_number == body.roll_number).first()
        )
        if existing is None:
            return JSONResponse(
                {"ok": False, "error": "Student not found"}, status_code=404
            )
        require_college_access(_admin, existing.collegeId)
        try:
            if body.field in {"current_status", "current_batch"}:
                if existing.masterStudent is None:
                    return JSONResponse(
                        {"ok": False, "error": "Student has no master identity record"},
                        status_code=409,
                    )
                if body.field == "current_status":
                    status = str(v or "").strip().lower().replace(" ", "_")
                    if status in {"regular_student", "regular"}:
                        status = "regular"
                    if status not in STUDENT_STATUS_VALUES:
                        return JSONResponse(
                            {"ok": False, "error": "Status must be regular or not promoted"},
                            status_code=400,
                        )
                    existing.masterStudent.current_status = status
                else:
                    batch = db.query(Batch).filter(Batch.year == str(v or "").strip()).first()
                    if batch is None:
                        return JSONResponse(
                            {"ok": False, "error": "Choose an existing batch year"},
                            status_code=400,
                        )
                    existing.masterStudent.currentBatchId = batch.id
            else:
                setattr(existing, body.field, v)
            db.commit()
        except IntegrityError:
            db.rollback()
            return JSONResponse(
                {"ok": False, "error": "That enrollment number already exists"},
                status_code=409,
            )
        student = load_student(db, student_id=existing.id)
        return {"ok": True, "student": student_json(student)}

    # ── edit a result's marks / grade ──────────────────────────────
    if body.op == "result":
        fields = body.fields or {}
        existing = (
            db.query(StudentResult).filter(StudentResult.id == body.resultId).first()
        )
        if existing is None:
            return JSONResponse(
                {"ok": False, "error": "Result not found"}, status_code=404
            )
        result_student = db.query(Student).filter(Student.id == existing.studentId).first()
        if result_student is not None:
            require_college_access(_admin, result_student.collegeId)

        if "internal_marks" in fields:
            existing.internal_marks = to_int_or_none(fields["internal_marks"])
        if "external_marks" in fields:
            existing.external_marks = to_int_or_none(fields["external_marks"])
        if "total_marks" in fields:
            t = to_int_or_none(fields["total_marks"])
            if t is not None:
                existing.total_marks = t
        if "grade" in fields:
            g = fields["grade"]
            g = g.strip().upper() if isinstance(g, str) else g
            if g:
                existing.grade = g
        existing.has_internal = existing.internal_marks is not None

        student_id = existing.studentId
        recompute_for_student(db, student_id)
        db.commit()

        student = load_student(db, student_id=student_id)
        return {"ok": True, "student": student_json(student)}

    return JSONResponse({"ok": False, "error": "Unknown operation"}, status_code=400)
