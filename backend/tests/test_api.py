import json

import pytest
from fastapi.testclient import TestClient

from changeguard.api.app import ROOT, create_app
from changeguard.evidence import dump_bundle, import_raw
from changeguard.store import Store
from changeguard.synthetic import write_synthetic_raw

from conftest import CONFIGS


@pytest.fixture
def client():
    return TestClient(create_app(Store(":memory:")))


@pytest.fixture
def demo(client):
    r = client.post("/api/demo/load")
    assert r.status_code == 200
    d = r.json()
    return d["baseline"]["sha256"], d["updated"]["sha256"]


def test_health_and_meta(client):
    h = client.get("/api/health").json()
    assert h["status"] == "ok" and h["runtime_experiments"] == 0 and h["remote_execution"] is False
    assert h["llm"]["available"] is False
    assert len(client.get("/api/references").json()["facts"]) >= 10
    assert {c["id"] for c in client.get("/api/checks").json()["checks"]} >= {"invalid", "impact-increase"}
    assert client.get("/api/openapi.json").status_code == 200


def test_upload_and_errors(client):
    r = client.post("/api/configs", json={"name": "x.xml", "content": "<SLM:system><SLM:component name='a'>"
                                                                      "<SLM:command>/a</SLM:command></SLM:component></SLM:system>"})
    assert r.status_code == 201 and r.json()["valid"]
    sha = r.json()["sha256"]
    assert client.get(f"/api/configs/{sha}").json()["model"]["components"]["a"]["command"] == "/a"
    r = client.get("/api/configs/nope")
    assert r.status_code == 404 and r.json()["error"]["code"] == "CONFIG_NOT_FOUND"
    bad = client.post("/api/configs", json={"name": "b.xml", "content": "<SLM:system>"}).json()
    assert not bad["parsed"]
    r = client.get(f"/api/configs/{bad['sha256']}/graph")
    assert r.status_code == 422 and r.json()["error"]["code"] == "CONFIG_UNPARSABLE"
    assert client.post("/api/configs", json={"name": "", "content": "x"}).status_code == 422


def test_analyze_history_textdiff(client, demo):
    b, u = demo
    r = client.post("/api/analyze", json={"baseline": b, "updated": u})
    data = r.json()
    assert r.status_code == 200 and data["passed"] is False
    assert len(data["diff"]["changes"]) == 5
    assert client.post("/api/analyze", json={"baseline": b, "updated": u, "fail_on": ["zzz"]}).status_code == 422
    client.post("/api/analyze", json={"baseline": b, "updated": u})  # identical review: not a new entry
    hist = client.get("/api/history").json()
    assert len(hist) == 1 and hist[0]["summary"]["impact_increases"] == 4
    client.post("/api/analyze", json={"baseline": b, "updated": u, "ignore_stateless": True})
    assert len(client.get("/api/history").json()) == 2
    rows = client.get("/api/diff/text", params={"baseline": b, "updated": u}).json()["rows"]
    assert any(r["kind"] == "replace" and "cg_sensor -r 20" in (r["right"] or "") for r in rows)


def test_impact_compare_graph(client, demo):
    b, u = demo
    p = client.post("/api/impact", json={"config": b, "target": "cg_logger"}).json()
    assert p["possible"] == ["cg_alert", "cg_display", "cg_processor", "cg_sensor"]
    assert client.post("/api/impact", json={"config": b, "target": "zz"}).status_code == 404
    c = client.post("/api/impact/compare", json={"baseline": b, "updated": u, "target": "cg_logger",
                                                 "ignore_stateless": True}).json()
    assert {d["name"]: d["category"] for d in c["deltas"]}["cg_alert"] == "escalated"  # model v2
    c = client.post("/api/impact/compare", json={"baseline": b, "updated": u, "target": "cg_logger",
                                                 "ignore_stateless": True, "model": "1"}).json()
    assert {d["name"]: d["category"] for d in c["deltas"]}["cg_alert"] == "newly_affected"  # original model
    g = client.get(f"/api/configs/{u}/graph").json()
    assert len(g["nodes"]) == 5 and g["acyclic"]


def test_whatif_does_not_modify_original(client, demo):
    b, _ = demo
    before = client.get(f"/api/configs/{b}").json()["content"]
    r = client.post("/api/whatif", json={"config": b, "target": "cg_logger", "ignore_stateless": True,
                                         "modifications": [{"op": "set_state", "component": "cg_sensor",
                                                            "target": "cg_logger", "state": "session"}]})
    data = r.json()
    assert r.status_code == 200 and data["provenance"] == "hypothetical"
    assert data["original"]["certain"] == []
    assert data["hypothetical"]["certain"] == ["cg_alert", "cg_processor", "cg_sensor"]
    assert client.get(f"/api/configs/{b}").json()["content"] == before
    cyc = client.post("/api/whatif", json={"config": b, "target": "cg_logger", "modifications": [
        {"op": "add_dependency", "component": "cg_logger", "target": "cg_display", "state": "session"}]}).json()
    assert cyc["cycles"]
    bad = client.post("/api/whatif", json={"config": b, "target": "cg_logger", "modifications": [
        {"op": "remove_dependency", "component": "cg_logger", "target": "cg_sensor"}]})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "INVALID_MODIFICATION"


def _bundle_json(tmp_path, runtime: bool) -> str:
    d = write_synthetic_raw(tmp_path / "raw", (CONFIGS / "baseline.xml").read_text(), "baseline.xml", "cg_logger",
                            {"cg_logger": "restart"})
    if runtime:  # test-only: emulate a runtime bundle to exercise storage paths
        raw = d / "raw.tsv"
        raw.write_text(raw.read_text().replace("META\tsynthetic\t1\n", ""))
    return dump_bundle(import_raw(d))


def test_evidence_rejects_synthetic_and_invalid(client, tmp_path):
    r = client.post("/api/evidence", content=_bundle_json(tmp_path, runtime=False))
    assert r.status_code == 422 and r.json()["error"]["code"] == "NOT_RUNTIME_EVIDENCE"
    r = client.post("/api/evidence", content=b"{}")
    assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_BUNDLE"
    assert client.get("/api/evidence").json() == []


def test_evidence_lifecycle(client, tmp_path):
    r = client.post("/api/evidence", content=_bundle_json(tmp_path, runtime=True))
    assert r.status_code == 201
    fp = r.json()["fingerprint"]
    lst = client.get("/api/evidence").json()
    assert lst[0]["status"] == "consistent"
    detail = client.get(f"/api/evidence/{fp}").json()
    assert detail["validation"]["counts"]["resolved_unaffected"] == 4
    unc = client.get("/api/uncertainty").json()
    assert unc["runtime_experiments"] == 1
    assert any(q["question"]["id"] == "Q-STATELESS-NO-S" for q in unc["observed"])
    assert client.delete(f"/api/evidence/{fp}").status_code == 204
    assert client.delete(f"/api/evidence/{fp}").status_code == 404


def test_uncertainty_pending(client, demo):
    b, _ = demo
    u = client.get("/api/uncertainty", params={"config": b}).json()
    assert u["runtime_experiments"] == 0 and len(u["unresolved"]) == 8 and u["conditional"]  # 6 + Q-STATELESS-WITH-S, Q-STATELESS-STOP-S


def test_assistant(client, demo):
    b, u = demo
    a = client.post("/api/assistant", json={"question": "Why is cg_display affected when cg_logger restarts?",
                                            "baseline": b, "updated": u}).json()
    assert a["mode"] == "deterministic" and a["intent"] == "impact"
    assert "certainly affected" in a["markdown"] and any(c["kind"] == "doc" for c in a["citations"])
    r = client.post("/api/assistant", json={"question": "Do the runtime observations match?", "baseline": b,
                                            "updated": u}).json()
    assert "Runtime validation pending" in r["markdown"]
    g = client.post("/api/assistant", json={"question": "Which changes are significant?", "baseline": b,
                                            "updated": u, "generative": True, "consent": True}).json()
    assert g["mode"] == "deterministic" and "generative_error" in g


def test_testlab(client):
    lst = client.get("/api/testlab").json()
    assert len([s for s in lst if s["kind"] == "configuration"]) == 11
    assert {s["industry"] for s in lst if s.get("industry")} == {
        "Medical equipment", "Automotive software", "Industrial robotics"}
    assert len([s for s in lst if s["kind"] == "validation"]) == 3
    for s in lst:
        res = client.post(f"/api/testlab/{s['id']}/run").json()
        assert res["passed"], (s["id"], res["expectations"])
        assert res["provenance"] == "synthetic"
    # The client normalises ".." away, so this request never reaches the test lab.
    assert client.post("/api/testlab/../../etc/run").status_code in (404, 405)
    assert client.post("/api/testlab/..%2F..%2Fetc/run").status_code == 404
    assert client.post("/api/testlab/nope/run").status_code == 404
    assert client.delete("/api/does-not-exist").json()["error"]["code"] == "NOT_FOUND"


def test_testlab_load_pair_is_analysable(client):
    pair = client.post("/api/testlab/10-automotive-mixed-criticality/load").json()
    a = client.post("/api/analyze", json={"baseline": pair["baseline"]["sha256"], "updated": pair["updated"]["sha256"],
                                          "record": False}).json()
    gates = {c["id"]: c for c in a["checks"]}
    assert gates["impact-increase"]["triggered"] and gates["impact-increase"]["enforced"]
    assert client.post("/api/testlab/..%2F..%2Fqnx/load").status_code == 404
    assert client.post("/api/testlab/nope/load").status_code == 404
    # Validation self-tests have no configuration pair to load.
    assert client.post("/api/testlab/V1-stateless-not-propagating/load").status_code == 404


def test_report(client, demo):
    b, u = demo
    r = client.get("/api/report", params={"baseline": b, "updated": u, "format": "md", "target": "cg_logger"})
    assert r.status_code == 200 and "Runtime validation pending" in r.text and "## References" in r.text
    h = client.get("/api/report", params={"baseline": b, "updated": u})
    assert h.headers["content-type"].startswith("text/html") and "<table>" in h.text
    assert "&lt;" not in h.text or "<script" not in h.text


@pytest.mark.skipif(not (ROOT / "frontend" / "dist" / "index.html").is_file(), reason="frontend not built")
def test_built_ui_is_served(client):
    assert client.get("/favicon.svg").headers["content-type"].startswith("image/svg")
    page = client.get("/evidence")  # client-side route
    assert page.status_code == 200 and "<div id=\"root\">" in page.text
    leak = client.get("/..%2F..%2Fbackend%2Fpyproject.toml")
    assert "[project]" not in leak.text


def test_rejects_foreign_host_header(client):
    """DNS-rebinding guard: only loopback host names may talk to the local API."""
    assert client.get("/api/health", headers={"host": "evil.example"}).status_code == 400
    assert client.get("/api/health", headers={"host": "127.0.0.1:8000"}).status_code == 200
    assert client.get("/api/health", headers={"host": "localhost:5173"}).status_code == 200


def test_rejects_oversized_bodies(client):
    from changeguard.api.app import MAX_BODY_BYTES

    r = client.post("/api/configs", content=b"x" * (MAX_BODY_BYTES + 1), headers={"content-type": "application/json"})
    assert r.status_code == 413 and r.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_upload_of_entity_bomb_is_reported_not_expanded(client):
    bomb = ('<?xml version="1.0"?><!DOCTYPE SLM:system [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;">]>'
            '<SLM:system><SLM:component name="&b;"><SLM:command>/x</SLM:command></SLM:component></SLM:system>')
    r = client.post("/api/configs", json={"name": "bomb.xml", "content": bomb}).json()
    assert r["valid"] is False and r["components"] == 0
