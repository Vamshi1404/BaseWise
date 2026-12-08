"""Run against disposable services in compose.databases.yml."""
import os
from uuid import uuid4

import pytest

from app.api.databases import verify_connection
from app.core.agent_loop import execute_raw_sql
from app.core.schema_extractor import extract_schema
from app.schemas.database import ConnectionRequest

pytestmark = pytest.mark.skipif(
    os.environ.get("BASEWISE_RUN_DB_INTEGRATION") != "1", reason="Disposable database integration tests are opt-in",
)

CONNECTIONS = [
    ("postgres", "postgresql://basewise_test:basewise_test_password@127.0.0.1:55432/basewise_test", "postgresql"),
    ("mysql", "mysql://basewise_test:basewise_test_password@127.0.0.1:53306/basewise_test", "mysql"),
    ("oracle", "oracle://basewise_test:BaseWiseTestUser12@127.0.0.1:51521/?service_name=FREEPDB1", "oracle"),
]


@pytest.mark.asyncio
@pytest.mark.parametrize(("kind", "url", "dialect"), CONNECTIONS, ids=["postgres", "mysql", "oracle"])
async def test_connection_schema_queries_writes_and_ddl(monkeypatch, kind, url, dialect):
    from app.config import settings

    monkeypatch.setattr(settings, "linked_database_sql_runtime", "backend")
    normalized, schema = await verify_connection(ConnectionRequest(connection_url=url, db_type=kind))
    assert schema["dialect"] == dialect
    table = f"bw_connector_{uuid4().hex[:8]}"

    async def run(*statements, autocommit=False):
        return await execute_raw_sql(list(statements), normalized, autocommit)

    created = await run(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY, qty INTEGER NOT NULL, ref_code INTEGER UNIQUE)")
    assert created["status"] == "success", created["error"]
    try:
        batch = await run(f"INSERT INTO {table} VALUES (1, 20, 7)",
                          f"UPDATE {table} SET qty = 22 WHERE id = 1",
                          f"SELECT qty FROM {table} WHERE id = 1")
        assert batch["status"] == "success", batch["error"]
        assert [statement["affected"] for statement in batch["statement_results"]] == [1, 1, 0]
        assert int(next(iter(batch["results"][0].values()))) == 22
        reflected = extract_schema(normalized)
        metadata = next(item for item in reflected["tables"] if item["name"] == table)
        assert metadata["row_count"] == 1
        assert metadata["primary_keys"] == ["id"]
        assert any(key["columns"] == ["ref_code"] for key in metadata["unique_keys"])
        assert metadata["column_stats"]["qty"]["max"] == 22

        failed = await run(f"UPDATE {table} SET qty = 99", f"INSERT INTO {table} VALUES (2, 100, 7)")
        assert failed["status"] == "error"
        assert len(failed["statement_results"]) == 1
        if kind == "postgres":
            assert failed["error"] == "A unique key already has this value. Use a new value for the unique key."
        queried = await run(f"SELECT qty FROM {table}")
        assert int(next(iter(queried["results"][0].values()))) == 22

        changed = await run(f"ALTER TABLE {table} ADD note VARCHAR(20)")
        assert changed["status"] == "success", changed["error"]
        removed = await run(f"DELETE FROM {table} WHERE id = 1")
        assert removed["rows_affected"] == 1
        if kind == "postgres":
            exclusive = await run(f"VACUUM {table}", autocommit=True)
            assert exclusive["status"] == "success", exclusive["error"]
        if kind == "oracle":
            native = await run("BEGIN\n NULL;\nEND;\n/")
            assert native["status"] == "success", native["error"]
    finally:
        dropped = await run(f"DROP TABLE {table}")
        assert dropped["status"] == "success", dropped["error"]
    assert all(item["name"] != table for item in extract_schema(normalized)["tables"])


@pytest.mark.asyncio
@pytest.mark.parametrize(("kind", "url", "dialect"), CONNECTIONS, ids=["postgres", "mysql", "oracle"])
async def test_authenticated_notebook_connects_executes_and_restores_history(monkeypatch, kind, url, dialect):
    import json

    from httpx import ASGITransport, AsyncClient
    from sqlalchemy import select
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.schema import CreateSchema, DropSchema

    from app.config import settings
    from app.database import Base, get_db
    from app.main import app
    from app.models.models import LinkedDatabase, QueryRun

    monkeypatch.setattr(settings, "linked_database_sql_runtime", "backend")
    identifier = uuid4().hex[:8]
    system_schema = f"bw_api_{identifier}"
    table_name = f"bw_api_rows_{identifier}"
    system_url = CONNECTIONS[0][1].replace("postgresql://", "postgresql+asyncpg://")
    system = create_async_engine(system_url, connect_args={"server_settings": {"search_path": system_schema}})
    sessions = async_sessionmaker(system, expire_on_commit=False)

    async def isolated_store():
        async with sessions() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    async with system.begin() as connection:
        await connection.execute(CreateSchema(system_schema))
        await connection.run_sync(Base.metadata.create_all)
    monkeypatch.setitem(app.dependency_overrides, get_db, isolated_store)

    created = False
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1/") as client:
            signup = await client.post("auth/signup", json={"email": f"{identifier}@example.com", "password": "test-demo-password"})
            assert signup.status_code == 201
            client.headers["Authorization"] = f"Bearer {signup.json()['access_token']}"
            connection = {"connection_url": url, "db_type": kind, "display_name": f"Test {kind}"}
            check = await client.post("databases/check", json=connection)
            assert check.status_code == 200, check.text
            saved = await client.post("databases", json=connection)
            assert saved.status_code == 201, saved.text
            database_id = saved.json()["id"]
            inspected = await client.get(f"databases/{database_id}/schema")
            assert inspected.json()["dialect"] == dialect
            thread = await client.post(f"databases/{database_id}/conversations", json={"mode": "query"})
            assert thread.is_success, thread.text
            messages = f"conversations/{thread.json()['id']}/messages"
            statements = [f"CREATE TABLE {table_name} (id INTEGER PRIMARY KEY)", f"INSERT INTO {table_name} VALUES (1)"]
            run = await client.post(messages, json={"content": "\n".join(statements), "sql_statements": statements})
            assert run.is_success, run.text
            result = next(json.loads(event.split("data: ", 1)[1])
                          for event in run.text.split("\n\n") if event.startswith("event: result"))
            created = bool(result["statement_results"])
            assert result["status"] == "success", result
            assert len(result["statement_results"]) == 2
            assert result["rows_affected"] == 1
            refreshed = await client.get(f"databases/{database_id}/schema")
            assert table_name in {item["name"] for item in refreshed.json()["tables"]}
            history = await client.get(messages)
            stored = history.json()[-1]
            assert stored["result"]["statement_results"] == result["statement_results"]

        async with sessions() as session:
            linked = (await session.execute(select(LinkedDatabase))).scalar_one()
            audit = (await session.execute(select(QueryRun))).scalar_one()
            assert "basewise_test_password" not in linked.encrypted_credentials
            assert url not in linked.encrypted_credentials
            assert audit.operation_type == "ddl"
            assert audit.status == "success"
    finally:
        if created:
            dropped = await execute_raw_sql([f"DROP TABLE {table_name}"], url, False)
            assert dropped["status"] == "success", dropped
        async with system.begin() as connection:
            await connection.execute(DropSchema(system_schema, cascade=True))
        await system.dispose()
