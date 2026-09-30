"""Create sections and assign students. Admin-only, with college scoping."""
from typing import List

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import AdminPrincipal, COLLEGE_ADMIN, require_admin, require_college_access
from app.db import get_db
from app.models import Batch, Branch, College, Section, Student

router = APIRouter(prefix="/api/admin", tags=["admin-sections"])


class AddSectionBody(BaseModel):
    name: str
    college_id: int
    branch_id: int
    batch_id: int


class AssignSectionBody(BaseModel):
    section_id: int
    roll_numbers: List[str]


@router.get("/section-options")
def section_options(
    db: Session = Depends(get_db),
    admin: AdminPrincipal = Depends(require_admin),
):
    colleges_q = db.query(College)
    branches_q = db.query(Branch)
    batches_q = db.query(Batch)
    sections_q = db.query(Section, func.count(Student.id)).outerjoin(
        Student, Student.sectionId == Section.id
    )
    if admin.role == COLLEGE_ADMIN:
        colleges_q = colleges_q.filter(College.id == admin.college_id)
        branches_q = branches_q.join(Student, Student.branchId == Branch.id).filter(
            Student.collegeId == admin.college_id
        )
        batches_q = batches_q.join(Student, Student.batchId == Batch.id).filter(
            Student.collegeId == admin.college_id
        )
        sections_q = sections_q.filter(Section.collegeId == admin.college_id)
    colleges = colleges_q.order_by(College.name).all()
    branches = branches_q.distinct().order_by(Branch.name).all()
    batches = batches_q.distinct().order_by(Batch.year.desc()).all()
    sections = sections_q.group_by(Section.id).order_by(Section.name).all()
    return {
        "colleges": [{"id": c.id, "name": c.name, "code": c.code} for c in colleges],
        "branches": [{"id": b.id, "name": b.name, "programme_id": b.programmeId} for b in branches],
        "batches": [{"id": b.id, "year": b.year} for b in batches],
        "sections": [{
            "id": s.id, "name": s.name, "college_id": s.collegeId,
            "branch_id": s.branchId, "batch_id": s.batchId,
            "students": count,
        } for s, count in sections],
    }


@router.post("/sections")
def add_section(
    body: AddSectionBody,
    db: Session = Depends(get_db),
    admin: AdminPrincipal = Depends(require_admin),
):
    college = db.query(College).filter(College.id == body.college_id).first()
    branch = db.query(Branch).filter(Branch.id == body.branch_id).first()
    batch = db.query(Batch).filter(Batch.id == body.batch_id).first()
    if college is None or branch is None or batch is None:
        return JSONResponse({"ok": False, "error": "Choose an existing college, branch and batch"}, status_code=404)
    require_college_access(admin, college.id)
    name = body.name.strip()
    if not name:
        return JSONResponse({"ok": False, "error": "Section name is required"}, status_code=400)
    section = Section(
        name=name, collegeId=college.id, branchId=branch.id, batchId=batch.id
    )
    db.add(section)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return JSONResponse({"ok": False, "error": "That section already exists for this college, branch and batch"}, status_code=409)
    return {"ok": True, "section": {
        "id": section.id, "name": section.name, "college_id": college.id,
        "branch_id": branch.id, "batch_id": batch.id, "students": 0,
    }}


@router.post("/sections/assign")
def assign_section(
    body: AssignSectionBody,
    db: Session = Depends(get_db),
    admin: AdminPrincipal = Depends(require_admin),
):
    section = db.query(Section).filter(Section.id == body.section_id).first()
    if section is None:
        return JSONResponse({"ok": False, "error": "Section not found"}, status_code=404)
    require_college_access(admin, section.collegeId)

    rolls = list(dict.fromkeys(r.strip() for r in body.roll_numbers if r.strip()))
    if not rolls:
        return JSONResponse({"ok": False, "error": "Enter at least one enrollment number"}, status_code=400)
    students = db.query(Student).filter(Student.roll_number.in_(rolls)).all()
    by_roll = {s.roll_number: s for s in students}
    errors = []
    assigned = 0
    for roll in rolls:
        student = by_roll.get(roll)
        if student is None:
            errors.append({"roll_number": roll, "error": "Student not found"})
            continue
        if (student.collegeId != section.collegeId or student.branchId != section.branchId
                or student.batchId != section.batchId):
            errors.append({"roll_number": roll, "error": "Student college, branch or batch does not match this section"})
            continue
        student.sectionId = section.id
        assigned += 1
    db.commit()
    return {"ok": True, "assigned": assigned, "errors": errors}
