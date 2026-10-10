"""Create sections, assign students and import section rosters from CSV."""
import csv
import io
import re
from typing import List

from fastapi import APIRouter, Depends, File, UploadFile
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


def _header_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (value or "").strip().lower())


def _branch_key(value: str) -> str:
    return " ".join((value or "").strip().casefold().split())


def _branch_matches(recorded: str, supplied: str) -> bool:
    recorded_key = _branch_key(recorded)
    supplied_key = _branch_key(supplied)
    if recorded_key == supplied_key:
        return True
    # Common branch abbreviations work too (for example, CSE for
    # "Computer Science and Engineering"). The enrollment number still
    # identifies which student's full branch record is being checked.
    words = re.findall(r"[a-z0-9]+", recorded_key.split(" - ", 1)[0])
    acronym = "".join(word[0] for word in words if word not in {"and", "of", "in"})
    return bool(acronym and supplied_key.replace(" ", "") == acronym)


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


@router.post("/sections/import-csv")
def import_sections_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin: AdminPrincipal = Depends(require_admin),
):
    """Create/reuse sections from CSV rows and map known enrollment numbers."""
    if not file.filename or not file.filename.lower().endswith(".csv"):
        return JSONResponse({"ok": False, "error": "Choose a .csv file"}, status_code=400)
    raw = file.file.read(10 * 1024 * 1024 + 1)
    if len(raw) > 10 * 1024 * 1024:
        return JSONResponse({"ok": False, "error": "CSV must be 10 MB or smaller"}, status_code=413)
    try:
        text_data = raw.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text_data))
        headers = {_header_key(h): h for h in (reader.fieldnames or [])}
        aliases = {
            "name": ("name", "studentname"),
            "roll": ("enrollmentnumber", "enrollmentno", "rollnumber", "enrollment"),
            "branch": ("branch", "branchname"),
            "section": ("section", "sectionname"),
        }
        columns = {key: next((headers[a] for a in choices if a in headers), None)
                   for key, choices in aliases.items()}
        missing = [key for key, value in columns.items() if value is None]
        if missing:
            return JSONResponse({
                "ok": False,
                "error": "CSV must have name, enrollment number, branch and section columns.",
                "missing_columns": missing,
            }, status_code=400)
        rows = list(reader)
    except (UnicodeDecodeError, csv.Error):
        return JSONResponse({"ok": False, "error": "Could not read CSV. Save it as UTF-8 CSV."}, status_code=400)
    if not rows:
        return JSONResponse({"ok": False, "error": "CSV has no student rows"}, status_code=400)

    rolls = list(dict.fromkeys((row.get(columns["roll"]) or "").strip() for row in rows))
    rolls = [roll for roll in rolls if roll]
    students = db.query(Student).filter(Student.roll_number.in_(rolls)).all() if rolls else []
    by_roll = {student.roll_number: student for student in students}
    branches = {b.id: b for b in db.query(Branch).all()}
    colleges = {c.id: c for c in db.query(College).all()}
    batches = {b.id: b for b in db.query(Batch).all()}
    section_cache = {}
    errors = []
    assigned = 0
    created = 0
    seen = set()

    for line, row in enumerate(rows, start=2):
        roll = (row.get(columns["roll"]) or "").strip()
        name = (row.get(columns["name"]) or "").strip()
        branch_name = (row.get(columns["branch"]) or "").strip()
        section_name = (row.get(columns["section"]) or "").strip()
        if not all((roll, name, branch_name, section_name)):
            errors.append({"row": line, "enrollment_number": roll, "error": "Name, enrollment number, branch and section are required"})
            continue
        if roll in seen:
            errors.append({"row": line, "enrollment_number": roll, "error": "Enrollment number appears more than once in the CSV"})
            continue
        seen.add(roll)
        student = by_roll.get(roll)
        if student is None:
            errors.append({"row": line, "enrollment_number": roll, "error": "Student not found; import result records first"})
            continue
        if admin.role == COLLEGE_ADMIN and student.collegeId != admin.college_id:
            errors.append({"row": line, "enrollment_number": roll, "error": "Student is outside your college"})
            continue
        branch = branches.get(student.branchId)
        if branch is None or not _branch_matches(branch.name, branch_name):
            errors.append({"row": line, "enrollment_number": roll, "error": "CSV branch does not match the student's existing branch"})
            continue
        if student.batchId not in batches or student.collegeId not in colleges:
            errors.append({"row": line, "enrollment_number": roll, "error": "Student is missing college or batch data"})
            continue
        key = (student.collegeId, student.branchId, student.batchId, section_name.casefold())
        section = section_cache.get(key)
        if section is None:
            section = db.query(Section).filter(
                Section.collegeId == student.collegeId,
                Section.branchId == student.branchId,
                Section.batchId == student.batchId,
                func.lower(Section.name) == section_name.casefold(),
            ).first()
            if section is None:
                section = Section(name=section_name, collegeId=student.collegeId,
                                  branchId=student.branchId, batchId=student.batchId)
                db.add(section)
                db.flush()
                created += 1
            section_cache[key] = section
        student.sectionId = section.id
        assigned += 1

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return JSONResponse({"ok": False, "error": "A section was created concurrently. Please retry the CSV import."}, status_code=409)
    return {"ok": True, "assigned": assigned, "sections_created": created,
            "errors": errors, "rows_read": len(rows)}


@router.get("/sections/{section_id}/students")
def section_students(
    section_id: int,
    db: Session = Depends(get_db),
    admin: AdminPrincipal = Depends(require_admin),
):
    section = db.query(Section).filter(Section.id == section_id).first()
    if section is None:
        return JSONResponse({"ok": False, "error": "Section not found"}, status_code=404)
    require_college_access(admin, section.collegeId)
    students = db.query(Student).filter(Student.sectionId == section.id).order_by(Student.name, Student.roll_number).all()
    return {"ok": True, "section_id": section.id, "students": [
        {"name": s.name, "enrollment_number": s.roll_number,
         "branch": s.branch.name if s.branch else None,
         "batch": s.batch.year if s.batch else None}
        for s in students
    ]}
