"""Correct a record — port of client/app/api/admin/edit. Admin-only."""
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.db import get_db
from app.grading import recompute_for_student
from app.models import Student, StudentResult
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


@router.post("/edit")
def edit(body: EditBody, db: Session = Depends(get_db),
         _admin: str = Depends(require_admin)):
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
        if body.field not in STUDENT_FIELDS | {"current_status"}:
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
        try:
            if body.field == "current_status":
                if existing.masterStudent is None:
                    return JSONResponse(
                        {"ok": False, "error": "Student has no master identity record"},
                        status_code=409,
                    )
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
