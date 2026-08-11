"""Public marksheet lookup — port of client/app/api/result/[rollno]."""
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.serializers import load_student, student_json

router = APIRouter(prefix="/api", tags=["results"])


@router.get("/result/{rollno}")
def get_result(rollno: str, db: Session = Depends(get_db)):
    student = load_student(db, roll_number=rollno)
    if student is None:
        return JSONResponse({"error": "Student not found"}, status_code=404)
    return {"student": student_json(student)}
