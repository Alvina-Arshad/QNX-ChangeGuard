"""Evidence import and prediction validation. All bundles here are SYNTHETIC (generated), never QNX output."""

import json

import pytest

from changeguard.evidence import EvidenceError, dump_bundle, import_raw, load_bundle
from changeguard.synthetic import write_synthetic_raw
from changeguard.uncertainty import QUESTIONS, explorer, question_status
from changeguard.validation import validate

from conftest import CONFIGS

BASE_XML = (CONFIGS / "baseline.xml").read_text()
PROBE_XML = (CONFIGS / "probe-default-state.xml").read_text()


def bundle_for(tmp_path, behaviour, target="cg_logger", s=False, xml=BASE_XML, name="baseline.xml", op="restart",
               post="stable", runtime=False):
    d = write_synthetic_raw(tmp_path / "raw", xml, name, target, behaviour, op, s, post)
    if runtime:  # simulate a runtime bundle for aggregation tests by dropping the synthetic marker
        raw = d / "raw.tsv"
        raw.write_text(raw.read_text().replace("META\tsynthetic\t1\n", ""))
    return import_raw(d)


def test_import_marks_synthetic_and_parses(tmp_path):
    b = bundle_for(tmp_path, {"cg_logger": "restart"})
    assert b.provenance == "synthetic"
    assert b.command == 'slmctl "restart cg_logger"'
    assert b.config_sha256 and "config.xml" in b.raw_files
    pre = {e.component: e.pid for e in b.snapshot("pre-active")}
    assert set(pre) == {"cg_alert", "cg_display", "cg_logger", "cg_processor", "cg_sensor"}
    assert any(e.event == "STOP" and e.component == "cg_logger" for e in b.service_events)


def test_bundle_roundtrip_and_tamper_detection(tmp_path):
    b = bundle_for(tmp_path, {"cg_logger": "restart"})
    text = dump_bundle(b)
    again = load_bundle(text)
    assert again.fingerprint == b.fingerprint
    obj = json.loads(text)
    obj["config_xml"] = obj["config_xml"].replace("cg_alert", "cg_alarm")
    with pytest.raises(EvidenceError, match="does not match"):
        load_bundle(json.dumps(obj))
    with pytest.raises(EvidenceError):
        load_bundle('{"schema": "other"}')
    with pytest.raises(EvidenceError):
        load_bundle("not json")


def test_import_rejects_non_result_dirs(tmp_path):
    with pytest.raises(EvidenceError, match="raw.tsv"):
        import_raw(tmp_path)
    (tmp_path / "raw.tsv").write_text("META\tschema\tother\n")
    (tmp_path / "config.xml").write_text(BASE_XML)
    with pytest.raises(EvidenceError, match="schema"):
        import_raw(tmp_path)


def test_stateless_not_propagating(tmp_path):
    """Plain restart of cg_logger where only the logger restarts: resolves Q-STATELESS-NO-S as 'does not propagate'."""
    v = validate(bundle_for(tmp_path, {"cg_logger": "restart"}))
    verdicts = {c.component: c.verdict for c in v.components}
    assert verdicts["cg_logger"] == "confirmed"
    assert verdicts["cg_sensor"] == verdicts["cg_processor"] == verdicts["cg_alert"] == "resolved_unaffected"
    q = next(q for q in v.questions if q.question_id == "Q-STATELESS-NO-S")
    # cg_display reaches the logger through two stateless edges but only one question id -> counted
    assert q.status == "observed_does_not_propagate"
    assert "only" in q.detail
    assert v.status == "consistent"


def test_stateless_propagating(tmp_path):
    beh = {n: "restart" for n in ("cg_logger", "cg_sensor", "cg_processor", "cg_alert", "cg_display")}
    v = validate(bundle_for(tmp_path, beh))
    q = next(q for q in v.questions if q.question_id == "Q-STATELESS-NO-S")
    assert q.status == "observed_propagates"


def test_contradictory_question(tmp_path):
    v = validate(bundle_for(tmp_path, {"cg_logger": "restart", "cg_sensor": "restart"}))
    q = next(q for q in v.questions if q.question_id == "Q-STATELESS-NO-S")
    assert q.status == "contradictory"


def test_missed_and_unexpected(tmp_path):
    # restart -s cg_sensor: processor and alert are certain; logger unaffected
    v = validate(bundle_for(tmp_path, {"cg_sensor": "restart", "cg_processor": "keep", "cg_alert": "restart",
                                      "cg_logger": "restart"}, target="cg_sensor", s=True))
    verdicts = {c.component: c.verdict for c in v.components}
    assert verdicts["cg_processor"] == "missed"
    assert verdicts["cg_logger"] == "unexpected"
    assert verdicts["cg_alert"] == "confirmed"
    assert v.status == "discrepancies"
    assert v.target_prerequisites == ["cg_logger"]


def test_inconclusive_and_missing(tmp_path):
    v = validate(bundle_for(tmp_path, {"cg_logger": "restart", "cg_sensor": "disagree", "cg_display": "absent"},
                            s=True))
    verdicts = {c.component: c.verdict for c in v.components}
    assert verdicts["cg_sensor"] == "inconclusive"
    assert verdicts["cg_display"] == "missing_observation"
    sensor = next(c for c in v.components if c.component == "cg_sensor")
    assert any("disagree" in b for b in sensor.observation.basis)
    assert v.status == "inconclusive"


def test_unstable_post_phase_is_inconclusive(tmp_path):
    v = validate(bundle_for(tmp_path, {"cg_logger": "restart"}, s=True, post="timeout"))
    assert v.status == "inconclusive" and v.stability["post"] == "timeout"


def test_default_state_probe(tmp_path):
    v = validate(bundle_for(tmp_path, {"cg_processor": "restart", "cg_alert": "restart", "cg_display": "restart"},
                            target="cg_processor", s=True, xml=PROBE_XML, name="probe-default-state.xml"))
    q = next(q for q in v.questions if q.question_id == "Q-DEFAULT-STATE")
    assert q.status == "observed_propagates" and q.supporting == ["cg_display"]


def test_stop_operation(tmp_path):
    v = validate(bundle_for(tmp_path, {"cg_processor": "stop", "cg_alert": "stop"}, target="cg_processor", s=True,
                            op="stop"))
    verdicts = {c.component: c.verdict for c in v.components}
    assert verdicts["cg_processor"] == "confirmed" and verdicts["cg_alert"] == "confirmed"
    assert verdicts["cg_sensor"] == "confirmed"


def test_question_status_ignores_synthetic(tmp_path):
    v = validate(bundle_for(tmp_path, {"cg_logger": "restart"}))
    qs = question_status([v], [])
    assert all(q.status == "unresolved" for q in qs)
    assert {q.question.id for q in qs} == set(QUESTIONS)


def test_question_status_runtime_scoped(tmp_path):
    v = validate(bundle_for(tmp_path, {"cg_logger": "restart"}, runtime=True))
    assert v.provenance == "runtime"
    qs = {q.question.id: q for q in question_status([v], [{"provenance": "runtime", "experiment_id": "x",
                                                           "config_sha256": v.config_sha256, "slm_start": "ok",
                                                           "operation_exit": 0, "command": v.command}])}
    assert qs["Q-STATELESS-NO-S"].status == "observed"
    assert "tested configuration" in qs["Q-STATELESS-NO-S"].summary
    assert qs["Q-ISOLATED-INSTANCE"].status == "observed"
    assert qs["Q-PREFIX"].status == "unresolved"


def test_explorer_sections(tmp_path, baseline):
    ex = explorer(baseline, [], [])
    assert ex["runtime_experiments"] == 0
    assert len(ex["documented"]) >= 10
    assert any(r["target"] == "cg_logger" and "Q-STATELESS-NO-S" in r["question_ids"] for r in ex["conditional"])
    assert len(ex["unresolved"]) == len(QUESTIONS)
