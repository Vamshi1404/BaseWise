from pydantic import BaseModel, Field, StringConstraints
from typing import Annotated, Literal, Optional


class ConnectionRequest(BaseModel):
    db_type: Literal["postgres", "mysql", "oracle"] = "postgres"
    connection_url: str = Field(min_length=1, max_length=4096)


class LinkDatabaseRequest(ConnectionRequest):
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class DatabaseResponse(BaseModel):
    id: str
    display_name: str
    db_type: str
    created_at: str
    last_schema_scan_at: Optional[str] = None


class DatabaseDetailResponse(DatabaseResponse):
    status: str = "connected"


class SchemaResponse(BaseModel):
    tables: list
    dialect: str
    scanned_at: str


class ConnectionTestResponse(BaseModel):
    status: str         # "success" | "failed"
    message: str
