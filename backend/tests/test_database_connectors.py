import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from fastapi import HTTPException

from app.api import database_providers, databases
from app.core import agent_loop
from app.core.database_connections import normalize_url
from app.core.sandbox import SandboxResult
from app.core.sql_runtime import database_statements, execute_statements, worker_code
from app.schemas.database import ConnectionRequest


@pytest.mark.parametrize(("kind", "source", "driver"), [
    ("postgres", "postgresql+asyncpg://user:p%40ss@db.example/app?sslmode=require", "postgresql+psycopg2"),
    ("mysql", "mysql://user:p%40ss@db.example/app?ssl_check_hostname=true", "mysql+pymysql"),
    ("oracle", "oracle://user:p%40ss@db.example:1521/?service_name=FREEPDB1&protocol=tcps", "oracle+oracledb"),
])
def test_engine_url_preserves_password_and_connection_parameters(kind, source, driver):
    value = normalize_url(source, kind, validate=True)
    assert value.password == "p@ss"
    assert value.drivername == driver
    assert value.host == "db.example"
    assert value.query


@pytest.mark.parametrize(("kind", "url"), [
    ("mysql", "postgresql://u:p@db.example/app"),
    ("postgres", "https://db.example/app"),
    ("postgres", "postgresql://u:p@db.example/app?host=/var/run/postgresql"),
    ("mysql", "mysql://u:p@db.example/app?local_infile=true"),
    ("oracle", "oracle://u:p@db.example:1521"),
])
def test_url_rejects_engine_mismatch_or_unsupported_options(kind, url):
    with pytest.raises(ValueError):
        normalize_url(url, kind, validate=True)


def test_worker_preserves_raw_sql_and_normalizes_oracle_client_delimiters():
    inputs = ["SELECT 1;", "BEGIN\n NULL;\nEND;\n/", "-- note\nDECLARE v NUMBER; BEGIN v := 1; END;"]
    normalized = database_statements(inputs, "oracle")
    assert normalized == ["SELECT 1", "BEGIN\n NULL;\nEND;", inputs[2]]
    assert database_statements(["select ':literal%', 1::text"], "postgresql") == ["select ':literal%', 1::text"]
    compile(worker_code(normalized, False, 100), "<test-worker>", "exec")


def test_postgres_constraint_failure_does_not_expose_failing_row(monkeypatch):
    import sqlalchemy

    engine = MagicMock()
    con = engine.connect.return_value.__enter__.return_value
    error = RuntimeError('null value in column "email"\nDETAIL: Failing row contains private@email.test')
    error.pgcode = "23502"
    error.diag = SimpleNamespace(column_name="email")
    con.exec_driver_sql.side_effect = error
    monkeypatch.setattr(sqlalchemy, "create_engine", lambda *args, **kwargs: engine)

    output = execute_statements("postgresql+psycopg2://u:p@host/db", ["INSERT INTO users DEFAULT VALUES"], False, 100)
    assert output["error"] == 'A value is required for column "email".'
    assert output["rows"] == []
    con.rollback.assert_called_once()
    con.commit.assert_not_called()


@pytest.mark.asyncio
async def test_connection_probe_uses_oracle_sql_and_both_network_paths(monkeypatch):
    metadata = {"dialect": "oracle", "tables": []}
    monkeypatch.setattr(databases, "extract_schema", lambda url: metadata)
    calls = []

    def run(code, url):
        calls.append((code, url))
        return SandboxResult('{"row_count":1}', "", None, [], 1, "test", True)

    monkeypatch.setattr(databases.settings, "linked_database_sql_runtime", "sandbox")
    monkeypatch.setattr(databases, "run_in_sandbox", run)
    _, schema = await databases.verify_connection(ConnectionRequest(
        db_type="oracle", connection_url="oracle://user:pass@db.example/?service_name=FREEPDB1",
    ))
    assert schema == metadata
    assert "SELECT 1 FROM DUAL" in calls[0][0]
    assert calls[0][1].startswith("oracle+oracledb://")


@pytest.mark.asyncio
async def test_private_network_metadata_errors_are_actionable_and_sanitized(monkeypatch):
    def scan(url):
        raise RuntimeError(f"password authentication failed for {url}")

    monkeypatch.setattr(databases.settings, "linked_database_sql_runtime", "backend")
    monkeypatch.setattr(databases, "extract_schema", scan)
    with pytest.raises(HTTPException) as error:
        await databases.verify_connection(ConnectionRequest(connection_url="postgresql://user:secret@db.example/app"))
    assert error.value.status_code == 400
    assert "Authentication failed" in error.value.detail
    assert "secret" not in error.value.detail


@pytest.mark.asyncio
async def test_sandbox_failure_cannot_be_saved_as_a_verified_connection(monkeypatch):
    monkeypatch.setattr(databases.settings, "linked_database_sql_runtime", "sandbox")
    monkeypatch.setattr(databases, "extract_schema", lambda url: {"tables": []})
    monkeypatch.setattr(databases, "run_in_sandbox", lambda *args: SandboxResult("", "", "failed", [], 1, "", False))
    with pytest.raises(HTTPException, match="query sandbox"):
        await databases.verify_connection(ConnectionRequest(connection_url="postgresql://user:pass@db.example/app"))


@pytest.mark.asyncio
async def test_raw_batch_retains_partial_execution_and_bypasses_model(monkeypatch):
    reports = [{"statement": 1, "rows": 0, "affected": 0}]
    monkeypatch.setattr(agent_loop.settings, "linked_database_sql_runtime", "sandbox")
    monkeypatch.setattr(agent_loop.llm_client, "complete", AsyncMock(side_effect=AssertionError("No model needed")))
    monkeypatch.setattr(agent_loop, "run_in_sandbox", lambda **kwargs: SandboxResult(
        json.dumps({"error": "invalid object", "statements": reports}), "", None, [], 5, "test", True,
    ))
    result = await agent_loop.execute_raw_sql(["CREATE TABLE demo (n INTEGER)", "ALTER TABLE absent ADD n INTEGER"],
                                              "postgresql://u:p@db.example/app", True)
    assert result["status"] == "error"
    assert result["operation_type"] == "ddl"
    assert result["statement_results"] == reports
    assert "committed" in result["explanation"]


@pytest.mark.asyncio
async def test_neon_discovery_uses_fixed_api_and_returns_only_neon_endpoints(monkeypatch):
    responses = [
        {"projects": [{"id": "project-1", "name": "Project One", "secret": "hidden"}]},
        {"endpoints": [{"id": "e1", "branch_id": "br-main", "host": "ep-example.neon.tech"},
                       {"id": "e2", "host": "other.example"}]},
    ]
    client = httpx.AsyncClient
    seen = []

    def transport(request):
        seen.append(request.url)
        assert request.headers["Authorization"] == "Bearer mocked-key"
        return httpx.Response(200, json=responses.pop(0))

    monkeypatch.setattr(database_providers.httpx, "AsyncClient",
                        lambda **kwargs: client(transport=httpx.MockTransport(transport), **kwargs))
    projects = await database_providers.discover_neon(database_providers.NeonDiscovery(api_key="mocked-key"), object())
    endpoints = await database_providers.discover_neon(database_providers.NeonDiscovery(api_key="mocked-key", project="project-1"), object())
    assert projects == {"projects": [{"id": "project-1", "name": "Project One"}]}
    assert [endpoint["id"] for endpoint in endpoints["endpoints"]] == ["e1"]
    assert all(url.host == "console.neon.tech" for url in seen)


@pytest.mark.asyncio
async def test_aws_discovery_uses_user_specific_external_id(monkeypatch):
    from types import SimpleNamespace
    monkeypatch.setattr(database_providers.settings, "aws_discovery_enabled", True)
    called = []

    def discover(body, external_id):
        called.append((body.region, external_id))
        return [{"name": "Example instance"}]

    monkeypatch.setattr(database_providers, "rds_endpoints", discover)
    user = SimpleNamespace(id="user-1")
    setup = await database_providers.aws_setup(user)
    data = await database_providers.discover_aws(database_providers.RdsDiscovery(
        region="us-east-1", role_arn="arn:aws:iam::123456789012:role/BaseWise",
    ), user)
    assert data["endpoints"] == [{"name": "Example instance"}]
    assert called == [("us-east-1", setup["external_id"])]
    assert setup["external_id"] != database_providers.external_id(SimpleNamespace(id="user-2"))
