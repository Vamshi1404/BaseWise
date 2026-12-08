import asyncio

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from app.config import settings
from app.database import engine
from app.api import auth, databases, conversations, analysis, supabase_oauth, database_providers

app = FastAPI(
    title="Basewise API",
    description="AI-powered database intelligence platform",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register all routers under /api/v1
app.include_router(auth.router, prefix="/api/v1")
app.include_router(databases.router, prefix="/api/v1")
app.include_router(conversations.router, prefix="/api/v1")
app.include_router(analysis.router, prefix="/api/v1")
app.include_router(supabase_oauth.router, prefix="/api/v1")
app.include_router(database_providers.router, prefix="/api/v1")


@app.get("/health")
async def health():
    return {"status": "ok", "service": "basewise-api"}


@app.get("/health/ready")
async def readiness():
    try:
        async with asyncio.timeout(6):
            async with engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
    except (OSError, SQLAlchemyError):
        raise HTTPException(503, "The account database is unreachable from the backend.") from None
    return {"status": "ready"}
