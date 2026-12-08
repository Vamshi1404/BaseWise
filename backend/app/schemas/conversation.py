from pydantic import BaseModel, Field, StringConstraints
from typing import Optional, Any, Literal, Annotated
from app.core.answer_style import ExplanationStyle


class CreateConversationRequest(BaseModel):
    mode: Literal["query", "analysis"] = "query"


class ConversationResponse(BaseModel):
    id: str
    mode: str
    linked_database_id: str
    created_at: str
    title: str = "New conversation"
    updated_at: Optional[str] = None


class SendMessageRequest(BaseModel):
    content: str
    explanation_style: ExplanationStyle = "simple"
    sql_statements: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50_000)]] = Field(default_factory=list, max_length=20)
    autocommit: bool = False


class MessageResponse(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    sql_generated: Optional[str] = None
    confidence_score: Optional[float] = None
    confidence_label: Optional[str] = None
    reasoning: Optional[str] = None
    chart_data: Optional[Any] = None
    confidence_trace: Optional[Any] = None
    result: Optional[dict] = None
    created_at: str


class QueryResultResponse(BaseModel):
    message: MessageResponse
    results: Optional[list[dict]] = None
    row_count: int = 0
    rows_affected: int = 0
    operation_type: str = "read"
    execution_ms: int = 0
    status: str
    error: Optional[str] = None
