"""Read-only SQL execution for the SQL Academic Assistant's `run_sql` tool.

Moved out of the old routes/chat.py loop, unchanged in substance, plus one
safety improvement: execute_sql now issues ``SET SESSION TRANSACTION READ
ONLY`` (best-effort — some managed TiDB tiers restrict session variables, so
this mirrors the existing best-effort statement-timeout setting) before
running the model's SQL. The keyword blocklist in validate_sql remains the
first line of defense; this is a second, DB-enforced one.
"""
import re
from typing import Optional

from sqlalchemy import text

from app.db import engine

MAX_ROWS = 50
STATEMENT_TIMEOUT_MS = 15000

FORBIDDEN = re.compile(
    r"\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|"
    r"vacuum|analyze|comment|do|call|listen|notify|set|reset|refresh)\b", re.I)

SCHEMA_DOC = """
TiDB/MySQL schema (table and mixed-case column names MUST be backtick-quoted):

`College`(id, code, name)
`Programme`(id, code, name)              -- name is ALWAYS 'BACHELOR OF TECHNOLOGY' for every row;
                                          -- it never distinguishes a discipline — use `Branch` for that
`Branch`(id, name, `programmeId`)        -- the actual discipline, e.g. 'INFORMATION TECHNOLOGY',
                                          -- 'COMPUTER SCIENCE AND ENGINEERING'
`Section`(id, name, `collegeId`, `branchId`, `batchId`)  -- sparse: most students have no section yet
`Batch`(id, year)                      -- year is TEXT like '2022'
`Paper`(id, code, name, credits, semester, `programmeId`)
`Student`(id, roll_number, name, sid, scheme_id, `collegeId`, `programmeId`,
          `batchId`, `branchId`, `sectionId`, cgpa)  -- cgpa DOUBLE PRECISION, may be NULL;
                                          -- branchId/sectionId are nullable FKs to Branch/Section
`ExamSession`(id, exam_name, semester, `batchId`, examination_type,
              result_date, `programmeId`)
`StudentResult`(id, `studentId`, `paperId`, `examSessionId`, internal_marks,
                external_marks, total_marks, grade, has_internal,
                credits_secured, inserted_at)
`StudentSgpa`(id, student_id, semester, sgpa, total_credits, created_at)

Domain rules:
- A branch/discipline name (e.g. "IT", "CSE", "ECE") is ALWAYS in `Branch`.name,
  joined via `Student`.branchId = `Branch`.id — never search `Programme` or
  `Paper` for it. Common abbreviations: IT = 'INFORMATION TECHNOLOGY',
  CSE = 'COMPUTER SCIENCE AND ENGINEERING' (several CSE specializations also
  exist, e.g. '... - DATA SCIENCE'), ECE = 'ELECTRONICS AND COMMUNICATIONS
  ENGINEERING'. Match with `Branch`.name LIKE '%...%' since exact names vary.
  If unsure which Branch row(s) match, query `Branch` directly first
  (SELECT id, name FROM Branch WHERE name LIKE '%...%') rather than guessing
  across other tables.
- Grades: O=10, A+=9, A=8, B+=7, B=6, C=5, P=4, F=0 grade points. Passing
  grades are O, A+, A, B+, B, C, P. When grade is not one of these known
  letters, a paper counts as passed if total_marks >= 40.
- The SAME semester may be stored as '1' and '01' (different PDFs). When
  grouping or filtering by semester, normalize: use
  ltrim(semester, '0') or CAST(regexp_replace(semester, '\\D', '', 'g') AS INT).
- A student can have MULTIPLE results for the same paper (regular + reappear
  exam sessions). For pass/fail questions use the best attempt per
  (studentId, paperId), e.g. GROUP BY with MAX(...).
- Batch year lives in `Batch`.year; join `Student`.`batchId` = `Batch`.id.
- Always end queries with LIMIT (max 50) unless using a single aggregate.
"""

RUN_SQL_TOOL = {
    "type": "function",
    "function": {
        "name": "run_sql",
        "description": "Run one read-only SQL SELECT statement against the results "
                       "database and get the rows back as JSON. Max 50 rows.",
        "parameters": {
            "type": "object",
            "properties": {
                "sql": {"type": "string",
                        "description": "A single TiDB/MySQL SELECT or WITH...SELECT statement."}
            },
            "required": ["sql"],
        },
    },
}


def validate_sql(sql: str) -> Optional[str]:
    """Return an error message, or None if the statement is acceptable."""
    s = sql.strip().rstrip(";").strip()
    if ";" in s:
        return "Only a single statement is allowed."
    if not re.match(r"^(select|with)\b", s, re.I):
        return "Only SELECT / WITH queries are allowed."
    if FORBIDDEN.search(s):
        return "Query contains a forbidden keyword; only read-only SELECTs are allowed."
    if len(s) > 4000:
        return "Query is too long."
    return None


def _jsonable(v):
    if v is None or isinstance(v, (int, str, bool)):
        return v
    if isinstance(v, float):
        return round(v, 4)
    try:  # Decimal → rounded float, so the model sees clean numbers
        from decimal import Decimal
        if isinstance(v, Decimal):
            return round(float(v), 4)
    except Exception:
        pass
    return str(v)  # date, datetime, UUID, ...


def execute_sql(sql: str) -> dict:
    """Run an already-validated SELECT/WITH statement read-only and return rows.

    Callers must run validate_sql() first — this function only re-trims the
    statement and executes it; it does not re-check the blocklist.
    """
    clean = sql.strip().rstrip(";").strip()
    try:
        with engine.connect() as conn:
            # Best-effort — managed TiDB/MySQL tiers may restrict session
            # variables, so SQL validation remains the primary write-safety
            # boundary and these are defense in depth, not the only guard.
            try:
                conn.execute(text("SET SESSION max_execution_time = :timeout"),
                             {"timeout": STATEMENT_TIMEOUT_MS})
            except Exception:
                pass
            try:
                conn.execute(text("SET SESSION TRANSACTION READ ONLY"))
            except Exception:
                pass
            result = conn.execute(text(clean))
            cols = list(result.keys())
            fetched = result.mappings().fetchmany(MAX_ROWS + 1)
            conn.rollback()
        truncated = len(fetched) > MAX_ROWS
        rows = [{k: _jsonable(v) for k, v in r.items()} for r in fetched[:MAX_ROWS]]
        return {"columns": cols, "rows": rows,
                "row_count": len(rows), "truncated": truncated}
    except Exception as e:  # surfaced to the model so it can correct itself
        return {"error": str(e).split("\n")[0][:500]}
