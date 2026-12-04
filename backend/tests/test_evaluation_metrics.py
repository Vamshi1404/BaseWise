import pytest

from scripts.evaluate_paper import evaluate


@pytest.fixture(scope="module")
def results():
    return evaluate(repeats=1)


def test_router_accuracy_and_write_escalation(results):
    router = results["router"]
    assert router["total"] == 52
    assert router["matched"] >= 48
    writes = [case for case in router["cases"] if case["write_intent"]]
    assert len(writes) == 8
    assert all(case["observed"] == "full_pipeline" for case in writes)


def test_schema_recall_and_context_reduction(results):
    selector = results["selector"]
    assert len(selector["cases"]) == 20
    assert sum(case["recall"] == 1 for case in selector["cases"]) >= 19
    assert selector["mean_table_recall"] >= 0.9833
    assert selector["mean_context_reduction"] >= 0.4224


def test_validator_acceptance_and_rejection(results):
    cases = results["validator"]["cases"]
    valid = [case for case in cases if case["expected"]]
    faulty = [case for case in cases if not case["expected"]]
    assert len(valid) == len(faulty) == 20
    assert sum(case["observed"] for case in valid) >= 19
    assert all(not case["observed"] for case in faulty)


def test_chart_type_matches_labelled_result_sets(results):
    chart_selector = results["chart_selector"]
    assert chart_selector["total"] == chart_selector["matched"] == 20
