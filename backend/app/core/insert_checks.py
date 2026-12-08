"""Validate generated inserts that use existing rows as statistical defaults."""

import re

from sqlglot import exp, parse
from sqlglot.errors import SqlglotError

from app.core.prompt_context import is_secret_field
from app.core.sql_runtime import parser_dialect


INSERT_GUIDANCE = (
    "For INSERT requests, identify generated keys, required fields, unique constraints, and credentials. "
    "Omit generated keys unless the current question explicitly supplies one. "
    "When the user delegates missing details, use database defaults first and choose valid values for "
    "ordinary required fields. Resolve named records and related foreign keys with SELECTs or joins in "
    "the INSERT. Never ask for IDs you can look up. Choose related rows that satisfy ownership and "
    "other relationships. For a ride, use an existing route as a template when available, choose a "
    "future departure, and keep seat counts within the vehicle's capacity and the table's checks. "
    "Copy route names and coordinates together from the same template. Choose an actual ride owned "
    "by the named owner as a template first, then another valid route if needed. Historical rides "
    "of any status are valid route templates. Set the new departure and status independently, "
    "without filtering out historical templates. Match user-supplied names case-insensitively. If the named "
    "owner is missing or ambiguous, do not substitute a different owner. Return the inserted row "
    "when the dialect supports it so the user can see the values chosen. "
    "If the user asks for statistical defaults, calculate them only for eligible non-key, non-credential "
    "attributes. Use means for suitable numeric measures and modes for categories. Use only actual data, "
    "and handle empty or all-NULL inputs without fabricating values. Never reuse or fabricate a unique "
    "email or login, password hash, token, or other credential. Ask for missing unique inputs. "
    "Never ask someone to paste passwords, password hashes, or tokens into Ask. If a credential is required, "
    "tell the user to create the account through the application's signup or provisioning flow. "
    "Never silently turn an INSERT into an UPDATE or an upsert."
)

_STATISTICAL_DEFAULT = re.compile(
    r"\b(?:mean|median|mode|average|most (?:common|frequent)|statistical defaults?)\b", re.I
)
_ROW_FILL = re.compile(r"\b(?:each|every|all|columns?|fields?|values?|defaults?|fill|populate)\b", re.I)
_INSERT_TARGET = re.compile(
    r"\b(?:add|insert|create)\s+(?:(?:an?|the|new|into)\s+)*(?:row\s+(?:in|into)\s+)?[\"`]?([\w]+)", re.I
)
_EMAIL_ADDRESS = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")

_DELEGATED_DETAILS = re.compile(
    r"\b(?:fill(?:\s+in)?|pick|choose|use)\b.*\b(?:details|values|defaults)\b", re.I | re.S
)


def pending_insert_request(question: str, history: list[dict] | None) -> str | None:
    """Follow consecutive clarification turns back to the pending insert."""
    if not history or len(history) < 2 or not _DELEGATED_DETAILS.search(question):
        return None
    for end in range(len(history), max(1, len(history) - 12), -2):
        previous, reply = history[end-2:end]
        if previous.get("role") != "user" or reply.get("role") != "assistant" or reply.get("sql"):
            return None
        if not re.search(r"\b(?:provide|specify|clarif\w*|which|what)\b", reply.get("content", ""), re.I):
            return None
        request = previous.get("content", "")
        if _INSERT_TARGET.search(request):
            return request
        if not _DELEGATED_DETAILS.search(request):
            return None
    return None


def _uses_statistical_defaults(question: str) -> bool:
    return bool(_STATISTICAL_DEFAULT.search(question) and _ROW_FILL.search(question))


def statistical_account_clarification(question: str, schema: dict) -> str | None:
    """Handle an explicitly named target with required credentials before contacting the model."""
    if not _uses_statistical_defaults(question) or not (match := _INSERT_TARGET.search(question)):
        return None
    requested = match[1].casefold()
    matches = [table for table in schema.get("tables", [])
               if table["name"].casefold() in {requested, f"{requested}s"}]
    if len(matches) != 1:
        return None
    table = matches[0]
    required = {col["name"] for col in table["columns"] if col.get("required_on_insert")}
    credentials = sorted(name for name in required if is_secret_field(name))
    if not credentials:
        return None
    unique_fields = [" + ".join(key["columns"]) for key in table.get("unique_keys", [])
                     if set(key["columns"]) <= required]
    if _EMAIL_ADDRESS.search(question):
        unique_fields = [field for field in unique_fields if field.casefold() != "email"]
    return _clarification(unique_fields, credentials)


def _clarification(missing_keys: list[str], credentials: list[str]) -> str:
    details = []
    if missing_keys:
        fields = ", ".join(dict.fromkeys(missing_keys))
        details.append(
            f"Provide new, unused values for the unique fields ({fields}). "
            "Taking the most common existing value can duplicate a key."
        )
    if credentials:
        fields = ", ".join(credentials)
        details.append(f"Create the account through the application's signup or provisioning flow to set {fields}.")
    return " ".join([*details, "I can derive defaults for the remaining eligible fields."])


def _input_supplied(question: str, value: exp.Expression | None) -> bool:
    if not isinstance(value, exp.Literal) or not value.this:
        return False
    return bool(re.search(rf"(?<![\w@.+-]){re.escape(value.this)}(?![\w@.+-])", question))


def statistical_insert_clarification(question: str, sql: str, schema: dict) -> str | None:
    if not _uses_statistical_defaults(question):
        return None
    try:
        statements = parse(sql, read=parser_dialect(schema.get("dialect", "postgres")))
    except SqlglotError:
        return None

    tables = {table["name"].casefold(): table for table in schema.get("tables", [])}
    for statement in statements:
        if statement is None:
            continue
        for insert in statement.find_all(exp.Insert):
            target = insert.this
            relation = target.this if isinstance(target, exp.Schema) else target
            if not isinstance(relation, exp.Table):
                continue
            table = tables.get(relation.name.casefold())
            if table is None:
                continue
            columns = {col["name"].casefold(): col for col in table["columns"]}
            names = list(columns)
            if isinstance(target, exp.Schema):
                names = [col.name.casefold() for col in target.expressions]
            source = insert.expression
            if isinstance(source, exp.Values):
                value_rows = [row.expressions for row in source.expressions]
            elif isinstance(source, exp.Select):
                value_rows = [[value.unalias() for value in source.expressions]]
            else:
                value_rows = [[]]
            provided = set(names) if source is not None else set()
            literal_inputs = set.intersection(*(
                {name for name, value in zip(names, row) if _input_supplied(question, value)}
                for row in value_rows
            )) if value_rows else set()

            key_groups = [key["columns"] for key in table.get("unique_keys", [])]
            if table.get("primary_keys"):
                key_groups.append(table["primary_keys"])
            missing_keys = []
            for key in key_groups:
                active = [name for name in key if name.casefold() in provided
                          or columns.get(name.casefold(), {}).get("required_on_insert")]
                if active and not all(name.casefold() in literal_inputs for name in active):
                    missing_keys.append(" + ".join(active))
            credentials = [col["name"] for name, col in columns.items() if is_secret_field(name)
                           and (name in provided or col.get("required_on_insert"))]

            if missing_keys or credentials:
                return _clarification(missing_keys, credentials)
    return None
