"""Normalize credentials for the linked database, independently of BaseWise storage."""
from sqlalchemy.engine import URL, make_url

DRIVERS = {
    "postgres": ("postgresql+psycopg2", {"postgres", "postgresql", "postgresql+psycopg2", "postgresql+psycopg", "postgresql+asyncpg"}),
    "mysql": ("mysql+pymysql", {"mysql", "mysql+pymysql", "mysql+mysqldb", "mysql+aiomysql"}),
    "oracle": ("oracle+oracledb", {"oracle", "oracle+oracledb"}),
}

QUERY_OPTIONS = {
    "postgres": {"sslmode", "sslrootcert", "channel_binding", "application_name"},
    "mysql": {"charset", "ssl_check_hostname"},
    "oracle": {"service_name", "protocol", "ssl_server_dn_match"},
}

class ConnectionInputError(ValueError):
    """A validation error whose message can be sent to the client."""


def normalize_url(value: str, db_type: str | None = None, *, validate: bool = False) -> URL:
    url = make_url(value.strip())
    for engine, (driver, aliases) in DRIVERS.items():
        if url.drivername in aliases and (db_type is None or db_type == engine):
            if not url.host:
                break
            if validate:
                if not url.username:
                    raise ConnectionInputError("Enter a database username.")
                if set(url.query) - QUERY_OPTIONS[engine]:
                    raise ConnectionInputError("The connection URL includes unsupported connection options.")
                if "sslrootcert" in url.query and url.query["sslrootcert"] != "system":
                    raise ConnectionInputError("Use the system trust store for PostgreSQL certificate verification.")
                if engine == "oracle" and not (url.database or url.query.get("service_name")):
                    raise ConnectionInputError("Enter an Oracle service name or SID.")
            return url.set(drivername=driver)
    raise ConnectionInputError("The connection URL must match the selected database engine and include a host.")


def connection_message(exc: Exception) -> str:
    """Return actionable diagnostics without interpolating credentials or driver output."""
    value = str(getattr(exc, "orig", exc)).lower()
    if any(term in value for term in ("authentication failed", "access denied", "invalid username", "ora-01017")):
        return "Authentication failed. Check the database username and password."
    if any(term in value for term in ("certificate", "ssl", "tls", "wallet")):
        return "TLS negotiation failed. Check the endpoint and its TLS settings."
    if any(term in value for term in ("ora-12514", "dpy-6001", "unknown database", "does not exist")):
        return "Database or service unavailable. Check the database name or Oracle service name."
    if any(term in value for term in ("timeout", "timed out", "refused", "could not translate host", "unknown host",
                                      "network", "10013", "no route to host", "connection reset")):
        return "Database unreachable. Check the hostname, port, firewall and execution network."
    return "Could not open or inspect the database. Check the connection details and schema permissions."
