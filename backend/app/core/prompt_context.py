"""Shared encoding and field redaction for model input."""
import json
import re

_SECRET_FIELD = re.compile(
    r"(?:^|_)(?:password|passwd|passphrase|pwd|secret|access_token|refresh_token|"
    r"api_key|private_key|connection_string|connection_url|encrypted_credentials)(?:_|$)",
    re.I,
)


def is_secret_field(name: str) -> bool:
    normalized = re.sub(r"(?<=[a-z0-9])(?=[A-Z])|[^a-zA-Z0-9_]", "_", name)
    return bool(_SECRET_FIELD.search(normalized))


def redact_evidence(value):
    if isinstance(value, dict):
        return {k: "[redacted]" if is_secret_field(str(k)) else redact_evidence(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact_evidence(item) for item in value]
    return value


def user_message(**fields) -> dict[str, str]:
    return {"role": "user", "content": json.dumps(fields, ensure_ascii=False, default=str)}
