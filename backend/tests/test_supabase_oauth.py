import asyncio
import unittest
from unittest.mock import AsyncMock, patch
import httpx
from fastapi import HTTPException
from app.api.supabase_oauth import OAuthExchange, projects, _pooler_host_from_entry

class SupabaseOAuthTests(unittest.TestCase):
    def test_exchange_returns_project_metadata_without_tokens(self):
        client = AsyncMock()
        client.post.return_value = httpx.Response(200, json={"access_token": "private-token", "refresh_token": "private-refresh"})
        client.get.side_effect = [httpx.Response(200, json=[{"ref": "example", "name": "Test", "region": "us", "database": {"host": "db.example.supabase.co"}}]), httpx.Response(200, json=[{"connection_string": "postgresql://postgres.example:[YOUR-PASSWORD]@aws-0-test.pooler.supabase.com:6543/postgres"}])]
        manager = AsyncMock(); manager.__aenter__.return_value = client
        with patch("app.api.supabase_oauth.settings.supabase_oauth_client_id", "client"), patch("app.api.supabase_oauth.settings.supabase_oauth_client_secret", "secret"), patch("app.api.supabase_oauth.httpx.AsyncClient", return_value=manager):
            result = asyncio.run(projects(OAuthExchange(code="code", code_verifier="a" * 64), _user=object()))
        self.assertEqual(result[0]["ref"], "example")
        self.assertEqual(result[0]["pooler_host"], "aws-0-test.pooler.supabase.com")
        self.assertNotIn("private-token", str(result))
        self.assertEqual(client.post.await_args.kwargs["data"]["code_verifier"], "a" * 64)

    def test_missing_pooler_permission_returns_safe_fallback(self):
        client = AsyncMock()
        client.post.return_value = httpx.Response(200, json={"access_token": "private-token"})
        client.get.side_effect = [httpx.Response(200, json=[{"ref": "example", "name": "Test", "region": "us"}]), httpx.Response(403)]
        manager = AsyncMock(); manager.__aenter__.return_value = client
        with patch("app.api.supabase_oauth.settings.supabase_oauth_client_id", "client"), patch("app.api.supabase_oauth.settings.supabase_oauth_client_secret", "secret"), patch("app.api.supabase_oauth.httpx.AsyncClient", return_value=manager):
            result = asyncio.run(projects(OAuthExchange(code="code", code_verifier="a" * 64), _user=object()))
        self.assertIsNone(result[0]["pooler_host"])

    def test_pooler_host_validation_rejects_untrusted_host(self):
        self.assertIsNone(_pooler_host_from_entry({"connection_string": "postgresql://u:p@pooler.supabase.com.evil.example:5432/postgres"}))
        self.assertEqual(_pooler_host_from_entry({"db_host": "aws-0-test.pooler.supabase.com"}), "aws-0-test.pooler.supabase.com")

    def test_invalid_code_does_not_list_projects(self):
        client = AsyncMock(); client.post.return_value = httpx.Response(400)
        manager = AsyncMock(); manager.__aenter__.return_value = client
        with patch("app.api.supabase_oauth.settings.supabase_oauth_client_id", "client"), patch("app.api.supabase_oauth.settings.supabase_oauth_client_secret", "secret"), patch("app.api.supabase_oauth.httpx.AsyncClient", return_value=manager):
            with self.assertRaises(HTTPException):
                asyncio.run(projects(OAuthExchange(code="code", code_verifier="a" * 64), _user=object()))
        client.get.assert_not_awaited()
