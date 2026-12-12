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
    assert ids == ["E1", "E2", "E3", "E4", "E5a", "E5b", "E6a", "E6b", "E6c", "E6d", "E7", "E8", "E9a", "E9b", "E9c", "E9d"]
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
        assert set(e["models"]) == set(e["model_versions"]) <= set(MODEL_VERSIONS)


def test_holdout_predictions_were_frozen_with_v3_before_any_run():
    data = load_predictions(PREDICTIONS)
    v3 = MODEL_VERSIONS["3"]
    for cid in v3.holdout:
        e = data["conditions"][cid]
        assert e["role"] == "holdout" and e["recorded_after_runs"] is False
        assert "3" in e["model_versions"] and e["config"] == "holdout.xml"
        assert e["observed_rule"]["id"] == "R1"
    # The holdout configuration played no part in deriving v3.
    derived_configs = {data["conditions"][c]["config"] for c in v3.derived_from}
    assert "holdout.xml" not in derived_configs
    assert not list((ROOT / "evidence").glob("E9*-r*.json")) or all(
        data["conditions"][c]["recorded_at"] < "2026-12-12T15" for c in v3.holdout)
    e9d = data["conditions"]["E9d"]["models"]
    assert e9d["2"]["unaffected"] == ["cg_rb_gripper", "cg_rb_telemetry", "cg_rb_vision"]
    assert e9d["3"]["possible"] == ["cg_rb_gripper", "cg_rb_vision"] and e9d["3"]["unaffected"] == ["cg_rb_telemetry"]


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

# Real QNX 8.0 observations (3 runs each, Toolkit VirtualBox target). These lock the recorded evidence: if a bundle
# or the observation logic changes, these fail. "affected" = restarted (restart) or stopped (stop).
OBSERVED = {
    "E1": {"cg_logger": 1, "cg_sensor": 0, "cg_processor": 0, "cg_alert": 0, "cg_display": 0},
    "E2": {"cg_logger": 1, "cg_sensor": 1, "cg_processor": 1, "cg_alert": 1, "cg_display": 1},
    "E3": {"cg_logger": 1, "cg_sensor": 0, "cg_processor": 0, "cg_alert": 1, "cg_display": 1},
    "E4": {"cg_logger": 1, "cg_sensor": 1, "cg_processor": 1, "cg_alert": 1, "cg_display": 1},
    "E5a": {"cg_hub": 1, "cg_sess_a": 1, "cg_sess_b": 1, "cg_sess_stl": 0, "cg_stl_a": 0, "cg_stl_sess": 0, "cg_control": 0},
    "E5b": {"cg_hub": 1, "cg_sess_a": 1, "cg_sess_b": 1, "cg_sess_stl": 1, "cg_stl_a": 1, "cg_stl_sess": 1, "cg_control": 0},
    "E6a": {"cg_logger": 1, "cg_sensor": 0, "cg_processor": 0, "cg_alert": 0, "cg_display": 0},
    "E6b": {"cg_logger": 1, "cg_sensor": 1, "cg_processor": 1, "cg_alert": 1, "cg_display": 1},
    "E6c": {"cg_hub": 1, "cg_sess_a": 1, "cg_sess_b": 1, "cg_sess_stl": 0, "cg_stl_a": 0, "cg_stl_sess": 0, "cg_control": 0},
    "E6d": {"cg_hub": 1, "cg_sess_a": 1, "cg_sess_b": 1, "cg_sess_stl": 1, "cg_stl_a": 1, "cg_stl_sess": 1, "cg_control": 0},
}
# Holdout (holdout.xml, predictions frozen before the runs): vision and gripper go down only with -s.
_RB = {"cg_rb_bus": 1, "cg_rb_motion": 1, "cg_rb_safety": 1, "cg_rb_planner": 1, "cg_rb_hmi": 1, "cg_rb_telemetry": 0}
HOLDOUT = {
    "E9a": {**_RB, "cg_rb_vision": 0, "cg_rb_gripper": 0},
    "E9b": {**_RB, "cg_rb_vision": 1, "cg_rb_gripper": 1},
    "E9c": {**_RB, "cg_rb_vision": 0, "cg_rb_gripper": 0},
    "E9d": {**_RB, "cg_rb_vision": 1, "cg_rb_gripper": 1},
}
ALL_RUN = {**OBSERVED, **HOLDOUT}


def test_real_evidence_matrix_e1_to_e6():
    m = matrix(real_bundles(), PLAN, CONFIGS, load_predictions(PREDICTIONS))
    c = {x["id"]: x for x in m["conditions"]}
    assert {k: m["summary"][k] for k in ("conditions_run", "runs", "configurations")} == \
        {"conditions_run": 14, "runs": 42, "configurations": 4}
    assert m["summary"]["holdout_runs"] == 12
    assert m["summary"]["conditions"] == m["summary"]["preregistered"] == len(PLAN)
    assert m["unplanned_runs"] == []
    for cid, expect in ALL_RUN.items():
        cond = c[cid]
        assert cond["status"] == "complete" and len(cond["runs"]) == 3, cid
        assert all(r["exit_code"] == 0 and r["stability"] == {"pre": "stable", "post": "stable"} for r in cond["runs"])
        assert all(r["config_matches_plan"] for r in cond["runs"]) and cond["preregistered_matches_config"]
        affected = "stopped" if cond["operation"] == "stop" else "restarted"
        for x in cond["components"]:
            want = affected if expect[x["component"]] else "not_restarted"
            assert x["observed"] == {want: 3} and x["repeatable"], (cid, x["component"], x["observed"])
    assert {k for k in c if c[k]["preregistered"]["recorded_after_runs"]} == {"E1", "E2"}
    assert c["E7"]["status"] == c["E8"]["status"] == "not_run"
    # E3-E6 ran with the pushed revision that recorded their predictions.
    assert {r["environment"]["changeguard_rev"] for i in OBSERVED if i not in ("E1", "E2") for r in c[i]["runs"]} == {"d8dcf33ed340"}
    # The holdout ran with the pushed revision that already contained the frozen predictions.
    assert {r["environment"]["changeguard_rev"] for i in HOLDOUT for r in c[i]["runs"]} == {"5aba13507707"}


def test_hypotheses_against_real_evidence():
    """H1 session propagates, H2 no stateless propagation without -s, H3 restart -s and H5 stop -s stop stateless
    dependents, H6 the independent control is never touched, and stop matches restart in which components go down."""
    m = matrix(real_bundles(), PLAN, CONFIGS, load_predictions(PREDICTIONS))
    c = {x["id"]: x for x in m["conditions"]}
    for cid in ALL_RUN:
        for x in c[cid]["components"]:
            if x["predicted"]["2"] == "certain":                      # session-only paths
                assert x["classification"]["2"] == "confirmed"
            if x["component"] in ("cg_control", "cg_rb_telemetry"):
                assert x["observed"] == {"not_restarted": 3}
    cmp = {(k["a"], k["b"]): k for k in m["comparisons"]}
    assert all(k["available"] for k in m["comparisons"] if not k["a"].startswith("E9"))
    for pair in [("E1", "E6a"), ("E2", "E6b"), ("E5a", "E6c"), ("E5b", "E6d"), ("E2", "E4")]:
        assert cmp[pair]["differences"] == 0, pair
    assert cmp[("E1", "E2")]["differences"] == 4 and cmp[("E3", "E4")]["differences"] == 2
    assert cmp[("E5a", "E5b")]["differences"] == 3 and cmp[("E1", "E3")]["differences"] == 2
    assert cmp[("E9a", "E9b")]["differences"] == 2 and cmp[("E9a", "E9c")]["differences"] == 0
    assert cmp[("E9b", "E9d")]["differences"] == 0
    # Model verdicts: v2 explains every restart condition; stop -s contradicts v2 (H5 held), v1 fails wherever -s was used.
    for cid in ALL_RUN:
        v1 = {r["status"]["1"] for r in c[cid]["runs"]}
        v2 = {r["status"]["2"] for r in c[cid]["runs"]}
        uses_s = c[cid]["ignore_stateless"]
        assert v1 == ({"discrepancies"} if uses_s else {"consistent"}), cid
        assert v2 == ({"discrepancies"} if cid in ("E6b", "E6d", "E9d") else {"consistent"}), cid
        assert {r["status"]["3"] for r in c[cid]["runs"]} == {"consistent"}, cid
    # Exact accuracy counts only exact predictions; v3 is never wrong on its own development evidence.
    dev = m["accuracy"]["development"]
    # Counted per component per run (174 component-runs in E1-E6d). v1 is wrong in every -s condition
    # (E2 12, E4 6, E5b 9, E6b 12, E6d 9), v2 only in stop -s (E6b 12, E6d 9), v3 in none - but v3 commits to fewer
    # exact predictions: being right more often by saying 'possible' more often is reported, not hidden.
    assert {m: (dev[m]["exact_correct"], dev[m]["exact_wrong"]) for m in ("1", "2", "3")} == \
        {"1": (78, 48), "2": (78, 21), "3": (78, 0)}
    assert dev["3"]["conditional_affected"] + dev["3"]["conditional_unaffected"] == 96
    # Holdout: v3 was frozen before these runs, so this is the only count that tests it.
    ho = m["accuracy"]["holdout"]
    assert {m: (ho[m]["exact_correct"], ho[m]["exact_wrong"]) for m in ("1", "2", "3")} == \
        {"1": (72, 12), "2": (72, 6), "3": (72, 0)}
    assert (ho["3"]["conditional_affected"], ho["3"]["conditional_unaffected"]) == (12, 12)
    assert ho["rule"] == {"correct": 96, "wrong": 0, "no_expectation": 0}
    assert dev["rule"]["wrong"] == 0 and dev["rule"]["no_expectation"] == 0


def test_findings_record_model_history():
    from changeguard.findings import findings

    f = {x["series"]: x for x in findings(real_bundles())["findings"]}
    assert set(f) == {"E2", "E4", "E5b", "E6b", "E6d", "E9b", "E9d"}
    assert {k for k in f if f[k]["role"] == "holdout"} == {"E9b", "E9d"}
    assert f["E9b"]["contradicted_models"] == ["1"] and f["E9d"]["contradicted_models"] == ["1", "2"]
    assert all("No model was changed" in f[k]["why_refined"] for k in ("E9b", "E9d"))
    assert all(f[k]["addressed_by_current_model"] for k in f)
    for k in ("E2", "E4", "E5b"):
        assert f[k]["explained_by"] == "2" and f[k]["contradicted_models"] == ["1"]
    for k in ("E6b", "E6d"):  # stop -s contradicted v2 as well, and was first explained by v3
        assert f[k]["explained_by"] == "3" and f[k]["contradicted_models"] == ["1", "2"]
        assert f[k]["revised_model"]["version"] == "3" and "v2 was contradicted as well" in f[k]["why_refined"]
        assert all(r["by_model"] == {"1": "discrepancies", "2": "discrepancies", "3": "consistent"}
                   for r in f[k]["runs"])
    assert "stopped" in f["E6d"]["title"]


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
    assert e5b["cg_stl_sess"]["classification"] == {"1": "unexpected", "2": "conditional_observed",
                                                    "3": "conditional_observed"}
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
    assert full["summary"]["runs"] == 42 and full["summary"]["conditions_run"] == 14


def test_cli_matrix_and_preregister(tmp_path, capsys):
    from changeguard.cli import main

    out = tmp_path / "p.json"
    assert main(["experiments", "preregister", "-o", str(out)]) == 0
    first = out.read_text()
    assert main(["experiments", "preregister", "-o", str(out)]) == 0
    assert out.read_text() == first, "a second run must not rewrite recorded predictions"
    assert main(["experiments", "matrix"]) == 0
    out = capsys.readouterr().out
    assert "E3    complete" in out and "E7    not_run" in out
