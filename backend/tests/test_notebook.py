import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import pytest

from app.api import conversations
from app.schemas.conversation import SendMessageRequest


@pytest.mark.asyncio
@pytest.mark.parametrize(("prompt", "use_analysis"), [
    ("Compare average freight cost by carrier", False),
    ("Plot a scatter plot of freight cost and distance", True),
    ("Create a histogram of delivery times", True),
    ("Show a 100% stacked bar chart by carrier", True),
    ("Draw a heatmap of delays by hour and weekday", True),
    ("Show a range area chart for cost bounds", True),
    ("Create a table for histogram data", False),
    ("Create a radar chart and delete the old data", False),
    ("Same for last month", True),
    ("Give me detailed ideas for business growth", True),
    ("What is lacking in the app and why no users? Include multiple charts.", True),
    ("Delete the old forecast", False),
])
async def test_notebook_routes_turn_and_saves_response(monkeypatch, prompt, use_analysis):
    thread_id, database_id = uuid4(), uuid4()
    schema = {"tables": []}
    previous = SimpleNamespace(role="user", content="Forecast freight costs by carrier")
    db = MagicMock(
        execute=AsyncMock(side_effect=[
            Mock(scalar_one_or_none=Mock(return_value=SimpleNamespace(id=database_id, encrypted_credentials="test"))),
            Mock(scalar_one_or_none=Mock(return_value=SimpleNamespace(schema_json=schema))),
            Mock(scalars=Mock(return_value=Mock(all=Mock(return_value=[previous])))),
        ]),
        add=Mock(),
        commit=AsyncMock(),
    )

    async def flush():
        for (record,), _ in db.add.call_args_list:
            if record.id is None:
                record.id = uuid4()
            if isinstance(record, conversations.Message) and record.created_at is None:
                record.created_at = datetime.now(timezone.utc)

    db.flush = flush
    sql = AsyncMock(return_value={"status": "success", "explanation": "SQL answer", "sql": "SELECT 1"})
    analysis = AsyncMock(return_value={"status": "success", "chart_data": {"type": "scatter", "summary": "Analysis answer"}})
    monkeypatch.setattr(conversations, "_get_conversation", AsyncMock(return_value=SimpleNamespace(id=thread_id, linked_database_id=database_id)))
    monkeypatch.setattr(conversations, "decrypt_credentials", lambda _: "unused")
    monkeypatch.setattr(conversations, "run_nl_to_sql", sql)
    monkeypatch.setattr(conversations, "execute_analysis", analysis)

    response = await conversations.send_message(
        str(thread_id), SendMessageRequest(content=prompt, explanation_style="detailed"), object(), db,
    )
    chunks = [chunk async for chunk in response.body_iterator]
    payload = json.loads(next(chunk.split("data: ", 1)[1] for chunk in chunks if chunk.startswith("event: result")))

    selected, skipped = (analysis, sql) if use_analysis else (sql, analysis)
    selected.assert_awaited_once()
    skipped.assert_not_awaited()
    assert selected.call_args.kwargs["explanation_style"] == "detailed"
    assert selected.call_args.kwargs["conversation_history"] == [{"role": "user", "content": previous.content}]
    assert payload["message"]["conversation_id"] == str(thread_id)
    assert payload["message"]["content"] == ("Analysis answer" if use_analysis else "SQL answer")
    assert db.commit.await_count == 2
    assert payload["user_message"]["content"] == prompt


def test_history_serializes_encrypted_rows_and_preserves_legacy_charts():
    chart = {"type": "bar", "data": [{"region": "East", "count": 2}]}
    rows = [{"region": "East", "internal_id": "must-not-be-plaintext"}]
    snapshot = conversations._stored_output({
        "sql": "SELECT region, internal_id FROM locations", "status": "success",
        "results": rows, "chart_data": chart, "execution_ms": 25, "row_count": 1,
    })
    assert "must-not-be-plaintext" not in json.dumps(snapshot)
    message = conversations.Message(
        id=uuid4(), conversation_id=uuid4(), role="assistant", content="Found one location.",
        created_at=datetime.now(timezone.utc), chart_data=snapshot,
    )
    restored = conversations._to_message_response(message)
    assert restored["chart_data"] == chart
    assert restored["result"]["results"] == rows
    assert restored["result"]["execution_ms"] == 25
    assert "encrypted_rows" not in json.dumps(restored)
    assert conversations._to_message_response(message, include_snapshot=False)["result"] is None
    message.chart_data = chart
    legacy = conversations._to_message_response(message)
    assert legacy["chart_data"] == chart
    assert legacy["result"] is None


@pytest.mark.asyncio
async def test_search_only_matches_owned_database_and_escapes_wildcards(monkeypatch):
    owner = object()
    database_id = uuid4()
    created = datetime(2026, 12, 1, tzinfo=timezone.utc)
    updated = datetime(2026, 12, 4, tzinfo=timezone.utc)
    thread = SimpleNamespace(
        id=uuid4(), linked_database_id=database_id, mode="query", created_at=created,
    )
    check_ownership = AsyncMock(return_value=SimpleNamespace(id=database_id))
    monkeypatch.setattr(conversations, "_get_linked_db", check_ownership)
    db = SimpleNamespace(execute=AsyncMock(return_value=Mock(all=Mock(return_value=[
        (thread, "Compare\n delivery time by carrier", updated),
    ]))))

    results = await conversations.list_conversations(
        str(database_id), "all", owner, db, search="50% freight",
    )

    check_ownership.assert_awaited_once_with(str(database_id), owner, db)
    assert results[0].title == "Compare delivery time by carrier"
    assert results[0].updated_at == updated.isoformat()
    query = db.execute.await_args.args[0].compile()
    assert database_id in query.params.values()
    assert "50/% freight" in query.params.values()
    assert "EXISTS" in str(query)
