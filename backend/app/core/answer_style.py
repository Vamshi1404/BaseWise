import json
from typing import Literal
from app.core.prompt_context import redact_evidence

ExplanationStyle = Literal["simple", "detailed"]


def explanation_instruction(style: ExplanationStyle) -> str:
    if style == "detailed":
        return (
            "Open with a one-sentence takeaway followed by a blank line. Then explain the most "
            "relevant comparisons, filters, and limits of the available evidence in short paragraphs. "
            "Walk through the significant segments or stages with figures, explain the business implications, "
            "and suggest a specific follow-up check or action tied to the findings."
        )
    return (
        "Open with a one-sentence takeaway followed by a blank line. Then give the essential "
        "supporting details in one or two short paragraphs. Explain the overall pattern, "
        "the clearest business implication, and any issue worth checking. Include the most useful figures."
    )


REPLY_FORMAT = (
    "Use the user's language and plain text. Start with the finding. "
    "Skip product branding, headings, greetings, and introductions in data answers. "
    "State uncertainty or missing evidence plainly. Never invent data, targets, or benchmarks."
)

CHART_INTERPRETATION = (
    "For a chart, explain what the axes, units, groups, or stages represent and describe "
    "the overall pattern as well as the most important differences, turning points, or drop-offs. "
    "Use exact values from the evidence where available. Say what the findings could mean for the "
    "business in the user's context and flag a supported risk, anomaly, or data-quality issue. "
    "Distinguish observed problems from possible explanations, and say when the chart does not "
    "establish whether a pattern is a problem. Do not assume causation or an unstated target. "
    "Do not describe unshown data or compute totals from partial evidence."
)


def bounded_evidence(records: list, limit: int) -> dict:
    """Return complete records and disclose any omitted ones."""
    included = []
    remaining = limit
    for record in records:
        record = redact_evidence(record)
        cost = len(json.dumps(record, ensure_ascii=False, default=str)) + 2
        if cost <= remaining:
            included.append(record)
            remaining -= cost
    return {"records": included, "omitted": len(records) - len(included)}


def chart_evidence(chart: dict, limit: int = 11000) -> dict:
    fields = ("type", "title", "x_key", "y_keys", "z_key", "value_key")
    return {
        **{key: chart[key] for key in fields if key in chart},
        **bounded_evidence(chart.get("data") or [], limit),
    }
