from unittest.mock import AsyncMock, MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app import database, main


@pytest.mark.asyncio
async def test_readiness_distinguishes_listening_server_from_unreachable_database(monkeypatch):
    connection = MagicMock()
    connection.__aenter__.side_effect = OSError("private connection details")
    monkeypatch.setattr(main, "engine", MagicMock(connect=MagicMock(return_value=connection)))
    async with AsyncClient(transport=ASGITransport(app=main.app), base_url="http://test") as client:
        assert (await client.get("/health")).status_code == 200
        unavailable = await client.get("/health/ready")
        assert unavailable.status_code == 503
        assert "private connection details" not in unavailable.text
        connection.__aenter__.side_effect = None
        connection.__aenter__.return_value.execute = AsyncMock()
        assert (await client.get("/health/ready")).json() == {"status": "ready"}


@pytest.mark.asyncio
async def test_login_reports_account_database_network_failure(monkeypatch):
    context = MagicMock()
    session = context.__aenter__.return_value
    session.execute = AsyncMock(side_effect=PermissionError("private connection details"))
    session.rollback = AsyncMock()
    session.close = AsyncMock()
    monkeypatch.setattr(database, "AsyncSessionLocal", lambda: context)

    async with AsyncClient(transport=ASGITransport(app=main.app), base_url="http://test") as client:
        response = await client.post("/api/v1/auth/login", json={"email": "test@example.com", "password": "test"})

    assert response.status_code == 503
    assert "account database" in response.json()["detail"]
    assert "private connection details" not in response.text
    session.rollback.assert_awaited_once()
