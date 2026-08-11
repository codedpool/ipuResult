"""Batch years and per-batch semesters — port of client/app/api/batch-info."""
import re
from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Batch, ExamSession

router = APIRouter(prefix="/api", tags=["batch-info"])


def norm_sem(value) -> str:
    """Canonical semester number — bare digits, no leading zero ("01" -> "1").

    The same semester can be stored as "01" or "1" depending on the source PDF.
    """
    m = re.search(r"\d+", str(value if value is not None else ""))
    return str(int(m.group(0))) if m else str(value if value is not None else "")


@router.get("/batch-info")
def batch_info(batch: Optional[str] = None, db: Session = Depends(get_db)):
    if not batch:
        batches = db.query(Batch).order_by(Batch.year.desc()).all()
        return {"batches": [b.year for b in batches]}

    batch_record = db.query(Batch).filter(Batch.year == batch).first()
    if batch_record is None:
        return JSONResponse({"error": "Batch not found"}, status_code=404)

    rows = (
        db.query(ExamSession.semester)
        .filter(ExamSession.batchId == batch_record.id)
        .distinct()
        .order_by(ExamSession.semester.asc())
        .all()
    )

    # Coalesce inconsistent spellings of the same semester ("01" and "1").
    seen = set()
    semesters = []
    for (semester,) in rows:
        norm = norm_sem(semester)
        if norm in seen:
            continue
        seen.add(norm)
        semesters.append(norm)
    semesters.sort(key=lambda s: int(s) if s.isdigit() else 0)

    return {"semesters": semesters}
