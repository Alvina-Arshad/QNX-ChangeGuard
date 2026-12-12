"""Experiment programme E1-E8: plan integrity, recorded predictions and the comparison matrix.

The predictions in qnx/experiments/predictions.json were recorded before E3-E8 ran. These tests keep them
reproducible (every model version must still compute exactly what was recorded), check that the plan can be
deployed by the scripts as written, and check that the matrix never reports an observation it does not have.
"""

import hashlib
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from changeguard.api.app import create_app
from changeguard.evidence import import_raw, load_bundle
from changeguard.experiments import COMPARISONS, PREDICTIONS_SCHEMA, load_plan, load_predictions, matrix, preregister
from changeguard.impact import MODEL_VERSIONS, predict
from changeguard.slm import parse_config
from changeguard.store import Store
from changeguard.synthetic import write_synthetic_raw

from conftest import ROOT

PLAN = load_plan(ROOT / "qnx" / "experiments" / "plan.tsv")
CONFIGS = ROOT / "qnx" / "configs"
PREDICTIONS = ROOT / "qnx" / "experiments" / "predictions.json"
EVIDENCE = sorted((ROOT / "evidence").glob("E*.json"))
SCRIPT = (ROOT / "qnx" / "scripts" / "cg_experiment.sh").read_text()
MAKEFILE = (ROOT / "qnx" / "services" / "Makefile").read_text()


def real_bundles():
    return [load_bundle(p.read_text(encoding="utf-8")) for p in EVIDENCE]


# ---------------------------------------------------------------- plan

def test_plan_ids_and_groups():
    ids = [r.id for r in PLAN]
    assert ids == ["E1", "E2", "E3", "E4", "E5a", "E5b", "E6a", "E6b", "E6c", "E6d", "E7", "E8"]
    assert {r.group for r in PLAN if r.id.startswith("E5")} == {"E5"}
    assert all(r.repeats >= 3 for r in PLAN), "every condition is repeated at least three times"
    for kind, a, b, _ in COMPARISONS:
        assert a in ids and b in ids, (kind, a, b)


def test_plan_matches_the_requested_conditions():
    by = {r.id: r for r in PLAN}
    assert (by["E3"].config, by["E3"].operation, by["E3"].ignore_stateless) == ("updated.xml", "restart", False)
    assert (by["E4"].config, by["E4"].operation, by["E4"].ignore_stateless) == ("updated.xml", "restart", True)
    assert {(by[i].operation, by[i].ignore_stateless) for i in ("E5a", "E5b")} == {("restart", False), ("restart", True)}
    e6 = {(by[i].config, by[i].operation, by[i].ignore_stateless) for i in ("E6a", "E6b", "E6c", "E6d")}
    assert e6 == {("baseline.xml", "stop", False), ("baseline.xml", "stop", True),
                  ("mixed.xml", "stop", False), ("mixed.xml", "stop", True)}


def test_every_plan_row_is_deployable_by_the_scripts():
    allowed = set(re.findall(r"\b(cg_[a-z_]+)\b(?=[|)])", SCRIPT.split("# ---- allowlist")[1].split("esac")[1]))
    services = set(re.search(r"SERVICES := (.*?)\n\n", MAKEFILE, re.S).group(1).replace("\\", " ").split())
    for row in PLAN:
        cfg = parse_config((CONFIGS / row.config).read_bytes(), source=row.config)
        assert cfg.valid, row.config
        assert row.target in cfg.components, row.id
        assert row.target in allowed, f"{row.target} is not allowlisted in cg_experiment.sh"
        for c in cfg.components.values():
            binary = c.command.rsplit("/", 1)[-1]
            assert binary == c.name, "component name must equal its binary and its -n name (evidence mapping)"
            assert binary in services, f"{binary} is not built by qnx/services/Makefile"
            assert c.command.startswith("/data/changeguard/bin/"), "demo services only, never system binaries"


def test_mixed_config_has_every_requested_chain():
    cfg = parse_config((CONFIGS / "mixed.xml").read_bytes(), source="mixed.xml")
    edges = {(c.name, d.target): d.state for c in cfg.components.values() for d in c.depends}
    assert edges[("cg_sess_a", "cg_hub")] == "session"            # direct session
    assert edges[("cg_stl_a", "cg_hub")] == "stateless"           # direct stateless
    assert edges[("cg_sess_b", "cg_sess_a")] == "session"         # transitive session
    assert edges[("cg_sess_stl", "cg_sess_a")] == "stateless"     # session -> stateless chain
    assert edges[("cg_stl_sess", "cg_stl_a")] == "session"        # stateless -> session chain
    assert not cfg.components["cg_control"].depends               # independent control
    assert not any(t == "cg_control" for _, t in edges)


def test_mixed_predictions_regression():
    cfg = parse_config((CONFIGS / "mixed.xml").read_bytes(), source="mixed.xml")
    out = lambda op, s, m: {c.name: c.outcome for c in predict(cfg, "cg_hub", op, s, model=m).components}
    beyond = ("cg_sess_stl", "cg_stl_a", "cg_stl_sess")
    for m in ("1", "2"):
        for op in ("restart", "stop"):
            o = out(op, False, m)
            assert o["cg_sess_a"] == o["cg_sess_b"] == "certain" and o["cg_control"] == "unaffected"
            assert all(o[c] == "possible" for c in beyond)
    assert all(out("restart", True, "1")[c] == "unaffected" for c in beyond)
    assert all(out("restart", True, "2")[c] == "possible" for c in beyond)      # E2 refinement
    assert all(out("stop", True, "2")[c] == "unaffected" for c in beyond)       # not extended to stop -s


# ---------------------------------------------------------------- recorded predictions

def test_predictions_cover_the_plan_and_are_reproducible():
    data = load_predictions(PREDICTIONS)
    assert data and data["schema"] == PREDICTIONS_SCHEMA
    assert set(data["conditions"]) == {r.id for r in PLAN}
    for row in PLAN:
        e = data["conditions"][row.id]
        xml = (CONFIGS / row.config).read_bytes()
        assert e["config_sha256"] == hashlib.sha256(xml).hexdigest(), f"{row.config} changed after {row.id} was recorded"
        cfg = parse_config(xml, source=row.config)
        for m, rec in e["models"].items():
            p = predict(cfg, e["target"], e["operation"], e["ignore_stateless"], model=m)
            assert rec["outcomes"] == {c.name: c.outcome for c in p.components}, (row.id, m)
        assert set(e["models"]) == set(MODEL_VERSIONS)


def test_predictions_honestly_mark_late_recording():
    data = load_predictions(PREDICTIONS)
    late = {k for k, v in data["conditions"].items() if v["recorded_after_runs"]}
    assert late == {"E1", "E2"}


def test_preregister_never_rewrites_an_entry(tmp_path):
    first, added = preregister(PLAN[:3], CONFIGS, None, set(), now="2026-01-01T00:00:00+00:00")
    assert added == ["E1", "E2", "E3"]
    snapshot = json.dumps(first, sort_keys=True)
    tampered = json.loads(snapshot)
    second, added2 = preregister(PLAN[:5], CONFIGS, tampered, {"E4"}, now="2027-01-01T00:00:00+00:00")
    assert added2 == ["E4", "E5a"]
    for k in ("E1", "E2", "E3"):
        assert second["conditions"][k] == json.loads(snapshot)["conditions"][k]
    assert second["conditions"]["E4"]["recorded_after_runs"] is True
    assert second["conditions"]["E5a"]["recorded_after_runs"] is False
    with pytest.raises(ValueError):
        preregister(PLAN, CONFIGS, {"schema": "other"}, set())


# ---------------------------------------------------------------- matrix

def test_matrix_with_real_evidence():
    m = matrix(real_bundles(), PLAN, CONFIGS, load_predictions(PREDICTIONS))
    c = {x["id"]: x for x in m["conditions"]}
    assert c["E1"]["status"] == c["E2"]["status"] == "complete"
    assert all(c[i]["status"] == "not_run" and not c[i]["runs"] for i in c if i not in ("E1", "E2"))
    deps = ["cg_alert", "cg_display", "cg_processor", "cg_sensor"]
    e2 = {x["component"]: x for x in c["E2"]["components"]}
    for d in deps:
        assert e2[d]["observed"] == {"restarted": 3} and e2[d]["repeatable"] is True
        assert e2[d]["classification"] == {"1": "unexpected", "2": "conditional_observed"}
        assert e2[d]["preregistered"] == {"1": "unaffected", "2": "possible"}
    e1 = {x["component"]: x for x in c["E1"]["components"]}
    assert all(e1[d]["observed"] == {"not_restarted": 3} for d in deps)
    assert c["E2"]["recovery_ms"]["n"] == 3 and c["E2"]["recovery_ms"]["min"] > c["E1"]["recovery_ms"]["max"]
    assert c["E3"]["recovery_ms"] is None and c["E3"]["timeline"] is None
    cmp = {(k["a"], k["b"]): k for k in m["comparisons"]}
    assert cmp[("E1", "E2")]["available"] and cmp[("E1", "E2")]["differences"] == 4
    assert not cmp[("E1", "E3")]["available"] and cmp[("E1", "E3")]["missing"] == ["E3"]
    assert m["unplanned_runs"] == []


def test_matrix_without_evidence_reports_nothing_observed():
    m = matrix([], PLAN, CONFIGS, load_predictions(PREDICTIONS))
    assert m["summary"]["runs"] == 0
    for c in m["conditions"]:
        assert c["status"] == "not_run" and c["recovery_ms"] is None
        assert all(x["observed"] == {} and x["classification"]["2"] == "not_run" for x in c["components"])
    assert not any(k["available"] for k in m["comparisons"])


def _fake(tmp_path, exp_id, config, op, s, behaviour, runtime=True):
    xml = (CONFIGS / config).read_text()
    d = write_synthetic_raw(tmp_path / exp_id, xml, config, "cg_hub", behaviour, op, s, experiment_id=exp_id)
    b = import_raw(d)
    # Test-only relabelling so the matrix logic can be exercised; real bundles come from the target only.
    return b.model_copy(update={"provenance": "runtime"}) if runtime else b


def test_matrix_classifies_mixed_chain_and_comparisons(tmp_path):
    restart_all = {c: "restart" for c in ("cg_hub", "cg_sess_a", "cg_sess_b", "cg_sess_stl", "cg_stl_a", "cg_stl_sess")}
    stop_some = {"cg_hub": "stop", "cg_sess_a": "stop", "cg_sess_b": "stop"}
    bs = [_fake(tmp_path, f"E5b-r{i}-T", "mixed.xml", "restart", True, restart_all) for i in (1, 2, 3)]
    bs += [_fake(tmp_path, f"E6d-r{i}-T", "mixed.xml", "stop", True, stop_some) for i in (1, 2)]
    m = matrix(bs, PLAN, CONFIGS, load_predictions(PREDICTIONS))
    c = {x["id"]: x for x in m["conditions"]}
    assert c["E5b"]["status"] == "complete" and c["E6d"]["status"] == "partial"
    e5b = {x["component"]: x for x in c["E5b"]["components"]}
    assert e5b["cg_control"]["classification"]["2"] == "confirmed"
    assert e5b["cg_stl_sess"]["classification"] == {"1": "unexpected", "2": "conditional_observed"}
    assert e5b["cg_sess_b"]["classification"]["2"] == "confirmed"
    e6d = {x["component"]: x for x in c["E6d"]["components"]}
    assert e6d["cg_stl_a"]["classification"]["2"] == "confirmed"           # predicted unaffected, kept running
    cmp = {(k["a"], k["b"]): k for k in m["comparisons"]}[("E5b", "E6d")]
    assert cmp["available"] and cmp["differences"] == 3                       # the stateless chain differs
    # The fixture writes no READY lines, so recovery time is unknown and must not be invented; stop never has one.
    assert c["E5b"]["recovery_ms"] is None and c["E6d"]["recovery_ms"] is None


def test_matrix_ignores_synthetic_and_flags_unplanned(tmp_path):
    syn = _fake(tmp_path, "E5a-r1-T", "mixed.xml", "restart", False, {"cg_hub": "restart"}, runtime=False)
    wrong = _fake(tmp_path, "E5a-r2-T", "mixed.xml", "stop", False, {"cg_hub": "stop"})
    m = matrix([syn, wrong], PLAN, CONFIGS, None)
    c = {x["id"]: x for x in m["conditions"]}
    assert c["E5a"]["status"] == "not_run"
    assert m["unplanned_runs"] == ["E5a-r2-T"]
    assert c["E5a"]["preregistered"] is None


def test_importer_maps_first_column_component_names():
    """Re-importing the untouched raw E1/E2 output gives the same component mapping as the stored bundles."""
    for p in EVIDENCE:
        stored = load_bundle(p.read_text(encoding="utf-8"))
        again = import_raw(ROOT / "evidence" / "raw" / stored.experiment_id)
        assert [(e.component, e.pid) for s in again.samples for e in s.entries] == \
               [(e.component, e.pid) for s in stored.samples for e in s.entries]
        assert again.config_sha256 == stored.config_sha256 and again.raw_files == stored.raw_files


def test_experiments_api():
    client = TestClient(create_app(Store(":memory:")))
    empty = client.get("/api/experiments").json()
    assert empty["summary"]["runs"] == 0 and empty["summary"]["preregistered"] == len(PLAN)
    for p in EVIDENCE:
        assert client.post("/api/evidence", content=p.read_bytes(),
                           headers={"Content-Type": "application/json"}).status_code == 201
    full = client.get("/api/experiments").json()
    assert full["summary"]["runs"] == 6 and full["summary"]["conditions_run"] == 2


def test_cli_matrix_and_preregister(tmp_path, capsys):
    from changeguard.cli import main

    out = tmp_path / "p.json"
    assert main(["experiments", "preregister", "-o", str(out)]) == 0
    first = out.read_text()
    assert main(["experiments", "preregister", "-o", str(out)]) == 0
    assert out.read_text() == first, "a second run must not rewrite recorded predictions"
    assert main(["experiments", "matrix"]) == 0
    assert "E3    not_run" in capsys.readouterr().out
