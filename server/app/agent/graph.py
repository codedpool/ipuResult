"""LangGraph workflow for the Natural Language SQL Academic Assistant.

    START -> build_messages -> check_ambiguity -+-[ambiguous]-> clarify -> END
                                                 +-[clear]----> agent
    agent -+-[no tool_calls]--------------------------------------------> END
           +-[tool_calls, round < MAX_ROUNDS]--> validate
           +-[tool_calls, round >= MAX_ROUNDS]-> limit_reached -> END
    validate -+-[all invalid]-> agent      (self-correction: error fed back, no DB hit)
              +-[any valid]---> execute
    execute -> agent

check_ambiguity and agent are the only two nodes that call the model; both
are built once (closing over bound ChatGroq clients) when the graph is first
compiled, not per request.
"""
import json
from typing import Literal

from groq import BadRequestError
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_groq import ChatGroq
from langgraph.graph import END, START, StateGraph

from app.agent.prompts import AMBIGUITY_PROMPT, SYSTEM_PROMPT
from app.agent.sql_tool import RUN_SQL_TOOL, execute_sql, validate_sql
from app.agent.state import AmbiguityCheck, ChatState
from app.config import GROQ_API_KEY, GROQ_MODEL

MAX_ROUNDS = 6


def _history_messages(history):
    msgs = []
    for m in (history or [])[-10:]:
        content = (m.get("content") or "")[:4000]
        if not content:
            continue
        role = m.get("role")
        if role == "user":
            msgs.append(HumanMessage(content=content))
        elif role == "assistant":
            msgs.append(AIMessage(content=content))
    return msgs


def build_messages(state: ChatState) -> dict:
    messages = [SystemMessage(content=SYSTEM_PROMPT)]
    messages += _history_messages(state["history"])
    messages.append(HumanMessage(content=state["question"][:2000]))
    return {"messages": messages}


def route_after_ambiguity(state: ChatState) -> Literal["clarify", "agent"]:
    return "clarify" if state.get("ambiguous") else "agent"


def clarify(state: ChatState) -> dict:
    text = state.get("clarification") or (
        "Could you share more detail — which batch, semester, programme, "
        "or metric did you mean?"
    )
    return {"answer": text, "status": "ambiguous", "executed": []}


def route_after_agent(state: ChatState) -> Literal["agent", "end", "validate", "limit_reached"]:
    if state.get("tool_error"):
        # Groq rejected the generation outright (malformed tool-call JSON, or the
        # model answering in plain text when a tool call was expected) — a nudge
        # was already appended, so retry rather than failing the whole request.
        return "limit_reached" if state["round"] >= MAX_ROUNDS else "agent"
    last = state["messages"][-1]
    if not getattr(last, "tool_calls", None):
        return "end"
    if state["round"] >= MAX_ROUNDS:
        return "limit_reached"
    return "validate"


def limit_reached(state: ChatState) -> dict:
    return {
        "answer": "I couldn't finish answering within the query limit — "
                  "try a more specific question.",
        "status": "limit_reached",
    }


def validate(state: ChatState) -> dict:
    """Deterministic SQL safety check — no LLM call, no DB access."""
    last = state["messages"][-1]
    tool_calls = getattr(last, "tool_calls", None) or []
    new_messages = []
    pending = []
    for tc in tool_calls:
        sql = (tc.get("args") or {}).get("sql", "")
        err = validate_sql(sql)
        if err:
            new_messages.append(ToolMessage(content=json.dumps({"error": err}),
                                             tool_call_id=tc["id"]))
        else:
            pending.append({"id": tc["id"], "sql": sql})
    return {"messages": state["messages"] + new_messages, "pending": pending}


def route_after_validate(state: ChatState) -> Literal["execute", "agent"]:
    return "execute" if state.get("pending") else "agent"


def execute(state: ChatState) -> dict:
    """DB-touching node — only reached for SQL that already passed validate()."""
    new_messages = []
    executed = list(state.get("executed") or [])
    for item in state.get("pending") or []:
        outcome = execute_sql(item["sql"])
        new_messages.append(ToolMessage(content=json.dumps(outcome)[:12000],
                                         tool_call_id=item["id"]))
        executed.append({
            "sql": item["sql"],
            "row_count": outcome.get("row_count"),
            "error": outcome.get("error"),
            "columns": outcome.get("columns"),
            "rows": (outcome.get("rows") or [])[:10],
        })
    return {"messages": state["messages"] + new_messages, "executed": executed, "pending": []}


_COMPILED = None


def get_compiled_graph():
    """Lazily build the graph on first use, so the API server can still start
    without GROQ_API_KEY configured (the route checks for the key before ever
    calling this)."""
    global _COMPILED
    if _COMPILED is None:
        _COMPILED = _build_graph()
    return _COMPILED


def _build_graph():
    base_llm = ChatGroq(model=GROQ_MODEL, api_key=GROQ_API_KEY, temperature=0, max_tokens=4096)
    agent_llm = base_llm.bind_tools([RUN_SQL_TOOL])
    ambiguity_llm = base_llm.with_structured_output(AmbiguityCheck)

    def check_ambiguity(state: ChatState) -> dict:
        msgs = ([SystemMessage(content=AMBIGUITY_PROMPT)]
                + _history_messages(state["history"])
                + [HumanMessage(content=state["question"][:2000])])
        try:
            result: AmbiguityCheck = ambiguity_llm.invoke(msgs)
        except BadRequestError:
            # Fail open: if the classifier call itself gets rejected, don't block
            # the whole feature on it — let the main agent attempt an answer.
            return {"ambiguous": False, "clarification": None}
        return {
            "ambiguous": bool(result.is_ambiguous),
            "clarification": result.clarifying_question if result.is_ambiguous else None,
        }

    def agent(state: ChatState) -> dict:
        try:
            response = agent_llm.invoke(state["messages"])
        except BadRequestError as e:
            # Groq occasionally rejects a generation outright (malformed tool-call
            # JSON, or the model answering in plain text instead of calling
            # run_sql) with a 400. Treat it like any other self-correctable
            # mistake: feed the error back and retry, rather than failing the
            # whole request — same philosophy as the validate -> agent loop.
            reason = str(e).split("\n")[0][:300]
            nudge = HumanMessage(content=(
                f"Your previous attempt failed ({reason}). Call the run_sql tool "
                "directly with a single valid SQL string in its `sql` argument — "
                "don't write the query as plain text or markdown."
            ))
            return {
                "messages": state["messages"] + [nudge],
                "round": state["round"] + 1,
                "tool_error": reason,
            }

        updates = {"messages": state["messages"] + [response], "round": state["round"] + 1,
                   "tool_error": None}
        if not getattr(response, "tool_calls", None):
            content = (response.content or "").strip()
            updates["answer"] = content or (
                "I wasn't able to generate an answer for that — could you "
                "rephrase or simplify the question?"
            )
            updates["status"] = "ok"
        return updates

    workflow = StateGraph(ChatState)
    workflow.add_node("build_messages", build_messages)
    workflow.add_node("check_ambiguity", check_ambiguity)
    workflow.add_node("clarify", clarify)
    workflow.add_node("agent", agent)
    workflow.add_node("validate", validate)
    workflow.add_node("execute", execute)
    workflow.add_node("limit_reached", limit_reached)

    workflow.add_edge(START, "build_messages")
    workflow.add_edge("build_messages", "check_ambiguity")
    workflow.add_conditional_edges("check_ambiguity", route_after_ambiguity,
                                    {"clarify": "clarify", "agent": "agent"})
    workflow.add_edge("clarify", END)
    workflow.add_conditional_edges("agent", route_after_agent,
                                    {"end": END, "validate": "validate",
                                     "limit_reached": "limit_reached", "agent": "agent"})
    workflow.add_conditional_edges("validate", route_after_validate,
                                    {"execute": "execute", "agent": "agent"})
    workflow.add_edge("execute", "agent")
    workflow.add_edge("limit_reached", END)

    return workflow.compile()
