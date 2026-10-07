"""Natural Language SQL Academic Assistant. Admin-only.

Plain-English questions are answered by a LangGraph agent (app/agent/) that
checks the question for ambiguity, then calls a Groq-hosted model that can
run one tool, run_sql, to query the result database. Safety is layered:

  1. the endpoint requires the super-admin session cookie;
  2. an ambiguity-check node asks the admin for more detail instead of
     guessing when a question is genuinely under-specified;
  3. a validation node rejects any SQL that isn't a single read-only
     SELECT/WITH statement before it ever reaches the database;
  4. execution runs on a best-effort read-only session with a statement
     timeout, capped at MAX_ROWS rows.

The response includes every SQL statement that was executed, for
transparency, plus a status so the frontend can tell an answer apart from a
clarification request.
"""
from typing import List

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.agent.graph import get_compiled_graph
from app.auth import AdminPrincipal, require_super_admin
from app.config import GROQ_API_KEY, GROQ_MODEL

router = APIRouter(prefix="/api/admin", tags=["assistant"])


class ChatMessage(BaseModel):
    role: str      # "user" | "assistant"
    content: str


class ChatBody(BaseModel):
    question: str
    history: List[ChatMessage] = []


@router.post("/chat")
def chat(body: ChatBody, _admin: AdminPrincipal = Depends(require_super_admin)):
    if not GROQ_API_KEY:
        return JSONResponse(
            {"error": "GROQ_API_KEY is not configured on the server."}, status_code=503)

    graph = get_compiled_graph()
    initial_state = {
        "question": body.question[:2000],
        "history": [m.model_dump() for m in body.history[-10:]],
        "messages": [],
        "round": 0,
        "ambiguous": False,
        "clarification": None,
        "tool_error": None,
        "pending": [],
        "executed": [],
        "answer": None,
        "status": "ok",
    }
    try:
        result = graph.invoke(initial_state)
    except Exception as e:
        return JSONResponse(
            {"error": f"Assistant request failed: {str(e)[:300]}", "queries": []},
            status_code=502)

    response = {
        "answer": result.get("answer"),
        "queries": result.get("executed") or [],
        "model": GROQ_MODEL,
        "status": result.get("status", "ok"),
    }
    if response["status"] == "ambiguous":
        response["clarification"] = result.get("clarification")
    return response
