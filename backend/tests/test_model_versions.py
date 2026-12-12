"""Regression tests for prediction model versions and the experimental findings.

The six real QNX bundles in evidence/ are fixtures: they must stay byte-for-byte unchanged, the original
model (v1) must still reproduce the E2 discrepancy, model v2 must treat restart -s stateless dependents as
conditional without touching stop -s, and the current model (v3) must extend that to stop -s only.
"""

import hashlib
import json

import pytest
from fastapi.testclient import TestClient

from changeguard.api.app import create_app
from changeguard.evidence import load_bundle
from changeguard.findings import findings
from changeguard.impact import CURRENT_MODEL, MODEL_VERSIONS, ORIGINAL_MODEL, compare, predict
from changeguard.store import Store
from changeguard.validation import validate

from conftest import ROOT, comp, wrap
from changeguard.slm import parse_config

EVIDENCE = ROOT / "evidence"
E1 = sorted(EVIDENCE.glob("E1-r*-20261211T225501Z.json"))
E2 = sorted(EVIDENCE.glob("E2-r*-20261212T121025Z.json"))
BASELINE_SHA = "71e62054e80de79e99062d9d47d870dfbb70b7c4ecc7c564c3eba6ad1823ab63"
DEPENDENTS = ["cg_alert", "cg_display", "cg_processor", "cg_sensor"]


def bundles(paths):
    return [load_bundle(p.read_text(encoding="utf-8")) for p in paths]


def test_real_evidence_present_and_unchanged():
    assert len(E1) == 3 and len(E2) == 3
    for b in bundles(E1 + E2):
        assert b.provenance == "runtime"
        assert b.config_sha256 == BASELINE_SHA
        assert hashlib.sha256(b.config_xml.encode()).hexdigest() == BASELINE_SHA
        assert b.environment["uname"].startswith("QNX vbox-qnx800-x86_64 8.0.0")
        assert b.operation_result.exit_code == 0
    assert {b.command for b in bundles(E1)} == {'slmctl "restart cg_logger"'}
    assert {b.command for b in bundles(E2)} == {'slmctl "restart -s cg_logger"'}
    assert all(b.operation_result.command.endswith("restart -s cg_logger") for b in bundles(E2))


def test_dependency_attributes_of_tested_configuration():
    cfg = bundles(E2[:1])[0].config()
    deps = {(n, d.target): d.state for n, c in cfg.components.items() for d in c.depends}
    assert deps[("cg_sensor", "cg_logger")] == "stateless"
    assert deps[("cg_processor", "cg_logger")] == "stateless"
    assert deps[("cg_alert", "cg_logger")] == "stateless"
    assert deps[("cg_display", "cg_processor")] == "stateless"
    assert deps[("cg_processor", "cg_sensor")] == "session"


def test_model_registry():
    assert CURRENT_MODEL == "3" and ORIGINAL_MODEL == "1" and sorted(MODEL_VERSIONS) == ["1", "2", "3"]
    assert MODEL_VERSIONS["2"].evidence == ["E2"] and "stop -s" in MODEL_VERSIONS["2"].not_extended_to
    v3 = MODEL_VERSIONS["3"]
    assert v3.derived_from == ["E2", "E4", "E5b", "E6b", "E6d"] and v3.holdout == ["E9a", "E9b", "E9c", "E9d"]
    assert not set(v3.derived_from) & set(v3.holdout)
    with pytest.raises(ValueError):
        predict(bundles(E1[:1])[0].config(), "cg_logger", model="9")


def test_original_model_reproduces_e2_discrepancy():
    for b in bundles(E2):
        v = validate(b, ORIGINAL_MODEL)
        assert v.model_version == "1" and v.status == "discrepancies"
        assert v.counts == {"unexpected": 4, "confirmed": 1}
        assert sorted(c.component for c in v.components if c.verdict == "unexpected") == DEPENDENTS


def test_revised_model_resolves_e2():
    for b in bundles(E2):
        assert validate(b, CURRENT_MODEL).status == "consistent"
        v = validate(b, "2")
        assert v.model_version == "2" and v.status == "consistent"
        assert v.counts == {"resolved_affected": 4, "confirmed": 1}
        q = {r.question_id: r.status for r in v.questions}
        assert q["Q-STATELESS-WITH-S"] == "observed_propagates"


def test_e1_identical_under_both_models():
    for b in bundles(E1):
        v1, v2 = validate(b, "1"), validate(b, "2")
        assert v1.status == v2.status == "consistent"
        assert v1.counts == v2.counts == {"resolved_unaffected": 4, "confirmed": 1}
        assert {r.question_id: r.status for r in v2.questions}["Q-STATELESS-NO-S"] == "observed_does_not_propagate"


def test_revised_restart_s_is_possible_not_certain(baseline):
    v2 = predict(baseline, "cg_logger", "restart", ignore_stateless=True)
    assert v2.certain == [] and v2.possible == DEPENDENTS
    for c in v2.components:
        if c.outcome == "possible":
            assert c.question_ids == ["Q-STATELESS-WITH-S"] and "E2" in c.conditions[0]
    v1 = predict(baseline, "cg_logger", "restart", ignore_stateless=True, model="1")
    assert v1.possible == [] and v1.unaffected == DEPENDENTS


def test_stop_s_not_changed_by_restart_evidence(baseline):
    for model in ("1", "2"):
        p = predict(baseline, "cg_logger", "stop", ignore_stateless=True, model=model)
        assert p.certain == [] and p.possible == [] and p.unaffected == DEPENDENTS
    p = predict(baseline, "cg_logger", "stop", ignore_stateless=True, model="2")
    flagged = [c for c in p.components if c.question_ids == ["Q-STATELESS-STOP-S"]]
    assert sorted(c.name for c in flagged) == DEPENDENTS
    assert all("not extended to stop -s" in c.notes[-1] for c in flagged)


def test_v3_makes_stop_s_stateless_dependents_possible(baseline):
    p = predict(baseline, "cg_logger", "stop", ignore_stateless=True, model="3")
    assert p.certain == [] and p.possible == DEPENDENTS and p.unaffected == []
    for c in p.components:
        if c.outcome == "possible":
            assert c.question_ids == ["Q-STATELESS-STOP-S"] and "E6b and E6d" in c.conditions[0]
            assert not c.notes  # the v2 'not extended' flag is gone, because the evidence now exists


def test_v3_changes_nothing_but_stop_s(baseline, updated):
    mixed = parse_config((ROOT / "qnx" / "configs" / "mixed.xml").read_bytes(), source="mixed.xml")
    for cfg in (baseline, updated, mixed):
        for target in cfg.components:
            for op in ("restart", "stop"):
                for s in (False, True):
                    a = predict(cfg, target, op, s, model="2")
                    b = predict(cfg, target, op, s, model="3")
                    same = (a.certain, a.possible, a.unaffected) == (b.certain, b.possible, b.unaffected)
                    assert same or (op == "stop" and s), (target, op, s)
                    assert set(a.certain) == set(b.certain)  # session propagation is never touched


def test_v2_condition_text_stays_as_it_was(baseline):
    p = predict(baseline, "cg_logger", "restart", ignore_stateless=True, model="2")
    assert all("experiment E2 for one configuration" in c.conditions[0] for c in p.components if c.conditions)


def test_plain_restart_and_session_edges_unchanged(baseline):
    for target in ("cg_logger", "cg_sensor", "cg_processor"):
        for s in (False,):
            a = predict(baseline, target, "restart", s, model="1")
            b = predict(baseline, target, "restart", s, model="2")
            assert (a.certain, a.possible, a.unaffected) == (b.certain, b.possible, b.unaffected)
    # session edges stay certain with -s in both models
    for model in ("1", "2"):
        p = predict(baseline, "cg_sensor", "restart", ignore_stateless=True, model=model)
        assert "cg_processor" in p.certain and "cg_alert" in p.certain


def test_unspecified_state_unaffected_by_model_change():
    cfg = parse_config(wrap(comp("srv") + comp("cli", "<SLM:depend>srv</SLM:depend>")))
    for model in ("1", "2"):
        assert predict(cfg, "srv", ignore_stateless=True, model=model).possible == ["cli"]


def test_compare_versions(baseline, updated):
    old = {d.name: d.category for d in compare(baseline, updated, "cg_logger", ignore_stateless=True, model="1").deltas}
    new = {d.name: d.category for d in compare(baseline, updated, "cg_logger", ignore_stateless=True).deltas}
    assert old["cg_alert"] == "newly_affected" and new["cg_alert"] == "escalated"


def test_findings_from_real_evidence():
    f = findings(bundles(E1 + E2))
    assert f["current_model"] == "3" and [m["version"] for m in f["models"]] == ["1", "2", "3"]
    assert len(f["findings"]) == 1
    x = f["findings"][0]
    assert x["series"] == "E2" and x["command"] == 'slmctl "restart -s cg_logger"'
    assert sorted(x["unexpected_under_original"]) == DEPENDENTS
    assert len(x["runs"]) == 3
    assert all(r["original"]["status"] == "discrepancies" and r["revised"]["status"] == "consistent" for r in x["runs"])
    rows = {r["component"]: r for r in x["components"]}
    assert rows["cg_sensor"]["original_outcome"] == "unaffected" and rows["cg_sensor"]["revised_outcome"] == "possible"
    assert rows["cg_sensor"]["observed"] == {"restarted": 3}
    assert rows["cg_logger"]["changed"] is False
    assert x["explained_by"] == "2" and x["contradicted_models"] == ["1"] and x["revised_model"]["version"] == "2"
    assert [c["series"] for c in x["controls"]] == ["E1"]
    assert x["config"]["sha256"] == BASELINE_SHA and x["config"]["target_cksum"].startswith("4018816295 2507")
    assert any(d["id"] == "F-S-FLAG" for d in x["documented"])
    assert {"id": "Q-STATELESS-WITH-S", "question": x["questions"][0]["question"],
            "status": "observed_propagates"} in x["questions"]
    assert any("not reported as a QNX defect" in s for s in x["limitations"])
    first = x["runs"][0]
    assert first["slmctl_active"]["pre-active"] and first["raw_location"].startswith("evidence/raw/E2-r1")
    assert all(c["pre_pid"] != c["post_pid"] for c in first["components"])


def test_findings_empty_without_runtime_discrepancy():
    assert findings(bundles(E1))["findings"] == []
    assert findings([])["findings"] == []


def test_api_models_findings_and_versioned_validation():
    client = TestClient(create_app(Store(":memory:")))
    assert client.get("/api/findings").json()["findings"] == []
    fps = []
    for p in E1 + E2:
        r = client.post("/api/evidence", content=p.read_bytes(), headers={"Content-Type": "application/json"})
        assert r.status_code == 201
        fps.append(r.json()["fingerprint"])
    assert client.get("/api/models").json()["current"] == "3"
    f = client.get("/api/findings").json()
    assert len(f["findings"]) == 1 and f["findings"][0]["series"] == "E2"
    e2 = fps[3]
    assert client.get(f"/api/evidence/{e2}").json()["validation"]["status"] == "consistent"
    orig = client.get(f"/api/evidence/{e2}", params={"model": "1"}).json()["validation"]
    assert orig["status"] == "discrepancies" and orig["model_version"] == "1"
    assert client.get(f"/api/evidence/{e2}", params={"model": "7"}).status_code == 422
    # The stored bundle is not modified by validating it under either model.
    stored = client.get(f"/api/evidence/{e2}").json()["bundle"]
    assert stored == json.loads(E2[0].read_text())


def test_cli_model_flag(capsys):
    from changeguard.cli import main

    cfg = str(ROOT / "qnx" / "configs" / "baseline.xml")
    assert main(["impact", cfg, "cg_logger", "-s", "--model", "1"]) == 0
    assert "(prediction model v1)" in capsys.readouterr().out
    assert main(["impact", cfg, "cg_logger", "-s"]) == 0
    out = capsys.readouterr().out
    assert "(prediction model v3)" in out and "possible   cg_sensor" in out
    assert main(["evidence", "validate", str(E2[0]), "--model", "1"]) == 1  # original model: discrepancies
    assert "DISCREPANCIES (prediction model v1)" in capsys.readouterr().out
    assert main(["evidence", "validate", str(E2[0])]) == 0
