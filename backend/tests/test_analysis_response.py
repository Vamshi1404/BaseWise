import json
from unittest.mock import AsyncMock, Mock

import pytest

from app.core import agent_loop, analysis_engine
from app.core.sandbox import SandboxResult
from app.schemas.conversation import SendMessageRequest


def sandbox_output(stdout):
    return SandboxResult(
        stdout=stdout, stderr="", error=None, results=[], execution_ms=42,
        sandbox_session_id="test-sandbox", success=True,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(("style", "instruction"), [
    ("simple", "one or two short paragraphs"),
    ("detailed", "comparisons, filters, and limits"),
])
async def test_analysis_explanation_uses_actual_results_and_requested_detail(monkeypatch, style, instruction):
    complete = AsyncMock(side_effect=["print('result')", "Lake Freight averaged 25 minutes."])
    monkeypatch.setattr(analysis_engine.llm_client, "complete", complete)
    chart = {"type": "table", "data": [{"carrier": "Lake Freight", "minutes": 25}]}
    run = Mock(return_value=sandbox_output(json.dumps(chart)))
    monkeypatch.setattr(analysis_engine, "run_in_sandbox", run)

    result = await analysis_engine.execute_analysis(
        "Same for last month", {"tables": []}, "test-database-url",
        conversation_history=[{"role": "user", "content": "Compare average delivery time by carrier"}],
        explanation_style=style,
    )

    assert result["status"] == "success"
    assert result["chart_data"]["data"] == chart["data"]
    assert result["chart_data"]["summary"] == "Lake Freight averaged 25 minutes."
    generation_messages, summary_messages = (call.args[0] for call in complete.await_args_list)
    assert "Compare average delivery time by carrier" in generation_messages[1]["content"]
    assert "Lake Freight" in summary_messages[1]["content"]
    assert "25" in summary_messages[1]["content"]
    assert instruction in summary_messages[0]["content"]
    assert "business" in summary_messages[0]["content"]
    assert "test-database-url" not in json.dumps([generation_messages, summary_messages])
    run.assert_called_once_with(code="print('result')", db_connection_url="test-database-url")


@pytest.mark.asyncio
@pytest.mark.parametrize("stdout", ["unexpected output", '{"type": "table", "data": []}'])
async def test_analysis_does_not_summarize_invalid_or_empty_results(monkeypatch, stdout):
    complete = AsyncMock(return_value="print('result')")
    monkeypatch.setattr(analysis_engine.llm_client, "complete", complete)
    monkeypatch.setattr(analysis_engine, "run_in_sandbox", Mock(return_value=sandbox_output(stdout)))

    result = await analysis_engine.execute_analysis("Analyze shipping times", {"tables": []}, "unused")

    if stdout.startswith("{"):
        complete.assert_awaited_once()
        assert result["status"] == "success"
        assert result["chart_data"]["summary"] == "No data matched the analysis request."
    else:
        assert complete.await_count == 2
        assert result["status"] == "error"
        assert "invalid result" in result["error"]


@pytest.mark.asyncio
async def test_analysis_recovers_after_invalid_chart_output(monkeypatch):
    complete = AsyncMock(side_effect=["print('invalid')", "print('corrected')", "The result was 25 minutes."])
    chart = {"type": "table", "data": [{"minutes": 25}]}
    run = Mock(side_effect=[sandbox_output("invalid"), sandbox_output(json.dumps(chart))])
    monkeypatch.setattr(analysis_engine.llm_client, "complete", complete)
    monkeypatch.setattr(analysis_engine, "run_in_sandbox", run)

    result = await analysis_engine.execute_analysis("Analyze shipping times", {"tables": []}, "unused")

    retry_context = json.loads(complete.await_args_list[1].args[0][1]["content"])
    assert "invalid result" in retry_context["execution_error"]
    assert result["status"] == "success"
    assert result["chart_data"]["data"] == chart["data"]
    assert run.call_count == 2


def test_older_message_clients_default_to_simple_explanations():
    assert SendMessageRequest(content="How many shipments?").explanation_style == "simple"


@pytest.mark.asyncio
async def test_analysis_keeps_multiple_charts_and_explains_all_of_them(monkeypatch):
    complete = AsyncMock(side_effect=["print('report')", "Completions trail requests."])
    charts = [
        {"type": "bar", "title": "Weekly activity", "data": [{"week": 1, "rides": 20}]},
        {"type": "funnel", "title": "Ride conversion", "data": [{"stage": "Completed", "count": 5}]},
    ]
    monkeypatch.setattr(analysis_engine.llm_client, "complete", complete)
    monkeypatch.setattr(analysis_engine, "run_in_sandbox", Mock(return_value=sandbox_output(json.dumps({"charts": charts}))))

    result = await analysis_engine.execute_analysis("Review growth with multiple charts", {"tables": []}, "unused")

    chart = result["chart_data"]
    assert chart["title"] == "Weekly activity"
    assert chart["additional_charts"] == [charts[1]]
    assert chart["summary"] == "Completions trail requests."
    summary_prompt = complete.await_args.args[0][1]["content"]
    assert all(item["title"] in summary_prompt for item in charts)


@pytest.mark.asyncio
async def test_sql_summary_receives_chart_groups_and_requests_business_interpretation(monkeypatch):
    async def stream(messages, **kwargs):
        instructions = messages[0]["content"]
        assert "business" in instructions
        assert "causation" in instructions
        evidence = json.loads(messages[1]["content"])["chart"]
        assert evidence["records"] == [{"state": "Requested", "count": 20}, {"state": "Completed", "count": 5}]
        assert evidence["omitted"] == 0
        yield "Five of the 20 requests were completed."

    monkeypatch.setattr(agent_loop.llm_client, "complete_stream", stream)
    chart = {"type": "funnel", "x_key": "state", "y_keys": ["count"], "data": [
        {"state": "Requested", "count": 20}, {"state": "Completed", "count": 5},
    ]}
    reply = await agent_loop._summarize_results("Show conversion", [{"total": 20}], 1, chart_data=chart)
    assert reply == "Five of the 20 requests were completed."
