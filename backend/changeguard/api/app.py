"""ChangeGuard HTTP API (FastAPI). OpenAPI docs at /api/docs.

The API only analyses data. It exposes no endpoint that executes commands on a
host or a QNX target: runtime evidence enters through bundle import only.
Run locally:  uvicorn --factory changeguard.api.app:create_app --host 127.0.0.1 --port 8000
"""

from __future__ import annotations

import difflib
import json
import os
from pathlib import Path
from typing import Literal

from fastapi import Body, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field

from .. import __version__, llm
from ..analysis import ALL_CHECKS, DEFAULT_FAIL_ON, analyze_pair
from ..evidence import EvidenceError, load_bundle
from ..explain import SUGGESTIONS, Context, answer
from ..graph import find_cycles, graph_payload
from ..experiments import load_plan, load_predictions, matrix as experiment_matrix
from ..findings import findings as experimental_findings
from ..impact import CURRENT_MODEL, MODEL_VERSIONS, ModelId, compare, predict
from ..references import all_references
from ..report import build_sections, to_html, to_markdown
from ..slm.model import Dependency, SlmConfig
from ..store import Store
from ..testlab import list_scenarios, run as run_scenario
from ..uncertainty import QUESTIONS, explorer
from ..validation import ValidationResult, validate

ROOT = Path(os.environ.get("CHANGEGUARD_ROOT", Path(__file__).resolve().parents[3]))
CONFIGS = ROOT / "qnx" / "configs"
SCENARIOS = ROOT / "examples" / "scenarios"
EXPERIMENTS = ROOT / "qnx" / "experiments"
DEMO = {"baseline": "baseline.xml", "updated": "updated.xml", "probe": "probe-default-state.xml"}


MAX_BODY_BYTES = 16 * 1024 * 1024


class BodyLimitMiddleware:
    """Reject request bodies larger than max_bytes (by Content-Length, or while streaming) with 413."""

    def __init__(self, app, max_bytes: int):
        self.app, self.max_bytes = app, max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        length = dict(scope.get("headers") or []).get(b"content-length")
        if length is not None and (not length.isdigit() or int(length) > self.max_bytes):
            return await self._reject(send)
        seen = 0

        async def limited():
            nonlocal seen
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > self.max_bytes:
                    raise _TooLarge()
            return msg

        try:
            await self.app(scope, limited, send)
        except _TooLarge:
            await self._reject(send)

    @staticmethod
    async def _reject(send):
        body = json.dumps({"error": {"code": "PAYLOAD_TOO_LARGE",
                                     "message": f"Request body exceeds {MAX_BODY_BYTES} bytes"}}).encode()
        await send({"type": "http.response.start", "status": 413,
                    "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})


class _TooLarge(Exception):
    pass


def _err(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


# ------------------------------------------------------------------ request models

class ConfigUpload(BaseModel):
    name: str = Field(..., min_length=1, max_length=200, examples=["system.xml"])
    content: str = Field(..., max_length=2 * 1024 * 1024)


class AnalyzeRequest(BaseModel):
    baseline: str = Field(..., description="sha256 of a stored configuration")
    updated: str
    ignore_stateless: bool = False
    fail_on: list[str] = Field(default_factory=lambda: list(DEFAULT_FAIL_ON))
    record: bool = True


class ImpactRequest(BaseModel):
    config: str
    target: str
    operation: Literal["restart", "stop"] = "restart"
    ignore_stateless: bool = False
    model: ModelId = CURRENT_MODEL


class CompareRequest(BaseModel):
    baseline: str
    updated: str
    target: str
    operation: Literal["restart", "stop"] = "restart"
    ignore_stateless: bool = False
    model: ModelId = CURRENT_MODEL


class Modification(BaseModel):
    op: Literal["add_dependency", "remove_dependency", "set_state"]
    component: str
    target: str
    state: Literal["session", "stateless", "unspecified"] = "session"


class WhatIfRequest(ImpactRequest):
    modifications: list[Modification] = Field(default_factory=list, max_length=50)


class AssistantRequest(BaseModel):
    question: str = Field(..., max_length=1000)
    baseline: str | None = None
    updated: str | None = None
    config: str | None = None
    ignore_stateless: bool = False
    generative: bool = False
    consent: bool = False


# ------------------------------------------------------------------ app factory

def create_app(store: Store | None = None) -> FastAPI:
    db_path = os.environ.get("CHANGEGUARD_DB", str(ROOT / "backend" / ".data" / "changeguard.db"))
    st = store or Store(db_path)
    app = FastAPI(title="QNX ChangeGuard API", version=__version__,
                  description="Predict, validate and explain QNX SDP 8.0 SLM configuration changes. "
                              "Static analysis and runtime-evidence validation only; no command execution.",
                  docs_url="/api/docs", openapi_url="/api/openapi.json")
    app.state.store = st
    # Public demo mode (opt-in, for a hosted read-only demonstration): runtime evidence is preloaded from the
    # repository's evidence/ bundles and cannot be added or deleted by visitors; the optional LLM is forced off.
    public = os.environ.get("CHANGEGUARD_PUBLIC") == "1"
    app.state.public = public
    if public:
        _seed_evidence(st)
    # Local tool hardening: refuse Host headers other than loopback names (blocks DNS-rebinding pages
    # from reading the API) and cap request bodies before they are read into memory.
    allowed = [h.strip() for h in os.environ.get("CHANGEGUARD_ALLOWED_HOSTS", "").split(",") if h.strip()]
    if public and os.environ.get("RENDER_EXTERNAL_HOSTNAME"):
        allowed.append(os.environ["RENDER_EXTERNAL_HOSTNAME"])
    app.add_middleware(TrustedHostMiddleware,
                       allowed_hosts=["127.0.0.1", "localhost", "[::1]", "testserver", *allowed])
    app.add_middleware(BodyLimitMiddleware, max_bytes=MAX_BODY_BYTES)

    def cfg_or_404(sha: str) -> SlmConfig:
        cfg = st.get_config(sha)
        if cfg is None:
            raise _err(404, "CONFIG_NOT_FOUND", f"No stored configuration with sha256 {sha}")
        return cfg

    def require_parsed(cfg: SlmConfig) -> None:
        if not cfg.parsed:
            raise _err(422, "CONFIG_UNPARSABLE", f"{cfg.source} could not be parsed: "
                       + "; ".join(i.message for i in cfg.errors))

    def validations() -> tuple[list[ValidationResult], list[dict]]:
        vals, meta = [], []
        for b in st.all_evidence():
            try:
                vals.append(validate(b))
            except ValueError:
                continue
            ph = b.phase("slm_start")
            meta.append({"provenance": b.provenance, "experiment_id": b.experiment_id,
                         "config_sha256": b.config_sha256, "command": b.command,
                         "slm_start": ph.result if ph else None,
                         "operation_exit": b.operation_result.exit_code if b.operation_result else None})
        return vals, meta

    # -------------------------------------------------------------- meta
    @app.get("/api/health", tags=["meta"])
    def health():
        ev = st.list_evidence()
        return {"status": "ok", "version": __version__, "configs": len(st.list_configs()),
                "runtime_experiments": sum(e["provenance"] == "runtime" for e in ev), "llm": llm.status(),
                "demo_available": all((CONFIGS / f).exists() for f in DEMO.values()),
                "remote_execution": False, "public_demo": public}

    @app.get("/api/references", tags=["meta"])
    def references():
        return all_references()

    @app.get("/api/checks", tags=["ci"])
    def checks():
        return {"checks": [{"id": k, "description": v, "default": k in DEFAULT_FAIL_ON} for k, v in ALL_CHECKS.items()]}

    # -------------------------------------------------------------- configs
    @app.post("/api/configs", tags=["configs"], status_code=201)
    def upload_config(body: ConfigUpload):
        cfg = st.put_config(body.content.encode("utf-8"), body.name, "upload")
        return _cfg_summary(cfg)

    @app.post("/api/demo/load", tags=["configs"])
    def load_demo():
        out = {}
        for key, fname in DEMO.items():
            p = CONFIGS / fname
            if not p.exists():
                raise _err(500, "DEMO_MISSING", f"{p} not found")
            out[key] = _cfg_summary(st.put_config(p.read_bytes(), fname, "demo"))
        return out

    @app.get("/api/configs", tags=["configs"])
    def list_configs():
        return st.list_configs()

    @app.get("/api/configs/{sha}", tags=["configs"])
    def get_config(sha: str):
        cfg = cfg_or_404(sha)
        name, text = st.get_config_text(sha)
        return {**_cfg_summary(cfg), "content": text, "model": cfg.model_dump(mode="json")}

    @app.get("/api/configs/{sha}/graph", tags=["graph"])
    def get_graph(sha: str):
        cfg = cfg_or_404(sha)
        require_parsed(cfg)
        return graph_payload(cfg)

    @app.get("/api/diff/text", tags=["configs"])
    def text_diff(baseline: str = Query(...), updated: str = Query(...)):
        cfg_or_404(baseline), cfg_or_404(updated)
        a = st.get_config_text(baseline)[1].splitlines()
        b = st.get_config_text(updated)[1].splitlines()
        rows = []
        for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_opcodes():
            n = max(i2 - i1, j2 - j1)
            for k in range(n):
                li, rj = i1 + k, j1 + k
                rows.append({"kind": tag,
                             "left_no": li + 1 if li < i2 else None, "left": a[li] if li < i2 else None,
                             "right_no": rj + 1 if rj < j2 else None, "right": b[rj] if rj < j2 else None})
        return {"rows": rows}

    # -------------------------------------------------------------- analysis
    @app.post("/api/analyze", tags=["analysis"])
    def analyze(body: AnalyzeRequest):
        base, upd = cfg_or_404(body.baseline), cfg_or_404(body.updated)
        try:
            a = analyze_pair(base, upd, body.ignore_stateless, body.fail_on)
        except ValueError as exc:
            raise _err(422, "UNKNOWN_CHECK", str(exc)) from None
        if body.record:
            st.add_analysis(base, upd, body.ignore_stateless, body.fail_on, a.passed, {
                **a.diff.summary, "failed_checks": [c.id for c in a.checks if c.status == "fail"],
                "impact_increases": sum(r.increased for r in a.blast_radius)})
        return {**a.model_dump(mode="json"), "passed": a.passed}

    @app.get("/api/history", tags=["analysis"])
    def history(limit: int = Query(20, ge=1, le=200)):
        return st.list_analyses(limit)

    @app.post("/api/impact", tags=["impact"])
    def impact(body: ImpactRequest):
        cfg = cfg_or_404(body.config)
        require_parsed(cfg)
        if body.target not in cfg.components:
            raise _err(404, "COMPONENT_NOT_FOUND", f"{body.target} is not defined in {cfg.source}")
        return predict(cfg, body.target, body.operation, body.ignore_stateless, body.model).model_dump(mode="json")

    @app.post("/api/impact/compare", tags=["impact"])
    def impact_compare(body: CompareRequest):
        base, upd = cfg_or_404(body.baseline), cfg_or_404(body.updated)
        require_parsed(base), require_parsed(upd)
        try:
            return compare(base, upd, body.target, body.operation, body.ignore_stateless,
                           body.model).model_dump(mode="json")
        except KeyError as exc:
            raise _err(404, "COMPONENT_NOT_FOUND", str(exc)) from None

    @app.post("/api/whatif", tags=["impact"])
    def whatif(body: WhatIfRequest):
        """Apply hypothetical dependency edits to an in-memory COPY; the stored configuration is never modified."""
        orig = cfg_or_404(body.config)
        require_parsed(orig)
        hyp = orig.model_copy(deep=True)
        hyp.source = f"{orig.source} (hypothetical)"
        hyp.sha256 = "hypothetical"
        applied = []
        for m in body.modifications:
            comp = hyp.components.get(m.component)
            if comp is None or m.target not in hyp.components:
                raise _err(422, "INVALID_MODIFICATION", f"Unknown component in {m.model_dump()}")
            existing = next((d for d in comp.depends if d.target == m.target), None)
            if m.op == "add_dependency":
                if existing or m.component == m.target:
                    raise _err(422, "INVALID_MODIFICATION", f"{m.component} already depends on {m.target} or self")
                comp.depends.append(Dependency(target=m.target, state=m.state))
            elif m.op == "remove_dependency":
                if not existing:
                    raise _err(422, "INVALID_MODIFICATION", f"{m.component} does not depend on {m.target}")
                comp.depends.remove(existing)
            else:
                if not existing:
                    raise _err(422, "INVALID_MODIFICATION", f"{m.component} does not depend on {m.target}")
                existing.state = m.state
            applied.append(m.model_dump())
        if body.target not in orig.components:
            raise _err(404, "COMPONENT_NOT_FOUND", f"{body.target} is not defined in {orig.source}")
        cycles = find_cycles(hyp)
        cmp = compare(orig, hyp, body.target, body.operation, body.ignore_stateless, body.model)
        return {"provenance": "hypothetical", "applied": applied, "cycles": cycles,
                "original": cmp.baseline.model_dump(mode="json"), "hypothetical": cmp.updated.model_dump(mode="json"),
                "deltas": [d.model_dump(mode="json") for d in cmp.deltas], "graph": graph_payload(hyp)}

    # -------------------------------------------------------------- evidence
    @app.post("/api/evidence", tags=["evidence"], status_code=201)
    async def import_evidence(request: Request):
        if public:
            raise _err(403, "READ_ONLY_DEMO", "This public demo is read-only for runtime evidence: it shows the "
                       "repository's real QNX bundles. Install ChangeGuard locally to import your own.")
        raw = await request.body()
        if len(raw) > 16 * 1024 * 1024:
            raise _err(413, "BUNDLE_TOO_LARGE", "Evidence bundle exceeds 16 MiB")
        try:
            bundle = load_bundle(raw)
        except EvidenceError as exc:
            raise _err(422, "INVALID_BUNDLE", str(exc)) from None
        if bundle.provenance != "runtime":
            raise _err(422, "NOT_RUNTIME_EVIDENCE", "This bundle is marked synthetic. Only bundles produced from a "
                       "QNX target run are accepted as runtime evidence.")
        fp = st.put_evidence(bundle)
        st.put_config(bundle.config_xml.encode(), bundle.config_name, "evidence")
        return {"fingerprint": fp, "experiment_id": bundle.experiment_id}

    @app.get("/api/evidence", tags=["evidence"])
    def list_evidence():
        vals = {v.bundle_fingerprint: v for v in validations()[0]}
        return [{**e, "status": vals[e["fingerprint"]].status if e["fingerprint"] in vals else "invalid",
                 "counts": vals[e["fingerprint"]].counts if e["fingerprint"] in vals else {}}
                for e in st.list_evidence()]

    @app.get("/api/evidence/{fp}", tags=["evidence"])
    def get_evidence(fp: str, model: ModelId = Query(CURRENT_MODEL,
                     description="Prediction model version to validate against (1 = original, 2 = revised after E2, 3 = current, revised after E6b/E6d)")):
        b = st.get_evidence(fp)
        if b is None:
            raise _err(404, "EVIDENCE_NOT_FOUND", fp)
        try:
            v = validate(b, model).model_dump(mode="json")
        except ValueError as exc:
            v = {"error": str(exc)}
        return {"bundle": b.model_dump(mode="json", by_alias=True), "validation": v, "fingerprint": fp}

    @app.delete("/api/evidence/{fp}", tags=["evidence"], status_code=204)
    def delete_evidence(fp: str):
        if public:
            raise _err(403, "READ_ONLY_DEMO", "Runtime evidence cannot be deleted in the public demo.")
        if not st.delete_evidence(fp):
            raise _err(404, "EVIDENCE_NOT_FOUND", fp)
        return Response(status_code=204)

    @app.get("/api/models", tags=["evidence"])
    def models():
        """Prediction model versions. v1 is kept so earlier results stay reproducible."""
        return {"current": CURRENT_MODEL, "models": [m.model_dump() for m in MODEL_VERSIONS.values()]}

    @app.get("/api/findings", tags=["evidence"])
    def findings():
        """Runtime experiments where the original model (v1) produced discrepancies, compared with the current model."""
        return experimental_findings(st.all_evidence())

    @app.get("/api/experiments", tags=["evidence"])
    def experiments():
        """Experiment plan with the predictions recorded before each condition ran, the imported runtime
        observations per component and condition, and pairwise comparisons. Conditions without evidence are not_run."""
        return experiment_matrix(st.all_evidence(), load_plan(EXPERIMENTS / "plan.tsv"), CONFIGS,
                                 load_predictions(EXPERIMENTS / "predictions.json"))

    # -------------------------------------------------------------- uncertainty / assistant
    @app.get("/api/uncertainty", tags=["uncertainty"])
    def uncertainty(config: str | None = None):
        cfg = cfg_or_404(config) if config else None
        vals, meta = validations()
        return {**explorer(cfg, vals, meta), "questions": [q.model_dump() for q in QUESTIONS.values()]}

    @app.get("/api/assistant/suggestions", tags=["assistant"])
    def suggestions():
        return {"suggestions": SUGGESTIONS, "llm": llm.status()}

    @app.post("/api/assistant", tags=["assistant"])
    def assistant(body: AssistantRequest):
        ctx = Context(ignore_stateless=body.ignore_stateless, validations=validations()[0])
        if body.baseline and body.updated:
            ctx.analysis = analyze_pair(cfg_or_404(body.baseline), cfg_or_404(body.updated), body.ignore_stateless)
            ctx.source_text = (st.get_config_text(body.updated) or (None, None))[1]
        elif body.config:
            ctx.config = cfg_or_404(body.config)
            ctx.source_text = (st.get_config_text(body.config) or (None, None))[1]
        det = answer(body.question, ctx)
        if not body.generative:
            return det.model_dump()
        try:
            return llm.rephrase(det, body.consent).model_dump()
        except llm.LlmUnavailable as exc:
            return {**det.model_dump(), "generative_error": str(exc)}

    # -------------------------------------------------------------- test lab
    @app.get("/api/testlab", tags=["testlab"])
    def testlab_list():
        return list_scenarios(SCENARIOS)

    @app.post("/api/testlab/{sid}/run", tags=["testlab"])
    def testlab_run(sid: str):
        try:
            return run_scenario(sid, SCENARIOS, CONFIGS).model_dump(mode="json")
        except KeyError:
            raise _err(404, "SCENARIO_NOT_FOUND", sid) from None

    @app.post("/api/testlab/{sid}/load", tags=["testlab"])
    def testlab_load(sid: str):
        """Store a configuration scenario's baseline and updated XML so they can be analysed like an upload.

        The files are labelled with source 'example' (synthetic); nothing in them is executed.
        """
        sdir = SCENARIOS / sid
        if (not (sdir / "scenario.json").exists() or sdir.resolve().parent != SCENARIOS.resolve()
                or not (sdir / "baseline.xml").exists() or not (sdir / "updated.xml").exists()):
            raise _err(404, "SCENARIO_NOT_FOUND", sid)
        return {key: _cfg_summary(st.put_config((sdir / f"{key}.xml").read_bytes(), f"{sid}/{key}.xml", "example"))
                for key in ("baseline", "updated")}

    # -------------------------------------------------------------- report
    @app.get("/api/report", tags=["ci"])
    def report(baseline: str, updated: str, format: Literal["md", "html"] = "html", ignore_stateless: bool = False,
               target: str | None = None, fail_on: str = ",".join(DEFAULT_FAIL_ON)):
        base, upd = cfg_or_404(baseline), cfg_or_404(updated)
        try:
            a = analyze_pair(base, upd, ignore_stateless, [c for c in fail_on.split(",") if c])
        except ValueError as exc:
            raise _err(422, "UNKNOWN_CHECK", str(exc)) from None
        vals, meta = validations()
        relevant = [v for v in vals if v.config_sha256 in (base.sha256, upd.sha256)]
        secs = build_sections(a, relevant, meta, target)
        if format == "md":
            return Response(to_markdown(secs), media_type="text/markdown",
                            headers={"Content-Disposition": "attachment; filename=changeguard-report.md"})
        return Response(to_html(secs), media_type="text/html",
                        headers={"Content-Disposition": "attachment; filename=changeguard-report.html"})

    @app.exception_handler(HTTPException)
    async def http_error(_request, exc: HTTPException):
        detail = exc.detail if isinstance(exc.detail, dict) else {"code": "ERROR", "message": str(exc.detail)}
        return JSONResponse(status_code=exc.status_code, content={"error": detail})

    @app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
    def api_not_found(path: str):
        raise _err(404, "NOT_FOUND", f"No API endpoint /api/{path}")

    # -------------------------------------------------------------- built frontend (optional)
    dist = ROOT / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            # Top-level static files of the build (e.g. favicon.svg); everything else is a client route.
            f = (dist / path).resolve()
            if path and f.is_file() and f.parent == dist.resolve():
                return FileResponse(f)
            return FileResponse(dist / "index.html")

    return app


def _seed_evidence(st: Store) -> None:
    """Load the repository's runtime evidence bundles (evidence/*.json) once, through the same checks as an import."""
    if st.list_evidence():
        return
    for f in sorted((ROOT / "evidence").glob("*.json")):
        bundle = load_bundle(f.read_bytes())
        if bundle.provenance != "runtime":
            continue
        st.put_evidence(bundle)
        st.put_config(bundle.config_xml.encode(), bundle.config_name, "evidence")


def _cfg_summary(cfg: SlmConfig) -> dict:
    return {"sha256": cfg.sha256, "name": cfg.source, "valid": cfg.valid, "parsed": cfg.parsed,
            "components": len(cfg.components), "modules": len(cfg.modules),
            "errors": len(cfg.errors), "warnings": sum(i.severity.value == "warning" for i in cfg.issues)}

