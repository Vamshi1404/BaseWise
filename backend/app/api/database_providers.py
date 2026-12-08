"""Authenticated discovery. Provider credentials are used for this request only."""
import hashlib
import hmac
import re
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, SecretStr, StringConstraints
from starlette.concurrency import run_in_threadpool

from app.api.auth import get_current_user
from app.config import settings
from app.models.models import User

router = APIRouter(prefix="/database-providers", tags=["database providers"])
ResourceId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,100}$")]


class NeonDiscovery(BaseModel):
    api_key: SecretStr
    organization: ResourceId | None = None
    project: ResourceId | None = None


class RdsDiscovery(BaseModel):
    role_arn: Annotated[str, StringConstraints(pattern=r"^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9_/+=,.@-]{1,200}$")]
    region: Annotated[str, StringConstraints(pattern=r"^[a-z]{2}-[a-z]+-[0-9]{1,2}$")]


async def neon_metadata(body: NeonDiscovery) -> dict:
    headers = {"Authorization": f"Bearer {body.api_key.get_secret_value()}"}
    async with httpx.AsyncClient(base_url="https://console.neon.tech/api/v2/", headers=headers, timeout=12) as client:
        path = f"projects/{body.project}/endpoints" if body.project else "projects"
        params = {"org_id": body.organization} if body.organization and not body.project else {}
        try:
            response = await client.get(path, params=params)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError):
            raise HTTPException(400, "Neon discovery failed. Check your API key, organization and project access.") from None


@router.post("/neon")
async def discover_neon(body: NeonDiscovery, user: User = Depends(get_current_user)):
    data = await neon_metadata(body)
    if not body.project:
        return {"projects": [{"id": item["id"], "name": item["name"]} for item in data.get("projects", [])]}
    return {"endpoints": [
        {"id": item["id"], "name": item.get("branch_id", item["id"]), "host": item["host"], "port": 5432,
         "db_type": "postgres", "database": ""}
        for item in data.get("endpoints", []) if item.get("host") and item["host"].endswith(".neon.tech")
    ]}


def external_id(user: User) -> str:
    return hmac.new(settings.jwt_secret.encode(), f"rds:{user.id}".encode(), hashlib.sha256).hexdigest()


@router.get("/aws")
async def aws_setup(user: User = Depends(get_current_user)):
    return {"configured": settings.aws_discovery_enabled, "external_id": external_id(user)}


def rds_endpoints(body: RdsDiscovery, trust_id: str) -> list[dict]:
    import boto3
    from botocore.config import Config

    config = Config(connect_timeout=5, read_timeout=8, retries={"total_max_attempts": 2})
    region = body.region
    sts = boto3.client("sts", region_name=region, config=config)
    credentials = sts.assume_role(RoleArn=body.role_arn, RoleSessionName="BaseWiseDiscovery", ExternalId=trust_id)["Credentials"]
    rds = boto3.client("rds", region_name=region, config=config,
                       aws_access_key_id=credentials["AccessKeyId"], aws_secret_access_key=credentials["SecretAccessKey"],
                       aws_session_token=credentials["SessionToken"])
    entries = []
    for page in rds.get_paginator("describe_db_instances").paginate(PaginationConfig={"MaxItems": 200}):
        for item in page["DBInstances"]:
            engine = item["Engine"]
            if engine in {"postgres", "aurora-postgresql"}:
                db_type = "postgres"
            elif engine in {"mysql", "aurora-mysql"}:
                db_type = "mysql"
            elif engine.startswith("oracle-"):
                db_type = "oracle"
            else:
                continue
            if endpoint := item.get("Endpoint"):
                entries.append({"id": item["DBInstanceIdentifier"], "name": item["DBInstanceIdentifier"],
                                "host": endpoint["Address"], "port": endpoint["Port"],
                                "db_type": db_type, "database": item.get("DBName") or ""})
    return entries


@router.post("/aws")
async def discover_aws(body: RdsDiscovery, user: User = Depends(get_current_user)):
    if not settings.aws_discovery_enabled:
        raise HTTPException(503, "AWS discovery is disabled on this BaseWise installation.")
    try:
        return {"endpoints": await run_in_threadpool(rds_endpoints, body, external_id(user))}
    except Exception:
        raise HTTPException(400, "AWS discovery failed. Check the region, trusted role, external ID and RDS permissions.") from None
