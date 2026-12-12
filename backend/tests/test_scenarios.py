"""Configuration Test Lab: every synthetic scenario in examples/scenarios must meet its declared expectations."""

import json

import pytest

from changeguard.analysis import ALL_CHECKS, analyze_pair
from changeguard.impact import CURRENT_MODEL, ORIGINAL_MODEL, compare, predict

from conftest import SCENARIOS, load

SCENARIO_DIRS = sorted(p for p in SCENARIOS.iterdir() if (p / "scenario.json").exists())


def test_scenarios_exist():
    assert len(SCENARIO_DIRS) >= 8


@pytest.mark.parametrize("sdir", SCENARIO_DIRS, ids=lambda p: p.name)
def test_scenario(sdir):
    spec = json.loads((sdir / "scenario.json").read_text())
    exp = spec["expect"]
    base, upd = load(sdir / "baseline.xml"), load(sdir / "updated.xml")
    assert base.valid, base.issues

    errors = {i.code for i in upd.errors}
    assert errors == set(exp.get("updated_errors", [])), upd.issues
    warnings = {i.code for i in upd.issues if i.severity.value == "warning"}
    assert set(exp.get("updated_warnings", [])) <= warnings

    a = analyze_pair(base, upd, fail_on=list(ALL_CHECKS))
    triggered = {c.id for c in a.checks if c.triggered}
    assert set(exp.get("checks_triggered", [])) <= triggered
    assert not (set(exp.get("checks_not_triggered", [])) & triggered)

    # Current model, then the preserved original expectations against model v1.
    for model, block in ((CURRENT_MODEL, exp), (ORIGINAL_MODEL, exp.get("model_v1", {}))):
        if "impact" in block:
            imp = block["impact"]
            c = compare(base, upd, imp["target"], ignore_stateless=imp["ignore_stateless"], model=model)
            cats = {d.name: d.category for d in c.deltas}
            for name, cat in imp["categories"].items():
                assert cats[name] == cat, (model, name, cats)

        if "prediction" in block:
            pr = block["prediction"]
            cfg = upd if pr["config"] == "updated" else base
            p = predict(cfg, pr["target"], ignore_stateless=pr["ignore_stateless"], model=model)
            assert p.possible == pr["possible"] and p.certain == pr["certain"], (model, p.possible, p.certain)


@pytest.mark.parametrize("sdir", SCENARIO_DIRS, ids=lambda p: p.name)
def test_scenario_via_test_lab_runner(sdir):
    """The same expectations, evaluated by the runner the UI uses (includes field_changes)."""
    from changeguard.testlab import run_configuration

    res = run_configuration(sdir)
    assert res.passed, [e for e in res.expectations if not e.passed]
