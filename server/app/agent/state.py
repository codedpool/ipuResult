"""Graph state for the Natural Language SQL Academic Assistant.

Kept as a plain TypedDict (LangGraph's native state shape) rather than a
Pydantic model so every node can partially update it with a plain dict
return value, which is how LangGraph merges node outputs into the running
state.
"""
from typing import List, Literal, Optional, TypedDict

from langchain_core.messages import BaseMessage
from pydantic import BaseModel, Field

Status = Literal["ok", "ambiguous", "limit_reached", "error"]


class ChatState(TypedDict):
    question: str
    history: List[dict]
    messages: List[BaseMessage]
    round: int
    ambiguous: bool
    clarification: Optional[str]
    tool_error: Optional[str]  # set when the model's generation itself was rejected by Groq
    pending: List[dict]  # tool calls that passed validation, awaiting execution
    executed: List[dict]
    answer: Optional[str]
    status: Status


class AmbiguityCheck(BaseModel):
    """Structured output for the ambiguity-check node."""

    is_ambiguous: bool = Field(
        description="True only if the question is genuinely under-specified — "
        "a reasonable SQL author could pick materially different, equally "
        "plausible interpretations (missing batch/semester/programme/metric "
        "that changes the answer). False if there's a sensible default scope "
        "(e.g. 'lowest pass rate paper' with no batch given is fine — answer "
        "globally)."
    )
    clarifying_question: Optional[str] = Field(
        default=None,
        description="A short, specific question to ask the admin, naming the "
        "missing detail(s). Only set when is_ambiguous is true.",
    )
