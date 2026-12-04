"""Run the current offline evaluation from backend: python -m scripts.evaluate_paper."""
import json
import io
import platform
from contextlib import redirect_stdout
from statistics import mean, median
from time import perf_counter_ns

with redirect_stdout(io.StringIO()):
    from app.core.agent_loop import _build_chart_data, _select_relevant_schema
    from app.core.db_context import render_db_context
    from app.core.query_router import ROUTE_CONVERSATIONAL, ROUTE_FULL, ROUTE_SIMPLE, classify_route
    from app.core.sql_validator import validate_sql_against_schema

TABLES = {
    "regions": ("name",),
    "customers": ("name", "region_id"),
    "categories": ("name",),
    "suppliers": ("name", "region_id"),
    "products": ("name", "price", "category_id", "supplier_id"),
    "warehouses": ("name", "region_id"),
    "inventory": ("quantity", "product_id", "warehouse_id"),
    "employees": ("name", "department_id"),
    "departments": ("name",),
    "orders": ("total", "created_at", "status", "customer_id", "employee_id"),
    "order_items": ("quantity", "order_id", "product_id"),
    "payments": ("amount", "order_id"),
    "shipments": ("cost", "order_id", "warehouse_id"),
    "reviews": ("rating", "product_id", "customer_id"),
    "promotions": ("discount", "product_id", "region_id"),
}
TARGETS = {name.rstrip("s") + "_id": name for name in TABLES}
TARGETS.update(category_id="categories", warehouse_id="warehouses")
SCHEMA = {"dialect": "postgres", "tables": [
    {
        "name": table,
        "columns": [
            {"name": col, "type": "INTEGER" if col == "id" or col.endswith("_id") else "VARCHAR",
             "nullable": col != "id", "primary_key": col == "id"}
            for col in ("id", *columns)
        ],
        "primary_keys": ["id"],
        "foreign_keys": [
            {"column": col, "references_table": TARGETS[col], "references_column": "id"}
            for col in columns if col.endswith("_id")
        ],
        "row_count": 100 * count,
        "sample_rows": [],
        "column_stats": {},
    }
    for count, (table, columns) in enumerate(TABLES.items(), 1)
]}

WRITE = [
    "Delete old reviews", "Insert a customer", "Update orders", "Drop table payments",
    "Truncate inventory", "Alter products", "Rename regions", "Purge shipments",
]
ROUTING = [
    (ROUTE_CONVERSATIONAL, [
        "hi", "hello", "hey", "good morning", "good evening", "thank you", "thanks",
        "bye", "goodbye", "who are you", "what can you do", "ok got it", "cool", "help", "hello there",
    ]),
    (ROUTE_SIMPLE, [
        "list customers", "show orders", "show products", "display warehouses", "list suppliers",
        "list departments", "show reviews", "list payments", "show promotions", "list regions",
        "show inventory", "show shipments", "list employees",
    ]),
    (ROUTE_FULL, WRITE + [
        "compare orders and payments", "total cost by warehouse", "average review rating",
        "product price trend", "orders by region", "count customers", "top suppliers",
        "payments over time", "weekly order total", "customers per region", "inventory between 10 and 100",
        "show those orders again", "compare reviews by rating", "employees by department",
        "recent shipments", "how many orders were shipped late",
    ]),
]
LINKING = [
    ("Orders by customer", "orders customers"),
    ("Revenue by region using order totals", "orders customers regions"),
    ("Items sold by product category", "order_items products categories"),
    ("Stock per warehouse", "inventory warehouses"),
    ("Supplier and product names", "suppliers products"),
    ("Employee counts per department", "employees departments"),
    ("Payment amount per order", "payments orders"),
    ("Shipment cost by warehouse", "shipments warehouses"),
    ("Review rating by product", "reviews products"),
    ("Active promotions per region", "promotions regions"),
    ("Products ranked by order item quantity", "products order_items"),
    ("Order total by employee department", "orders employees departments"),
    ("Warehouse stock by product category", "warehouses inventory products categories"),
    ("Customer reviews by region", "customers reviews regions"),
    ("List all category names", "categories"),
    ("Supplier names by region", "suppliers regions"),
    ("Shipped orders and their latest payment", "shipments orders payments"),
    ("Average promotion discount by product category", "promotions products categories"),
    ("Department names only", "departments"),
    ("Customer ratings by product supplier", "customers reviews products suppliers"),
]

VALID = [f"SELECT {columns[0]} FROM {table}" for table, columns in TABLES.items()] + [
    "SELECT o.id, c.name FROM orders o JOIN customers c ON o.customer_id=c.id",
    "WITH t AS (SELECT id FROM orders) SELECT id FROM t",
    "SELECT * FROM orders WHERE customer_id IN (SELECT id FROM customers)",
    "SELECT status, COUNT(*) FROM orders GROUP BY status",
    "SELECT price AS margin FROM products ORDER BY margin",
]
FAULTY = (
    [f"SELECT id FROM {name}" for name in ("invoices", "accounts", "budgets", "loyalty", "audits", "returns")]
    + [f"SELECT unknown_metric FROM {table}" for table in list(TABLES)[:11]]
    + ["SELECT ( FROM orders", "SELECT * FROM (", "SELECT id FROM orders WHERE ("]
)

CHARTS = [
    (f"{count} categories", [{"region": f"R{i}", "orders": i + 1} for i in range(count)], "", expected)
    for count, expected in [(2, "bar"), (4, "bar"), (7, "bar"), (15, "bar"), (16, None), (30, None)]
] + [
    (f"{count} dates", [{"month": f"2025-{i+1:02d}-01", "orders": i + 1} for i in range(count)], "", "line")
    for count in (2, 4, 12)
] + [
    (f"{count} points", [{"distance": i, "cost": i * 1.5} for i in range(count)], "correlation", "scatter")
    for count in (3, 12, 20, 30)
] + [
    ("explicit scatter with labels", [{"city": str(i), "cost": i * 1.5, "distance": i} for i in range(20)], "scatter plot", "scatter"),
    ("shares", [{"region": "East", "share_pct": 70}, {"region": "West", "share_pct": 30}], "", "pie"),
    ("stages", [{"stage": s, "count": n} for s, n in [("Requested", 30), ("Accepted", 20), ("Completed", 15)]], "funnel", "funnel"),
    ("hierarchy", [{"city": "Pune", "status": "open", "count": 4}, {"city": "Pune", "status": "closed", "count": 1}], "treemap", "treemap"),
    ("names only", [{"name": "A"}, {"name": "B"}], "", None),
    ("no rows", [], "", None),
    ("single metric", [{"count": 20}], "", None),
]


def measure(function, *args, repeats):
    samples = []
    for _ in range(repeats):
        start = perf_counter_ns()
        result = function(*args)
        samples.append((perf_counter_ns() - start) / 1e6)
    return result, median(samples)


def score(cases):
    return {
        "matched": sum(case["expected"] == case["observed"] for case in cases),
        "total": len(cases),
        "mean_case_median_ms": mean(case["median_ms"] for case in cases),
        "cases": cases,
    }


def evaluate(repeats=25):
    routing = []
    for expected, utterances in ROUTING:
        for question in utterances:
            decision, ms = measure(classify_route, question, SCHEMA, repeats=repeats)
            routing.append(dict(input=question, expected=expected, observed=decision.route,
                                median_ms=ms, write_intent=question in WRITE))
    full = len(render_db_context(SCHEMA))
    selection = []
    for question, names in LINKING:
        result, ms = measure(_select_relevant_schema, SCHEMA, question, repeats=repeats)
        expected = set(names.split())
        selected = {table["name"] for table in result["tables"]}
        selection.append(dict(input=question, required=sorted(expected), selected=sorted(selected),
                              recall=len(expected & selected) / len(expected), median_ms=ms,
                              context_chars=len(render_db_context(result))))
    validation = []
    for expected, statements in [(True, VALID), (False, FAULTY)]:
        for sql in statements:
            result, ms = measure(validate_sql_against_schema, sql, SCHEMA, repeats=repeats)
            validation.append(dict(input=sql, expected=expected, observed=result[0], reason=result[1], median_ms=ms))
    charting = []
    for label, rows, question, expected in CHARTS:
        spec, ms = measure(_build_chart_data, rows, question, repeats=repeats)
        charting.append(dict(input=label, rows=len(rows), prompt=question, expected=expected,
                             observed=spec["type"] if spec else None, median_ms=ms))
    return {
        "environment": {"python": platform.python_version(), "platform": platform.platform(), "repeats": repeats},
        "schema": {"tables": len(TABLES), "foreign_keys": sum(len(t["foreign_keys"]) for t in SCHEMA["tables"])},
        "router": score(routing),
        "selector": {
            "full_context_chars": full, "light_context_chars": len(render_db_context(SCHEMA, light=True)),
            "mean_table_recall": mean(case["recall"] for case in selection),
            "mean_context_reduction": mean(1 - case["context_chars"] / full for case in selection),
            "mean_case_median_ms": mean(case["median_ms"] for case in selection),
            "cases": selection,
        },
        "validator": score(validation),
        "chart_selector": score(charting),
    }


if __name__ == "__main__":
    print(json.dumps(evaluate(), indent=2))
