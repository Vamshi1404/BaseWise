"""Shared SQL execution code. The worker function runs inside E2B."""
import inspect
import json
import re


def parser_dialect(dialect: str) -> str:
    return "postgres" if dialect == "postgresql" else dialect


def database_statements(statements: list[str], dialect: str) -> list[str]:
    if dialect != "oracle":
        return statements
    # SQL*Plus accepts a client-side slash. The Oracle driver needs only the
    # PL/SQL block, with its own terminating semicolon intact.
    normalized = []
    for sql in statements:
        sql = re.sub(r"\n\s*/\s*$", "", sql.strip())
        leading = re.sub(r"\A(?:\s+|--[^\n]*(?:\n|$)|/\*.*?\*/)*", "", sql, flags=re.S)
        block = re.match(
            r"(?:DECLARE\b|BEGIN\b|CREATE\s+(?:OR\s+REPLACE\s+)?"
            r"(?:EDITIONABLE\s+|NONEDITIONABLE\s+)?(?:PROCEDURE|FUNCTION|PACKAGE|TRIGGER|TYPE\s+BODY)\b)",
            leading, re.I,
        )
        normalized.append(sql if block else sql.removesuffix(";"))
    return normalized


def execute_statements(url, statements, autocommit, max_rows):
    from sqlalchemy import create_engine

    oracle = url.startswith("oracle+")
    connect_args = {"tcp_connect_timeout": 10} if oracle else {"connect_timeout": 10}
    engine = create_engine(url, connect_args=connect_args, hide_parameters=True)
    reports = []
    rows = []
    error = None
    error_code = None
    error_constraint = None
    error_table = None
    try:
        with engine.connect() as connection:
            if autocommit:
                connection = connection.execution_options(isolation_level="AUTOCOMMIT")
            try:
                for index, sql in enumerate(statements, 1):
                    result = connection.exec_driver_sql(sql, execution_options={"no_parameters": True})
                    rows = [dict(row._mapping) for row in result.fetchmany(max_rows)] if result.returns_rows else []
                    reports.append({"statement": index, "rows": len(rows), "affected": max(result.rowcount, 0) if not result.returns_rows else 0})
                connection.commit()
            except Exception as exc:
                cause = getattr(exc, "orig", exc)
                diagnostic = getattr(cause, "diag", None)
                state = getattr(cause, "pgcode", None)
                error_code = state
                if state == "23502":
                    column = getattr(diagnostic, "column_name", None)
                    error = f'A value is required for column "{column}".' if column else "A required column is missing a value."
                elif state == "23505":
                    error = "A unique constraint rejected a duplicate value."
                    error_constraint = getattr(diagnostic, "constraint_name", None)
                    error_table = getattr(diagnostic, "table_name", None)
                else:
                    # PostgreSQL details can contain entire records. Keep only
                    # the primary message for the notebook and repair prompt.
                    message = getattr(diagnostic, "message_primary", None) or str(cause)
                    error = message.splitlines()[0][:1000] if message else "The database rejected the statement."
                try:
                    connection.rollback()
                except Exception:
                    error += " Rollback could not be confirmed."
    finally:
        engine.dispose()
    return {"rows": rows if error is None else [], "row_count": len(rows) if error is None else 0,
            "rows_affected": sum(report["affected"] for report in reports) if error is None else 0,
            "statements": reports, "error": error, "error_code": error_code,
            "error_constraint": error_constraint, "error_table": error_table}


def worker_code(statements: list[str], autocommit: bool, max_rows: int) -> str:
    # repr preserves SQL verbatim in a Python string literal, including bind-like syntax.
    return "import json, os\n" + inspect.getsource(execute_statements) + (
        f"\nprint(json.dumps(execute_statements(os.environ['DB_URL'], {statements!r}, {autocommit!r}, {max_rows}), default=str))\n"
    )


def read_result(stdout: str) -> dict:
    try:
        result = json.loads(stdout)
        return result if isinstance(result, dict) else {}
    except (ValueError, TypeError):
        return {}
