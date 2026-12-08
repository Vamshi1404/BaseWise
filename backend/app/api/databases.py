from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from starlette.concurrency import run_in_threadpool
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.exc import ArgumentError

from app.database import get_db
from app.config import settings
from app.models.models import User, LinkedDatabase, SchemaCache
from app.api.auth import get_current_user
from app.core.security import encrypt_credentials, decrypt_credentials
from app.core.schema_extractor import SCHEMA_FORMAT_VERSION, extract_schema
from app.core.database_connections import ConnectionInputError, connection_message, normalize_url
from app.core.sandbox import run_in_sandbox
from app.core.sql_runtime import read_result, worker_code
from app.schemas.database import (
    LinkDatabaseRequest, DatabaseResponse, DatabaseDetailResponse,
    SchemaResponse, ConnectionTestResponse, ConnectionRequest
)

router = APIRouter(prefix="/databases", tags=["databases"])

SCHEMA_CACHE_TTL_HOURS = 24


async def verify_connection(body: ConnectionRequest) -> tuple[str, dict]:
    try:
        url = normalize_url(body.connection_url, body.db_type, validate=True)
    except (ArgumentError, ValueError) as exc:
        message = str(exc) if isinstance(exc, ConnectionInputError) else "Enter a valid database connection URL."
        raise HTTPException(status_code=400, detail=message) from None
    connection_url = url.render_as_string(hide_password=False)
    try:
        schema = await run_in_threadpool(extract_schema, connection_url)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=connection_message(exc)) from None

    await _verify_runtime(connection_url, body.db_type)
    return connection_url, schema


async def _verify_runtime(connection_url: str, db_type: str) -> None:
    if settings.linked_database_sql_runtime == "backend":
        return
    probe = "SELECT 1 FROM DUAL" if db_type == "oracle" else "SELECT 1"
    run = await run_in_threadpool(run_in_sandbox, worker_code([probe], False, 1), connection_url)
    output = read_result(run.stdout)
    if not run.success or not output.get("row_count"):
        detail = run.error or output.get("error") or ""
        if any(marker in detail.lower() for marker in ("quota", "rate limit", "unauthorized", "e2b_api_key")):
            raise HTTPException(503, "The database is reachable from BaseWise, but sandbox execution is unavailable. Check the E2B configuration or quota.")
        raise HTTPException(status_code=400, detail=(
            "Schema inspection succeeded, but the query sandbox could not verify the connection. "
            "Check sandbox availability and allow network access from the execution environment."
        ))


@router.post("/check", response_model=ConnectionTestResponse)
async def check_new_connection(body: ConnectionRequest, current_user: User = Depends(get_current_user)):
    await verify_connection(body)
    return ConnectionTestResponse(status="success", message="Schema inspection and SQL connection passed.")


@router.get("", response_model=list[DatabaseResponse])
async def list_databases(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(LinkedDatabase).where(LinkedDatabase.user_id == current_user.id)
    )
    dbs = result.scalars().all()
    return [
        DatabaseResponse(
            id=str(d.id),
            display_name=d.display_name,
            db_type=d.db_type,
            created_at=d.created_at.isoformat(),
            last_schema_scan_at=d.last_schema_scan_at.isoformat() if d.last_schema_scan_at else None,
        )
        for d in dbs
    ]


@router.post("", response_model=DatabaseDetailResponse, status_code=status.HTTP_201_CREATED)
async def link_database(
    body: LinkDatabaseRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    connection_url, schema = await verify_connection(body)
    encrypted = encrypt_credentials(connection_url)

    linked_db = LinkedDatabase(
        user_id=current_user.id,
        db_type=body.db_type,
        display_name=body.display_name,
        encrypted_credentials=encrypted,
        last_schema_scan_at=datetime.now(timezone.utc),
    )
    db.add(linked_db)
    await db.flush()

    # Store initial schema cache
    expires_at = datetime.now(timezone.utc) + timedelta(hours=SCHEMA_CACHE_TTL_HOURS)
    cache = SchemaCache(
        linked_database_id=linked_db.id,
        schema_json=schema,
        expires_at=expires_at,
    )
    db.add(cache)

    return DatabaseDetailResponse(
        id=str(linked_db.id),
        display_name=linked_db.display_name,
        db_type=linked_db.db_type,
        created_at=linked_db.created_at.isoformat(),
        status="connected",
    )


@router.get("/{db_id}", response_model=DatabaseDetailResponse)
async def get_database(
    db_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    linked_db = await _get_linked_db(db_id, current_user, db)
    return DatabaseDetailResponse(
        id=str(linked_db.id),
        display_name=linked_db.display_name,
        db_type=linked_db.db_type,
        created_at=linked_db.created_at.isoformat(),
        last_schema_scan_at=linked_db.last_schema_scan_at.isoformat() if linked_db.last_schema_scan_at else None,
        status="connected",
    )


@router.delete("/{db_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unlink_database(
    db_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Hard-deletes the linked database row and all cascading data.
    Encrypted credentials are permanently destroyed (project.md Section 7).
    """
    linked_db = await _get_linked_db(db_id, current_user, db)
    await db.delete(linked_db)


@router.post("/{db_id}/test", response_model=ConnectionTestResponse)
async def test_connection(
    db_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    linked_db = await _get_linked_db(db_id, current_user, db)
    connection_url = decrypt_credentials(linked_db.encrypted_credentials)

    try:
        await run_in_threadpool(extract_schema, connection_url)
        await _verify_runtime(connection_url, linked_db.db_type)
        return ConnectionTestResponse(status="success", message="Connection successful")
    except HTTPException as exc:
        return ConnectionTestResponse(status="failed", message=exc.detail)
    except Exception as exc:
        return ConnectionTestResponse(status="failed", message=connection_message(exc))


@router.get("/{db_id}/schema", response_model=SchemaResponse)
async def get_schema(
    db_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    linked_db = await _get_linked_db(db_id, current_user, db)

    # Check cache validity
    cache_result = await db.execute(
        select(SchemaCache).where(SchemaCache.linked_database_id == linked_db.id)
    )
    cache = cache_result.scalar_one_or_none()

    now = datetime.now(timezone.utc)
    if cache and cache.expires_at > now and cache.schema_json.get("format_version") == SCHEMA_FORMAT_VERSION:
        return SchemaResponse(
            tables=cache.schema_json.get("tables", []),
            dialect=cache.schema_json.get("dialect", "postgres"),
            scanned_at=cache.scanned_at.isoformat(),
        )

    # Cache expired or missing — re-scan
    return await _refresh_schema(linked_db, db)


@router.post("/{db_id}/schema/refresh", response_model=SchemaResponse)
async def refresh_schema(
    db_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    linked_db = await _get_linked_db(db_id, current_user, db)
    return await _refresh_schema(linked_db, db)


# --- Helpers ---

async def _get_linked_db(db_id: str, current_user: User, db: AsyncSession) -> LinkedDatabase:
    result = await db.execute(
        select(LinkedDatabase).where(
            LinkedDatabase.id == db_id,
            LinkedDatabase.user_id == current_user.id,
        )
    )
    linked_db = result.scalar_one_or_none()
    if not linked_db:
        raise HTTPException(status_code=404, detail="Database not found")
    return linked_db


async def _refresh_schema(linked_db: LinkedDatabase, db: AsyncSession) -> SchemaResponse:
    connection_url = decrypt_credentials(linked_db.encrypted_credentials)
    try:
        schema = await run_in_threadpool(extract_schema, connection_url)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=connection_message(exc)) from None

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=SCHEMA_CACHE_TTL_HOURS)

    cache_result = await db.execute(
        select(SchemaCache).where(SchemaCache.linked_database_id == linked_db.id)
    )
    cache = cache_result.scalar_one_or_none()

    if cache:
        cache.schema_json = schema
        cache.scanned_at = now
        cache.expires_at = expires_at
    else:
        cache = SchemaCache(
            linked_database_id=linked_db.id,
            schema_json=schema,
            scanned_at=now,
            expires_at=expires_at,
        )
        db.add(cache)

    linked_db.last_schema_scan_at = now

    return SchemaResponse(
        tables=schema.get("tables", []),
        dialect=schema.get("dialect", "postgres"),
        scanned_at=now.isoformat(),
    )
