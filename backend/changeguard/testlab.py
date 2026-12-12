"""Configuration Test Lab: run the synthetic scenarios and compare actual results with expectations.

Two kinds of scenario, both SYNTHETIC:
* configuration scenarios (examples/scenarios/*): parser, diff, checks and impact
* validation self-tests: generated experiment transcripts that exercise the
  validation engine. They are not QNX evidence and are labelled as such.
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path

from pydantic import BaseModel, Field

from .analysis import ALL_CHECKS, analyze_pair
from .evidence import import_raw
from .impact import CURRENT_MODEL, ORIGINAL_MODEL, compare, predict
from .slm import parse_config
from .synthetic import write_synthetic_raw
from .validation import validate


class Expectation(BaseModel):
    name: str
    expected: str
    actual: str
    passed: bool


class ScenarioResult(BaseModel):
    id: str
    kind: str
    title: str
    description: str
    provenance: str = "synthetic"
    passed: bool
    expectations: list[Expectation]
    baseline_xml: str | None = None
    updated_xml: str | None = None
    detail: dict = Field(default_factory=dict)


def _exp(name: str, expected, actual, passed: bool | None = None) -> Expectation:
    ok = (expected == actual) if passed is None else passed
    return Expectation(name=name, expected=_s(expected), actual=_s(actual), passed=ok)


def _s(v) -> str:
    if isinstance(v, (set, frozenset)):
        v = sorted(v)
    if isinstance(v, (list, dict)):
        return json.dumps(v, sort_keys=True)
    return str(v)


def list_scenarios(root: Path) -> list[dict]:
    out = []
    for d in sorted(p for p in root.iterdir() if (p / "scenario.json").exists()):
        spec = json.loads((d / "scenario.json").read_text())
        out.append({"id": d.name, "kind": "configuration", "title": spec["title"], "description": spec["description"],
                    "industry": spec.get("industry")})
    out += [{"id": k, "kind": "validation", "title": v["title"], "description": v["description"]}
            for k, v in VALIDATION_SELFTESTS.items()]
    return out


def run_configuration(sdir: Path) -> ScenarioResult:
    spec = json.loads((sdir / "scenario.json").read_text())
    exp = spec["expect"]
    bxml, uxml = (sdir / "baseline.xml").read_text(), (sdir / "updated.xml").read_text()
    base, upd = parse_config(bxml.encode(), "baseline.xml"), parse_config(uxml.encode(), "updated.xml")
    checks: list[Expectation] = []

    errors = sorted({i.code for i in upd.errors})
    checks.append(_exp("errors in updated config", sorted(exp.get("updated_errors", [])), errors))
    warnings = {i.code for i in upd.issues if i.severity.value == "warning"}
    for w in exp.get("updated_warnings", []):
        checks.append(_exp(f"warning {w} reported", True, w in warnings))

    a = analyze_pair(base, upd, fail_on=list(ALL_CHECKS))
    triggered = {c.id for c in a.checks if c.triggered}
    for c in exp.get("checks_triggered", []):
        checks.append(_exp(f"check '{c}' triggered", True, c in triggered))
    for c in exp.get("checks_not_triggered", []):
        checks.append(_exp(f"check '{c}' not triggered", False, c in triggered))

    changed = {(c.component, c.field) for c in a.diff.changes if c.scope == "field"}
    for comp, field in exp.get("field_changes", []):
        checks.append(_exp(f"field change {comp}.{field} detected", True, (comp, field) in changed))

    detail: dict = {"issues": [i.model_dump(mode="json") for i in upd.issues], "summary": a.diff.summary,
                    "checks": [{"id": c.id, "triggered": c.triggered, "detail": c.detail} for c in a.checks]}
    # Current model first; "model_v1" keeps the original expectations, checked against model v1.
    for model, block, tag in ((CURRENT_MODEL, exp, ""), (ORIGINAL_MODEL, exp.get("model_v1", {}), " [model v1]")):
        if "impact" in block:
            imp = block["impact"]
            cmp = compare(base, upd, imp["target"], ignore_stateless=imp["ignore_stateless"], model=model)
            cats = {d.name: d.category for d in cmp.deltas}
            for name, cat in imp["categories"].items():
                checks.append(_exp(f"{cmp.command}: {name}{tag}", cat, cats.get(name)))
            if not tag:
                detail["impact"] = {"command": cmp.command, "categories": cats, "model_version": model}
        if "prediction" in block:
            pr = block["prediction"]
            cfg = upd if pr["config"] == "updated" else base
            p = predict(cfg, pr["target"], ignore_stateless=pr["ignore_stateless"], model=model)
            checks.append(_exp(f"{p.command}: possible{tag}", pr["possible"], p.possible))
            checks.append(_exp(f"{p.command}: certain{tag}", pr["certain"], p.certain))
    return ScenarioResult(id=sdir.name, kind="configuration", title=spec["title"], description=spec["description"],
                          passed=all(c.passed for c in checks), expectations=checks, baseline_xml=bxml,
                          updated_xml=uxml, detail=detail)


VALIDATION_SELFTESTS: dict[str, dict] = {
    "V1-stateless-not-propagating": {
        "title": "Validation engine: stateless dependents keep running",
        "description": "Generated transcript for slmctl \"restart cg_logger\" in which only cg_logger gets a new PID. "
                       "The engine must resolve the conditional predictions as 'unaffected'.",
        "config": "baseline.xml", "target": "cg_logger", "s": False,
        "behaviour": {"cg_logger": "restart"},
        "expect": {"cg_logger": "confirmed", "cg_sensor": "resolved_unaffected", "cg_alert": "resolved_unaffected"},
        "question": ("Q-STATELESS-NO-S", "observed_does_not_propagate"), "status": "consistent",
    },
    "V2-missed-and-unexpected": {
        "title": "Validation engine: detects missed and unexpected restarts",
        "description": "Generated transcript for slmctl \"restart -s cg_sensor\" in which cg_processor (session "
                       "dependent) keeps its PID and cg_logger (unrelated) restarts.",
        "config": "baseline.xml", "target": "cg_sensor", "s": True,
        "behaviour": {"cg_sensor": "restart", "cg_processor": "keep", "cg_alert": "restart", "cg_logger": "restart"},
        "expect": {"cg_processor": "missed", "cg_logger": "unexpected", "cg_alert": "confirmed"},
        "status": "discrepancies",
    },
    "V3-inconclusive-sources": {
        "title": "Validation engine: refuses to guess when sources disagree",
        "description": "Generated transcript in which slmctl reports a new PID for cg_sensor but the service logged "
                       "no STOP/START, and cg_display was never observed.",
        "config": "baseline.xml", "target": "cg_logger", "s": True,
        "behaviour": {"cg_logger": "restart", "cg_sensor": "disagree", "cg_display": "absent"},
        "expect": {"cg_sensor": "inconclusive", "cg_display": "missing_observation"},
        "status": "inconclusive",
    },
}


def run_validation_selftest(sid: str, configs_dir: Path) -> ScenarioResult:
    spec = VALIDATION_SELFTESTS[sid]
    xml = (configs_dir / spec["config"]).read_text()
    with tempfile.TemporaryDirectory() as tmp:
        d = write_synthetic_raw(Path(tmp) / "raw", xml, spec["config"], spec["target"], spec["behaviour"],
                                "restart", spec["s"], experiment_id=sid)
        v = validate(import_raw(d))
    verdicts = {c.component: c.verdict for c in v.components}
    checks = [_exp(f"verdict for {k}", e, verdicts.get(k)) for k, e in spec["expect"].items()]
    checks.append(_exp("experiment status", spec["status"], v.status))
    if "question" in spec:
        qid, st = spec["question"]
        got = next(q.status for q in v.questions if q.question_id == qid)
        checks.append(_exp(f"{qid} resolution", st, got))
    return ScenarioResult(id=sid, kind="validation", title=spec["title"], description=spec["description"],
                          passed=all(c.passed for c in checks), expectations=checks,
                          detail={"validation": v.model_dump(mode="json")})


def run(sid: str, scenarios_dir: Path, configs_dir: Path) -> ScenarioResult:
    if sid in VALIDATION_SELFTESTS:
        return run_validation_selftest(sid, configs_dir)
    sdir = scenarios_dir / sid
    if not (sdir / "scenario.json").exists() or sdir.resolve().parent != scenarios_dir.resolve():
        raise KeyError(sid)
    return run_configuration(sdir)
