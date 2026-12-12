"""The opt-in hosted demo mode: real evidence preloaded, read-only evidence, no LLM, explicit bind rules."""
from fastapi.testclient import TestClient

from changeguard import llm
from changeguard.api.app import ROOT, create_app
from changeguard.cli import main
from changeguard.store import Store

N_BUNDLES = len(list((ROOT / "evidence").glob("*.json")))


def _client(monkeypatch, host="testserver"):
    monkeypatch.setenv("CHANGEGUARD_PUBLIC", "1")
    monkeypatch.setenv("CHANGEGUARD_LLM", "anthropic")
    return TestClient(create_app(Store(":memory:")), base_url=f"http://{host}")


def test_public_mode_preloads_real_evidence_and_reports_itself(monkeypatch):
    c = _client(monkeypatch)
    h = c.get("/api/health").json()
    assert h["public_demo"] is True
    assert h["runtime_experiments"] == N_BUNDLES == 42
    assert h["llm"]["available"] is False and h["llm"]["enabled_by_operator"] is False
    assert {e["provenance"] for e in c.get("/api/evidence").json()} == {"runtime"}
    assert c.get("/api/experiments").json()["summary"]["runs"] == 42


def test_public_mode_rejects_evidence_changes(monkeypatch):
    c = _client(monkeypatch)
    raw = sorted((ROOT / "evidence").glob("*.json"))[0].read_bytes()
    r = c.post("/api/evidence", content=raw, headers={"content-type": "application/json"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "READ_ONLY_DEMO"
    fp = c.get("/api/evidence").json()[0]["fingerprint"]
    assert c.delete(f"/api/evidence/{fp}").status_code == 403
    assert len(c.get("/api/evidence").json()) == 42


def test_public_mode_still_analyses_uploads(monkeypatch):
    c = _client(monkeypatch)
    xml = (ROOT / "qnx" / "configs" / "baseline.xml").read_text()
    assert c.post("/api/configs", json={"name": "b.xml", "content": xml}).status_code == 201
    a = c.post("/api/assistant", json={"question": "What changed?", "generative": True, "consent": True})
    assert a.status_code == 200
    assert "not enabled" in a.json()["generative_error"]  # the deterministic answer is returned instead


def test_render_hostname_is_allowed_only_in_public_mode(monkeypatch):
    monkeypatch.setenv("RENDER_EXTERNAL_HOSTNAME", "cg.example.test")
    assert _client(monkeypatch, "cg.example.test").get("/api/health").status_code == 200
    monkeypatch.setenv("CHANGEGUARD_PUBLIC", "0")
    local = TestClient(create_app(Store(":memory:")), base_url="http://cg.example.test")
    assert local.get("/api/health").status_code == 400


def test_local_mode_unchanged(monkeypatch):
    monkeypatch.delenv("CHANGEGUARD_PUBLIC", raising=False)
    c = TestClient(create_app(Store(":memory:")))
    h = c.get("/api/health").json()
    assert h["public_demo"] is False and h["runtime_experiments"] == 0


def test_serve_refuses_non_loopback_without_public_mode(monkeypatch, capsys):
    monkeypatch.delenv("CHANGEGUARD_PUBLIC", raising=False)
    assert main(["serve", "--host", "0.0.0.0"]) == 2
    assert "public" in capsys.readouterr().err
    monkeypatch.setenv("CHANGEGUARD_PUBLIC", "1")
    monkeypatch.delenv("CHANGEGUARD_LLM", raising=False)
    assert llm.status()["available"] is False
