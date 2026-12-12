"""Experimental findings: where real QNX runtime evidence contradicted a prediction model version.

Every imported runtime bundle is validated against **both** model versions:

* the original model (v1), which keeps the initial reading reproducible, and
* the current model (v2), which was refined after the discrepancy was found.

A *finding* is a group of runtime experiments (same configuration, operation, target and ``-s`` flag)
in which the original model produced discrepancies. Nothing here is hand-written per experiment:
the observations, verdicts and comparisons are computed from the stored bundles. The bundles
themselves are never modified.

A finding is an engineering discovery about ChangeGuard's reading of the documentation for one
configuration on one target. It is not a claim that QNX behaves incorrectly.
"""

from __future__ import annotations

from collections import defaultdict

from .evidence import EvidenceBundle
from .impact import CURRENT_MODEL, MODEL_VERSIONS, ORIGINAL_MODEL
from .references import fact
from .uncertainty import QUESTIONS
from .validation import ValidationResult, validate

LIMITATIONS = [
    "One configuration (identified by its sha256) on one QNX 8.0 virtual target. The result is not a general "
    "statement about QNX, SLM, other configurations, other QNX versions or physical hardware.",
    "Three repetitions show the behaviour was repeatable on this target; they do not prove it is guaranteed.",
    "Observation uses slmctl PIDs and the demonstration services' own lifecycle logs. Application-level effects "
    "beyond those (for example reconnection delays) are recorded but not modelled.",
    "The experiments say nothing about production safety, timing or real-time behaviour.",
    "This is a discrepancy between ChangeGuard's reading of the slmctl documentation and observed behaviour. "
    "It is not reported as a QNX defect: the documented wording of -s supports more than one reading.",
    "The restart -s observation is not extended to stop -s. That needs its own experiments (E6b, E6d).",
]

WHY_REFINED = (
    "Model v1 claimed certainty ('unaffected') for a case the documentation does not settle. Experiment {exp} "
    "contradicted it in {k} of {n} runs. Model v2 does not swap one certainty for another: it marks the outcome "
    "as conditional ('possible') and cites this evidence, because one configuration on one target cannot establish "
    "a rule. The original model stays available, so the discrepancy remains reproducible."
)


def _series(experiment_id: str) -> str:
    return experiment_id.split("-", 1)[0]


def _run(bundle: EvidenceBundle, v1: ValidationResult, v2: ValidationResult) -> dict:
    op = bundle.operation_result
    t0 = op.start_ms if op else None
    comps = []
    for c in v2.components:
        o = c.observation
        comps.append({
            "component": c.component, "pre_pid": o.pre_pid, "post_pid": o.post_pid, "observed": c.observed,
            "events": [{"offset_ms": (e["ts_ms"] - t0) if t0 is not None else None, "event": e["event"],
                        "pid": e["pid"], "detail": e["detail"]} for e in o.events],
        })
    raw = {c.name: c.stdout for c in bundle.commands if c.name in ("pre-active", "post-active")}
    return {
        "experiment_id": bundle.experiment_id, "fingerprint": bundle.fingerprint, "imported_at": bundle.imported_at,
        "operation": {"command": op.command if op else bundle.command, "exit_code": op.exit_code if op else None,
                      "start_ms": op.start_ms if op else None, "end_ms": op.end_ms if op else None},
        "stability": v2.stability,
        "original": {"status": v1.status, "counts": v1.counts},
        "revised": {"status": v2.status, "counts": v2.counts},
        "components": comps,
        "slmctl_active": raw,
        "raw_files": sorted(bundle.raw_files),
        "raw_location": f"evidence/raw/{bundle.experiment_id}/",
    }


def _component_rows(v1s: list[ValidationResult], v2s: list[ValidationResult]) -> list[dict]:
    rows = []
    first1, first2 = v1s[0], v2s[0]
    p1 = {c.name: c for c in first1.prediction.components}
    p2 = {c.name: c for c in first2.prediction.components}
    for name in sorted(p2):
        observed: dict[str, int] = defaultdict(int)
        v1_verdicts: dict[str, int] = defaultdict(int)
        v2_verdicts: dict[str, int] = defaultdict(int)
        for v in v1s:
            c = next(x for x in v.components if x.component == name)
            v1_verdicts[c.verdict] += 1
        for v in v2s:
            c = next(x for x in v.components if x.component == name)
            observed[c.observed] += 1
            v2_verdicts[c.verdict] += 1
        rows.append({
            "component": name,
            "path": [e.model_dump() for e in (p2[name].path or p1[name].path)],
            "original_outcome": p1[name].outcome, "revised_outcome": p2[name].outcome,
            "revised_conditions": p2[name].conditions, "question_ids": p2[name].question_ids,
            "observed": dict(observed), "original_verdicts": dict(v1_verdicts), "revised_verdicts": dict(v2_verdicts),
            "changed": p1[name].outcome != p2[name].outcome,
        })
    return rows


def _summary(group: list[tuple[EvidenceBundle, ValidationResult, ValidationResult]]) -> dict:
    b0, v1, v2 = group[0]
    return {"series": _series(b0.experiment_id), "command": b0.command, "runs": len(group),
            "original_statuses": sorted({v.status for _, v, _ in group}),
            "revised_statuses": sorted({v.status for _, _, v in group}),
            "observed": {c.component: sorted({next(x for x in v.components if x.component == c.component).observed
                                              for _, _, v in group}) for c in v2.components}}


def findings(bundles: list[EvidenceBundle]) -> dict:
    groups: dict[tuple, list[tuple[EvidenceBundle, ValidationResult, ValidationResult]]] = defaultdict(list)
    for b in bundles:
        if b.provenance != "runtime":
            continue
        try:
            v1, v2 = validate(b, ORIGINAL_MODEL), validate(b, CURRENT_MODEL)
        except ValueError:
            continue
        groups[(b.config_sha256, b.operation, b.target_component, b.ignore_stateless)].append((b, v1, v2))

    out = []
    for key, group in sorted(groups.items(), key=lambda kv: kv[1][0][0].experiment_id):
        group.sort(key=lambda t: t[0].experiment_id)
        v1s = [v for _, v, _ in group]
        v2s = [v for _, _, v in group]
        if not any(v.status == "discrepancies" for v in v1s):
            continue
        b0 = group[0][0]
        series = _series(b0.experiment_id)
        rows = _component_rows(v1s, v2s)
        unexpected = [r["component"] for r in rows if r["original_verdicts"].get("unexpected")]
        qids = sorted({q for r in rows for q in r["question_ids"]})
        resolutions = sorted({(q.question_id, q.status) for v in v2s for q in v.questions if q.status != "not_tested"})
        fact_ids = sorted({f for q in qids if q in QUESTIONS for f in QUESTIONS[q].facts} | {"F-S-FLAG"})
        controls = [_summary(g) for k, g in groups.items()
                    if k != key and k[0] == key[0] and k[1] == key[1] and k[2] == key[2]]
        out.append({
            "id": f"finding-{series.lower()}",
            "series": series,
            "title": (f"{b0.command}: {len(unexpected)} component(s) predicted unaffected by model v1 were "
                      f"{'stopped' if b0.operation == 'stop' else 'restarted'}"),
            "command": b0.command, "operation": b0.operation, "target": b0.target_component,
            "ignore_stateless": b0.ignore_stateless,
            "config": {"name": b0.config_name, "sha256": b0.config_sha256,
                       "target_cksum": b0.environment.get("config_cksum")},
            "environment": {k: b0.environment.get(k) for k in ("uname", "hostname", "slm_path", "slmctl_path",
                                                                "control_path")},
            "runs": [_run(b, v1, v2) for b, v1, v2 in group],
            "components": rows,
            "unexpected_under_original": unexpected,
            "original_model": MODEL_VERSIONS[ORIGINAL_MODEL].model_dump(),
            "revised_model": MODEL_VERSIONS[CURRENT_MODEL].model_dump(),
            "documented": [fact(f) for f in fact_ids],
            "questions": [{"id": q, "question": QUESTIONS[q].question, "status": st} for q, st in resolutions
                          if q in QUESTIONS],
            "controls": controls,
            "why_refined": WHY_REFINED.format(exp=series, k=sum(v.status == "discrepancies" for v in v1s), n=len(group)),
            "limitations": list(LIMITATIONS),
        })
    return {"current_model": CURRENT_MODEL, "original_model": ORIGINAL_MODEL,
            "models": [m.model_dump() for m in MODEL_VERSIONS.values()], "findings": out}
