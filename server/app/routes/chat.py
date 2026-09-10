"""Natural Language SQL Academic Assistant. Admin-only.

Plain-English questions are answered by a Groq-hosted model that can call a
single tool, run_sql, to query the result database. Safety is layered:

  1. the endpoint requires the admin session cookie;
  2. generated SQL must be one SELECT/WITH statement (no semicolons, no
     write keywords);
  3. it executes on a READ ONLY transaction with a statement timeout;
  4. results are capped at MAX_ROWS rows.

The response includes every SQL statement that was executed, for
transparency.
"""
import json
import re
from typing import List, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text

from app.auth import require_admin
from app.config import GROQ_API_KEY, GROQ_MODEL
from app.db import engine

router = APIRouter(prefix="/api/admin", tags=["assistant"])

MAX_ROWS = 50
MAX_TOOL_ROUNDS = 8
STATEMENT_TIMEOUT_MS = 15000

FORBIDDEN = re.compile(
    r"\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|"
    r"vacuum|analyze|comment|do|call|listen|notify|set|reset|refresh)\b", re.I)

SCHEMA_DOC = """
PostgreSQL schema (table and mixed-case column names MUST be double-quoted):

"College"(id, code, name)
"Programme"(id, code, name)
"Batch"(id, year)                      -- year is TEXT like '2022'
"Paper"(id, code, name, credits, semester, "programmeId")
"Student"(id, roll_number, name, sid, scheme_id, "collegeId", "programmeId",
          "batchId", cgpa)             -- cgpa DOUBLE PRECISION, may be NULL
"ExamSession"(id, exam_name, semester, "batchId", examination_type,
              result_date, "programmeId")
"StudentResult"(id, "studentId", "paperId", "examSessionId", internal_marks,
                external_marks, total_marks, grade, has_internal,
                credits_secured, inserted_at)
"StudentSgpa"(id, student_id, semester, sgpa, total_credits, created_at)

Domain rules:
- Grades: O=10, A+=9, A=8, B+=7, B=6, C=5, P=4, F=0 grade points. Passing
  grades are O, A+, A, B+, B, C, P. When grade is not one of these known
  letters, a paper counts as passed if total_marks >= 40.
- The SAME semester may be stored as '1' and '01' (different PDFs). A
  result's semester comes from its ExamSession: join
  "StudentResult"."examSessionId" = "ExamSession".id and normalize with
  CAST(regexp_replace("ExamSession".semester, '\\D', '', 'g') AS INT).
- A student can have MULTIPLE results for the same paper (regular + reappear
  exam sessions). For pass/fail questions use the best attempt per
  (studentId, paperId). Pattern for "failed papers" per student:
    SELECT "studentId", COUNT(*) AS failed FROM (
      SELECT sr."studentId", sr."paperId",
             MAX(CASE WHEN sr.grade IN ('O','A+','A','B+','B','C','P')
                       OR (sr.grade NOT IN ('O','A+','A','B+','B','C','P','F')
                           AND sr.total_marks >= 40)
                  THEN 1 ELSE 0 END) AS passed
      FROM "StudentResult" sr GROUP BY sr."studentId", sr."paperId") q
    WHERE passed = 0 GROUP BY "studentId"
- Batch year lives in "Batch".year; join "Student"."batchId" = "Batch".id.
- Searching people/colleges/programmes/papers by name: use ILIKE '%text%'
  (names are stored in UPPERCASE).
- Percentages: multiply by 100.0 (not 100) so the division stays float, and
  guard denominators with NULLIF(x, 0).
- cgpa can be NULL — filter cgpa IS NOT NULL for averages, toppers, rankings.
- Always end queries with LIMIT (max 50) unless using a single aggregate.
"""

SYSTEM_PROMPT = f"""You are the Natural Language SQL Academic Assistant for the IPU Result Portal, \
used by the university examination office. You answer questions about published GGSIPU results by \
querying PostgreSQL with the run_sql tool.

{SCHEMA_DOC}

Rules:
- Only SELECT (or WITH ... SELECT) statements. One statement per call, no semicolons.
- Use the run_sql tool for anything factual; never invent numbers.
- Prefer computing rounded values in SQL itself, e.g. ROUND(AVG(cgpa)::numeric, 2).
- Copy every number in your answer EXACTLY as it appears in the tool result — digit by
  digit, same order. Before answering, re-read the tool output and verify each figure.
- IMPORTANT: many students in this database failed papers, so averages can look
  unusually low (an average CGPA of 3.7 is normal here). NEVER adjust a number
  because it seems implausible — report exactly what the query returned.
- If a question is ambiguous, choose the most reasonable interpretation and say what you assumed.
- If a query errors or returns something surprising, fix the SQL and retry rather than giving up.

Answer format (GitHub-flavoured Markdown, rendered in the interface):
- Lead with a one-sentence answer; bold the key numbers (e.g. **3.74**).
- For multi-row results (rankings, comparisons, per-semester breakdowns) present a Markdown \
table with clear column headers instead of prose.
- Use a short bullet list when comparing two or three quantities; keep any closing caveat to \
one line.
- Do not show the SQL in your answer text (the interface displays it separately)."""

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
                        "description": "A single PostgreSQL SELECT or WITH...SELECT statement."}
            },
            "required": ["sql"],
        },
    },
}


def _validate_sql(sql: str) -> Optional[str]:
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


def _run_sql(sql: str) -> dict:
    err = _validate_sql(sql)
    if err:
        return {"error": err}
    clean = sql.strip().rstrip(";").strip()
    try:
        with engine.connect().execution_options(postgresql_readonly=True) as conn:
            conn.execute(text(f"SET LOCAL statement_timeout = {STATEMENT_TIMEOUT_MS}"))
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


class ChatMessage(BaseModel):
    role: str      # "user" | "assistant"
    content: str


class ChatBody(BaseModel):
    question: str
    history: List[ChatMessage] = []


@router.post("/chat")
def chat(body: ChatBody, _admin: str = Depends(require_admin)):
    if not GROQ_API_KEY:
        return JSONResponse(
            {"error": "GROQ_API_KEY is not configured on the server."}, status_code=503)

    from groq import Groq  # deferred import so the app runs without the key
    client = Groq(api_key=GROQ_API_KEY)

    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    for m in body.history[-10:]:
        if m.role in ("user", "assistant") and m.content:
            messages.append({"role": m.role, "content": m.content[:4000]})
    messages.append({"role": "user", "content": body.question[:2000]})

    executed = []
    answer = None
    try:
        for _ in range(MAX_TOOL_ROUNDS):
            resp = client.chat.completions.create(
                model=GROQ_MODEL,
                messages=messages,
                tools=[RUN_SQL_TOOL],
                tool_choice="auto",
                temperature=0,
                max_tokens=2048,
            )
            msg = resp.choices[0].message
            if not msg.tool_calls:
                answer = msg.content or ""
                break

            messages.append({
                "role": "assistant",
                "content": msg.content or "",
                "tool_calls": [
                    {"id": tc.id, "type": "function",
                     "function": {"name": tc.function.name,
                                  "arguments": tc.function.arguments}}
                    for tc in msg.tool_calls
                ],
            })
            for tc in msg.tool_calls:
                try:
                    sql = json.loads(tc.function.arguments).get("sql", "")
                except (json.JSONDecodeError, AttributeError):
                    sql = ""
                outcome = _run_sql(sql)
                executed.append({
                    "sql": sql,
                    "row_count": outcome.get("row_count"),
                    "error": outcome.get("error"),
                    "columns": outcome.get("columns"),
                    "rows": (outcome.get("rows") or [])[:10],
                })
                messages.append({
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "content": json.dumps(outcome)[:12000],
                })
        else:
            answer = ("I couldn't finish answering within the query limit — "
                      "try a more specific question.")
    except Exception as e:
        return JSONResponse(
            {"error": f"Assistant request failed: {str(e)[:300]}", "queries": executed},
            status_code=502)

    return {"answer": answer, "queries": executed, "model": GROQ_MODEL}
