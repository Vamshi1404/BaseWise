"""Exchange a one-time Supabase OAuth grant for project metadata."""
import httpx
import re
import logging
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from app.api.auth import get_current_user
from app.config import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/integrations/supabase", tags=["integrations"])


def _pooler_host_from_entry(entry: dict) -> str | None:
    """Read only a trusted shared-pooler hostname from Supabase metadata.

    Connection templates may contain bracketed password placeholders, which
    urlsplit can mistake for an IPv6 literal before it reaches the host.
    """
    for key in ("connection_string", "connectionString", "db_host"):
        candidate = entry.get(key)
        if not isinstance(candidate, str):
            continue
        host_part = candidate.rsplit("@", 1)[-1] if "@" in candidate else candidate
        if "://" in host_part:
            host_part = host_part.split("://", 1)[1]
        host = re.split(r"[:/?#]", host_part, maxsplit=1)[0].lower()
        if re.fullmatch(r"[a-z0-9-]+\.pooler\.supabase\.com", host):
            return host
    return None

class OAuthExchange(BaseModel):
    code: str = Field(min_length=1, max_length=4096)
    code_verifier: str = Field(min_length=43, max_length=128, pattern=r"^[A-Za-z0-9._~-]+$")

@router.get("/config")
async def config(_user=Depends(get_current_user)):
    return {"configured": bool(settings.supabase_oauth_client_id and settings.supabase_oauth_client_secret), "client_id": settings.supabase_oauth_client_id, "redirect_uri": settings.supabase_oauth_redirect_uri}

@router.post("/projects")
async def projects(body: OAuthExchange, _user=Depends(get_current_user)):
    if not settings.supabase_oauth_client_id or not settings.supabase_oauth_client_secret:
        raise HTTPException(status_code=503, detail="Supabase OAuth is not configured.")
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post("https://api.supabase.com/v1/oauth/token", auth=(settings.supabase_oauth_client_id, settings.supabase_oauth_client_secret), data={"grant_type": "authorization_code", "code": body.code, "redirect_uri": settings.supabase_oauth_redirect_uri, "code_verifier": body.code_verifier})
            if response.status_code != 200:
                raise HTTPException(status_code=400, detail="Supabase authorization failed or expired. Please connect again.")
            token = response.json().get("access_token")
            if not token:
                raise HTTPException(status_code=502, detail="Supabase did not return an access token.")
            response = await client.get("https://api.supabase.com/v1/projects", headers={"Authorization": f"Bearer {token}"})
            if response.status_code != 200:
                raise HTTPException(status_code=502, detail="Could not list Supabase projects. Check the OAuth app's project access.")
            data = response.json()
            if not isinstance(data, list):
                raise HTTPException(status_code=502, detail="Supabase returned an unexpected project list.")
            result = []
            for project in data:
                if not isinstance(project, dict):
                    continue
                ref = project.get("ref") or project.get("id")
                if not isinstance(ref, str) or not re.fullmatch(r"[a-z0-9-]+", ref):
                    continue
                pooler_host = None
                pooler_status = "unavailable"
                try:
                    pooler = await client.get(f"https://api.supabase.com/v1/projects/{ref}/config/database/pooler", headers={"Authorization": f"Bearer {token}"})
                    logger.warning("Supabase pooler lookup HTTP status: %s", pooler.status_code)
                    if pooler.status_code == 200:
                        payload = pooler.json()
                        shape = type(payload).__name__
                        allowed_keys = {"connection_string", "connectionString", "db_host", "db_port", "db_user", "pool_mode", "database_type"}
                        entries = payload if isinstance(payload, list) else [payload]
                        fields = sorted({key for item in entries if isinstance(item, dict) for key in item if key in allowed_keys})
                        logger.warning("Supabase pooler response shape=%s count=%s known_fields=%s", shape, len(entries), fields)
                    if pooler.status_code in (401, 403):
                        pooler_status = "permission_denied"
                    elif pooler.status_code != 200:
                        pooler_status = "service_error"
                    elif isinstance(pooler.json(), list):
                        for entry in pooler.json():
                            if not isinstance(entry, dict):
                                continue
                            host = _pooler_host_from_entry(entry)
                            if host:
                                pooler_host = host
                                pooler_status = "available"
                                break
                except (httpx.HTTPError, ValueError) as exc:
                    logger.warning("Supabase pooler lookup failed: %s", type(exc).__name__)
                    pooler_status = "service_error"
                logger.info("Supabase pooler lookup status: %s", pooler_status)
                result.append({"ref": ref, "name": project.get("name") or ref, "region": project.get("region") or "", "pooler_host": pooler_host, "pooler_status": pooler_status})
            return result
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Could not reach Supabase. Please try again.")
