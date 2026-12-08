import asyncio
import json
import logging
from datetime import datetime, timezone
from contextlib import aclosing, suppress
from typing import Annotated
from uuid import UUID
from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func, select, tuple_, update

from app.database import get_db
from app.config import settings
from app.models.models import User, LinkedDatabase, Conversation, Message, QueryRun, SchemaCache
from app.api.auth import get_current_user
from app.api.databases import _get_linked_db, _refresh_schema
from app.core.security import decrypt_credentials, encrypt_credentials
from app.core.agent_loop import execute_raw_sql, run_nl_to_sql
from app.core.analysis_engine import execute_analysis
from app.core.query_router import needs_analysis
from app.core.schema_extractor import SCHEMA_FORMAT_VERSION
from app.schemas.conversation import (
    CreateConversationRequest, ConversationResponse,
    SendMessageRequest, MessageResponse
)

router = APIRouter(tags=["conversations"])
logger = logging.getLogger(__name__)
MAX_HISTORY_RESULT_BYTES = 96 * 1024


@router.get("/databases/{db_id}/conversations", response_model=list[ConversationResponse])
async def list_conversations(
    db_id: str,
    mode: str = "query",
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str = "",
):
    linked_db = await _get_linked_db(db_id, current_user, db)
    if mode not in ("all", "query", "analysis"):
        raise HTTPException(status_code=422, detail="Unknown conversation category.")
    first_prompt = (
        select(func.substr(Message.content, 1, 161))
        .where(Message.conversation_id == Conversation.id, Message.role == "user")
        .order_by(Message.created_at, Message.id)
        .limit(1)
        .correlate(Conversation)
        .scalar_subquery()
    )
    last_message = (
        select(func.max(Message.created_at))
        .where(Message.conversation_id == Conversation.id)
        .correlate(Conversation)
        .scalar_subquery()
    )
    last_activity = func.coalesce(last_message, Conversation.created_at)
    query = select(Conversation, first_prompt, last_activity).where(Conversation.linked_database_id == linked_db.id)
    if mode != "all":
        query = query.where(Conversation.mode == mode)
    term = search.strip()[:160]
    if term:
        matching_message = (
            select(Message.id)
            .where(Message.conversation_id == Conversation.id, Message.content.icontains(term, autoescape=True))
            .correlate(Conversation)
            .exists()
        )
        query = query.where(matching_message)
    result = await db.execute(query.order_by(last_activity.desc(), Conversation.id))
    return [
        ConversationResponse(
            id=str(c.id),
            mode=c.mode,
            linked_database_id=str(c.linked_database_id),
            created_at=c.created_at.isoformat(),
            title=_conversation_title(prompt),
            updated_at=updated.isoformat(),
        )
        for c, prompt, updated in result.all()
    ]


@router.post("/databases/{db_id}/conversations", response_model=ConversationResponse, status_code=201)
async def create_conversation(
    db_id: str,
    body: CreateConversationRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    linked_db = await _get_linked_db(db_id, current_user, db)
    conv = Conversation(linked_database_id=linked_db.id, mode=body.mode)
    db.add(conv)
    await db.flush()
    return ConversationResponse(
        id=str(conv.id),
        mode=conv.mode,
        linked_database_id=str(conv.linked_database_id),
        created_at=conv.created_at.isoformat(),
    )


@router.get("/conversations/{conv_id}/messages", response_model=list[MessageResponse])
async def get_messages(
    conv_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: Annotated[int | None, Query(ge=1, le=100)] = None,
    before: UUID | None = None,
):
    conv = await _get_conversation(conv_id, current_user, db)
    query = select(Message).where(Message.conversation_id == conv.id)
    if before:
        cursor = (
            await db.execute(
                select(Message.created_at, Message.id)
                .where(Message.id == before, Message.conversation_id == conv.id)
            )
        ).one_or_none()
        if cursor is None:
            raise HTTPException(status_code=404, detail="Message not found in this conversation.")
        query = query.where(tuple_(Message.created_at, Message.id) < tuple_(cursor.created_at, cursor.id))
    if limit is None and before is None:
        result = await db.execute(query.order_by(Message.created_at, Message.id))
        messages = result.scalars().all()
    else:
        result = await db.execute(query.order_by(Message.created_at.desc(), Message.id.desc()).limit(limit or 40))
        messages = reversed(result.scalars().all())
    return [_to_message_response(m) for m in messages]


@router.post("/conversations/{conv_id}/messages")
async def send_message(
    conv_id: str,
    body: SendMessageRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Route a notebook turn to SQL or computational analysis and stream the result.
    """
    conv = await _get_conversation(conv_id, current_user, db)

    # Load linked DB and schema
    db_result = await db.execute(
        select(LinkedDatabase).where(LinkedDatabase.id == conv.linked_database_id)
    )
    linked_db = db_result.scalar_one_or_none()
    if not linked_db:
        raise HTTPException(status_code=404, detail="Linked database not found")

    schema_result = await db.execute(
        select(SchemaCache).where(SchemaCache.linked_database_id == linked_db.id)
    )
    schema_cache = schema_result.scalar_one_or_none()
    if not schema_cache:
        raise HTTPException(status_code=400, detail="Schema not loaded. Refresh schema first.")

    schema = schema_cache.schema_json
    expires_at = getattr(schema_cache, "expires_at", None)
    if not body.sql_statements and expires_at and (
        expires_at <= datetime.now(timezone.utc) or schema.get("format_version") != SCHEMA_FORMAT_VERSION
    ):
        refreshed = await _refresh_schema(linked_db, db)
        schema = {"dialect": refreshed.dialect, "tables": refreshed.tables}

    # Load bounded conversation history (NL only — no row data per project.md 3.3)
    history_result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conv.id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(20)
    )
    history = []
    for message in reversed(history_result.scalars().all()):
        entry = {"role": message.role, "content": message.content[:1800]}
        if sql := getattr(message, "sql_generated", None):
            entry["sql"] = sql[:800]
        history.append(entry)
    previous_question = next((item["content"] for item in reversed(history) if item["role"] == "user"), "")

    connection_url = decrypt_credentials(linked_db.encrypted_credentials)

    # Preserve the question even when a provider fails or the browser disconnects.
    user_msg = Message(conversation_id=conv.id, role="user", content=body.content)
    db.add(user_msg)
    await db.flush()

    await db.commit()

    async def event_stream():
        queue: "asyncio.Queue[tuple[str, dict]]" = asyncio.Queue()

        async def emit(kind: str, data: dict) -> None:
            await queue.put((kind, data))

        async def run_pipeline():
            try:
                if body.sql_statements:
                    await emit("status", {"message": "Executing SQL..."})
                    result = await execute_raw_sql(body.sql_statements, connection_url, body.autocommit)
                elif settings.linked_database_sql_runtime == "sandbox" and needs_analysis(body.content, previous_question):
                    result = await execute_analysis(
                        prompt=body.content,
                        schema=schema,
                        db_connection_url=connection_url,
                        conversation_history=history,
                        explanation_style=body.explanation_style,
                        on_status=lambda msg: emit("status", {"message": msg}),
                    )
                    result["route"] = "analysis"
                    result["explanation"] = (result.get("chart_data") or {}).get("summary") or (
                        "Analysis complete." if result["status"] == "success" else "The analysis could not be completed."
                    )
                else:
                    result = await run_nl_to_sql(
                        question=body.content,
                        schema=schema,
                        db_connection_url=connection_url,
                        conversation_history=history,
                        explanation_style=body.explanation_style,
                        on_status=lambda msg: emit("status", {"message": msg}),
                        on_token=lambda tok: emit("token", {"delta": tok}),
                    )
                await emit("pipeline_result", result)
            except Exception as exc:
                logger.warning("Notebook pipeline failed for conversation %s (%s)", conv_id, type(exc).__name__)
                await emit("error", {"message": "Could not complete the request. Try again."})

        task = asyncio.create_task(run_pipeline())

        try:
            while True:
                kind, data = await queue.get()
                if kind == "error":
                    yield _sse("error", data)
                    return
                if kind == "pipeline_result":
                    result = data
                    break
                if kind in {"status", "token"}:
                    yield _sse(kind, data)
        finally:
            if not task.done():
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task

        yield _sse("status", {"message": "Saving results..."})

        # Save assistant message (content = what the query found, in plain English)
        assistant_msg = Message(
            conversation_id=conv.id,
            role="assistant",
            content=result.get("summary") or result["explanation"],
            sql_generated=result.get("sql"),
            confidence_score=result.get("confidence_score"),
            reasoning=result.get("reasoning"),
            chart_data=_stored_output(result),
            confidence_trace=result.get("confidence_trace"),
        )
        db.add(assistant_msg)
        await db.flush()

        # Save query run audit log (always, including writes/DDL — project.md 3.2)
        if result.get("sql"):
            if result.get("operation_type") == "ddl":
                await db.execute(
                    update(SchemaCache)
                    .where(SchemaCache.linked_database_id == conv.linked_database_id)
                    .values(expires_at=datetime.now(timezone.utc))
                )
            run = QueryRun(
                message_id=assistant_msg.id,
                sql_text=result["sql"],
                operation_type=result.get("operation_type", "read"),
                row_count=result.get("row_count", 0),
                rows_affected=result.get("rows_affected", 0),
                execution_ms=result.get("execution_ms", 0),
                sandbox_session_id=result.get("sandbox_session_id"),
                status=result.get("status", "error"),
            )
            db.add(run)
            await db.flush()

        await db.commit()

        yield _sse("result", {
            "message": _to_message_response(assistant_msg, include_snapshot=False),
            "user_message": _to_message_response(user_msg),
            "results": result.get("results"),
            "chart_data": result.get("chart_data"),
            "row_count": result.get("row_count", 0),
            "rows_affected": result.get("rows_affected", 0),
            "operation_type": result.get("operation_type", "read"),
            "execution_ms": result.get("execution_ms", 0),
            "confidence_label": result.get("confidence_label", "low"),
            "reasoning": result.get("reasoning"),
            "summary": result.get("summary"),
            "status": result.get("status"),
            "error": result.get("error"),
            "route": result.get("route"),
            "route_reason": result.get("route_reason"),
            "pass2_skipped": result.get("pass2_skipped"),
            "confidence_trace": result.get("confidence_trace"),
            "statement_results": result.get("statement_results"),
        })

        yield "event: done\ndata: [DONE]\n\n"

    async def stream_with_session():
        # FastAPI can release yielded dependencies before streaming the body.
        # Enter the session context during iteration so its connections close
        # even after a provider or client disconnects.
        async with db:
            async with aclosing(event_stream()) as events:
                async for event in events:
                    yield event

    return StreamingResponse(stream_with_session(), media_type="text/event-stream")


# --- Helpers ---

def _conversation_title(prompt: str | None) -> str:
    clean = " ".join((prompt or "").split())
    return (clean[:79].rstrip() + "…") if len(clean) > 80 else clean or "New conversation"


def _stored_output(result: dict) -> dict | None:
    """Store bounded rows encrypted in the existing output JSON. Legacy charts remain readable."""
    chart = result.get("chart_data")
    if not result.get("sql") and not chart:
        return None
    snapshot = {key: result[key] for key in (
        "row_count", "rows_affected", "operation_type", "execution_ms", "status", "statement_results", "error"
    ) if result.get(key) is not None}
    rows = result.get("results")
    if result.get("status") == "success" and isinstance(rows, list):
        encoded_rows = []
        size = 2
        for row in rows[:100]:
            encoded = json.dumps(row, ensure_ascii=False, default=str)
            size += len(encoded.encode("utf-8")) + 1
            if size > MAX_HISTORY_RESULT_BYTES:
                break
            encoded_rows.append(encoded)
        if encoded_rows or not rows:
            snapshot["encrypted_rows"] = encrypt_credentials("[" + ",".join(encoded_rows) + "]")
        if len(encoded_rows) < len(rows):
            snapshot["rows_truncated"] = True
    return {"_notebook_output": snapshot, "chart": chart}


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _confidence_label(score) -> str:
    if score is None:
        return "low"
    if score >= 0.75:
        return "high"
    if score >= 0.5:
        return "medium"
    return "low"


def _to_message_response(m: Message, include_snapshot: bool = True) -> dict:
    chart = m.chart_data
    saved_result = None
    if isinstance(chart, dict) and "_notebook_output" in chart:
        if include_snapshot:
            saved_result = dict(chart["_notebook_output"])
            encrypted = saved_result.pop("encrypted_rows", None)
            if encrypted:
                try:
                    saved_result["results"] = json.loads(decrypt_credentials(encrypted))
                except (InvalidToken, ValueError, TypeError):
                    saved_result["rows_unavailable"] = True
        chart = chart.get("chart")
    return {
        "id": str(m.id),
        "conversation_id": str(m.conversation_id),
        "role": m.role,
        "content": m.content,
        "sql_generated": m.sql_generated,
        "confidence_score": m.confidence_score,
        "confidence_label": _confidence_label(m.confidence_score),
        "reasoning": m.reasoning,
        "chart_data": chart,
        "result": saved_result,
        "confidence_trace": m.confidence_trace,
        "created_at": m.created_at.isoformat(),
    }


async def _get_conversation(conv_id: str, current_user: User, db: AsyncSession) -> Conversation:
    """Verify the conversation belongs to the current user via the linked DB."""
    result = await db.execute(
        select(Conversation)
        .join(LinkedDatabase, Conversation.linked_database_id == LinkedDatabase.id)
        .where(
            Conversation.id == conv_id,
            LinkedDatabase.user_id == current_user.id,
        )
    )
    conv = result.scalar_one_or_none()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv
