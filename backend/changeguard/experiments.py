"""Experiment programme: the plan, predictions recorded before the runs, and the comparison matrix.

* ``qnx/experiments/plan.tsv`` defines every experimental condition (configuration, operation, target, ``-s``).
* ``qnx/experiments/predictions.json`` holds the predictions of every model version for each condition,
  recorded with ``changeguard experiments preregister`` **before** the condition is run. Entries are never
  rewritten: re-running the command only adds conditions that have no entry yet. Conditions whose runs
  already existed when they were recorded are marked ``recorded_after_runs``.
* :func:`matrix` combines both with the imported runtime bundles. It never fills a gap: a condition without
  bundles is ``not_run``, and a component without a firm observation is ``inconclusive``.

Every run is validated against every model version. Conditions are either *development* (used to derive a
model version) or *holdout* (reserved to test a frozen version: see ``ModelVersion.holdout``). Accuracy counts
only exact predictions (target, certain, unaffected); conditional ('possible') predictions are reported as
coverage, never as correct.

Results apply to the tested configuration on the tested target only.
"""

from __future__ import annotations

import hashlib
import json
import statistics
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from pydantic import BaseModel

from .evidence import EvidenceBundle
from .graph import build_graph
from .impact import CURRENT_MODEL, MODEL_VERSIONS, ORIGINAL_MODEL, Operation, predict, slmctl_command
from .slm import parse_config
from .validation import ValidationResult, validate

PREDICTIONS_SCHEMA = "changeguard.predictions/v1"

# Pairs of conditions that differ in exactly one factor.
COMPARISONS: list[tuple[str, str, str, str]] = [
    ("baseline_vs_updated", "E1", "E3", "Plain restart: baseline vs updated configuration"),
    ("baseline_vs_updated", "E2", "E4", "restart -s: baseline vs updated configuration"),
    ("plain_vs_s", "E1", "E2", "baseline.xml: restart vs restart -s"),
    ("plain_vs_s", "E3", "E4", "updated.xml: restart vs restart -s"),
    ("plain_vs_s", "E5a", "E5b", "mixed.xml: restart vs restart -s"),
    ("stop_vs_restart", "E1", "E6a", "baseline.xml: restart vs stop"),
    ("stop_vs_restart", "E2", "E6b", "baseline.xml: restart -s vs stop -s"),
    ("stop_vs_restart", "E5a", "E6c", "mixed.xml: restart vs stop"),
    ("stop_vs_restart", "E5b", "E6d", "mixed.xml: restart -s vs stop -s"),
    ("plain_vs_s", "E9a", "E9b", "holdout.xml: restart vs restart -s"),
    ("stop_vs_restart", "E9a", "E9c", "holdout.xml: restart vs stop"),
    ("stop_vs_restart", "E9b", "E9d", "holdout.xml: restart -s vs stop -s"),
]

# The rule that described all of E1-E6d on the test target, written as an exact (falsifiable) expectation.
OBSERVED_RULE = {
    "id": "R1", "derived_from": ["E1", "E2", "E3", "E4", "E5a", "E5b", "E6a", "E6b", "E6c", "E6d"],
    "statement": "Session edges always propagate. Stateless edges propagate only with -s, for stop and restart "
                 "alike. A depend without a state attribute has no expectation (Q-DEFAULT-STATE is untested).",
}


def role(condition_id: str) -> str:
    return "holdout" if any(condition_id in m.holdout for m in MODEL_VERSIONS.values()) else "development"


def rule_expectation(cfg, target: str, ignore_stateless: bool) -> dict[str, str | None]:
    """R1 as exact expectations: 'affected' / 'unaffected', or None where R1 says nothing."""
    g = build_graph(cfg)
    reach, unknown = {target}, set()
    queue = [target]
    while queue:
        cur = queue.pop(0)
        for dep in sorted(g.predecessors(cur)):
            if dep in reach or g.nodes[dep].get("missing"):
                continue
            state = g.edges[dep, cur]["state"]
            if state == "session" or (state == "stateless" and ignore_stateless):
                reach.add(dep)
                unknown.discard(dep)
                queue.append(dep)
            elif state == "unspecified":
                unknown.add(dep)
    return {n: ("target" if n == target else "affected" if n in reach else None if n in unknown else "unaffected")
            for n in sorted(cfg.components)}


class PlanRow(BaseModel):
    id: str
    group: str
    config: str
    target: str
    operation: Operation
    ignore_stateless: bool
    repeats: int
    description: str


def load_plan(path: str | Path) -> list[PlanRow]:
    rows = []
    p = Path(path)
    if not p.is_file():
        return rows
    for line in p.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        f = line.split("\t")
        if len(f) < 7 or f[3] not in ("restart", "stop"):
            raise ValueError(f"{p.name}: malformed plan row: {line[:80]}")
        rows.append(PlanRow(id=f[0], group=f[0].rstrip("abcdefghijklmnopqrstuvwxyz"), config=f[1], target=f[2],
                            operation=f[3], ignore_stateless=f[4] == "-s", repeats=int(f[5]), description=f[6]))
    return rows


def series(experiment_id: str) -> str:
    return experiment_id.split("-", 1)[0]


def _predictions_for(row: PlanRow, configs: Path) -> dict:
    xml = (configs / row.config).read_bytes()
    cfg = parse_config(xml, source=row.config)
    models = {}
    for m in MODEL_VERSIONS:
        p = predict(cfg, row.target, row.operation, row.ignore_stateless, model=m)
        models[m] = {"certain": p.certain, "possible": p.possible, "unaffected": p.unaffected,
                     "outcomes": {c.name: c.outcome for c in p.components}}
    return {"config": row.config, "config_sha256": hashlib.sha256(xml).hexdigest(), "operation": row.operation,
            "target": row.target, "ignore_stateless": row.ignore_stateless,
            "command": slmctl_command(row.operation, row.target, row.ignore_stateless), "models": models,
            "role": role(row.id),
            "observed_rule": {**OBSERVED_RULE, "expected": rule_expectation(cfg, row.target, row.ignore_stateless)}}


def preregister(plan: list[PlanRow], configs: Path, existing: dict | None, run_series: set[str],
                now: str | None = None) -> tuple[dict, list[str]]:
    """Add predictions for plan conditions that have none yet. Existing entries are kept byte-for-byte."""
    data = existing or {"schema": PREDICTIONS_SCHEMA, "conditions": {}}
    if data.get("schema") != PREDICTIONS_SCHEMA:
        raise ValueError(f"predictions file schema must be {PREDICTIONS_SCHEMA!r}")
    stamp = now or datetime.now(timezone.utc).isoformat(timespec="seconds")
    added = []
    for row in plan:
        if row.id in data["conditions"]:
            continue
        entry = _predictions_for(row, configs)
        entry = {"recorded_at": stamp, "recorded_after_runs": row.id in run_series,
                 "model_versions": sorted(MODEL_VERSIONS), **entry}
        data["conditions"][row.id] = entry
        added.append(row.id)
    return data, added


def load_predictions(path: str | Path) -> dict | None:
    p = Path(path)
    if not p.is_file():
        return None
    data = json.loads(p.read_text(encoding="utf-8"))
    return data if data.get("schema") == PREDICTIONS_SCHEMA else None


# ---------------------------------------------------------------- matrix

def _recovery_ms(bundle: EvidenceBundle, v: ValidationResult) -> int | None:
    """Restart only: last READY of an affected component after the command, minus the command start."""
    op = bundle.operation_result
    if bundle.operation != "restart" or op is None:
        return None
    affected = {c.component for c in v.components if c.observed == "restarted"}
    ready = [e.ts_ms for e in bundle.service_events
             if e.component in affected and e.event == "READY" and e.ts_ms >= op.start_ms]
    if not ready or not affected:
        return None
    return max(ready) - op.start_ms


def _classify(verdicts: dict[str, int], runs: int) -> str:
    if runs == 0:
        return "not_run"
    if verdicts.get("unexpected") or verdicts.get("missed"):
        return "unexpected"
    if verdicts.get("inconclusive") or verdicts.get("missing_observation"):
        return "inconclusive"
    if verdicts.get("resolved_affected") or verdicts.get("resolved_unaffected"):
        return "conditional_observed"
    return "confirmed"


def _timeline(bundle: EvidenceBundle) -> list[dict]:
    """Lifecycle events from the command until the post-operation state was recorded as stable.
    Events after that (the experiment's own cleanup, which shuts the isolated slm down) are excluded."""
    op = bundle.operation_result
    if op is None:
        return []
    post = bundle.phase("post")
    end = post.end_ms if post and post.end_ms is not None else op.start_ms + 5000
    return [{"offset_ms": e.ts_ms - op.start_ms, "component": e.component, "event": e.event, "pid": e.pid,
             "detail": e.detail}
            for e in bundle.service_events if op.start_ms - 500 <= e.ts_ms <= end]


def _stats(values: list[int]) -> dict | None:
    if not values:
        return None
    return {"n": len(values), "min": min(values), "median": int(statistics.median(values)), "max": max(values)}


EXACT = {"target", "certain", "unaffected"}


def _accuracy(comps: list[dict], models: list[str]) -> dict:
    """Per model, counted per component per run. Only exact predictions can be correct or wrong."""
    out = {}
    for m in models:
        acc = defaultdict(int)
        for c in comps:
            for verdict, k in c["verdicts"].get(m, {}).items():
                acc[verdict] += k
        exact_ok = acc["confirmed"]
        exact_wrong = acc["unexpected"] + acc["missed"]
        out[m] = {"exact_correct": exact_ok, "exact_wrong": exact_wrong, "exact_total": exact_ok + exact_wrong,
                  "conditional_affected": acc["resolved_affected"],
                  "conditional_unaffected": acc["resolved_unaffected"],
                  "inconclusive": acc["inconclusive"] + acc["missing_observation"]}
    rule = defaultdict(int)
    for c in comps:
        for k, n in c["rule"].items():
            rule[k] += n
    out["rule"] = {"correct": rule["correct"], "wrong": rule["wrong"], "no_expectation": rule["no_expectation"]}
    return out


def _condition(row: PlanRow, prereg: dict | None, cfg, cfg_sha: str | None, edges: list[dict],
               runs: list[tuple[EvidenceBundle, dict[str, ValidationResult]]]) -> dict:
    models = sorted(MODEL_VERSIONS)
    runs = sorted(runs, key=lambda t: t[0].experiment_id)
    run_out = []
    for b, vs in runs:
        op = b.operation_result
        cur = vs[CURRENT_MODEL]
        run_out.append({
            "experiment_id": b.experiment_id, "fingerprint": b.fingerprint,
            "status": {m: vs[m].status for m in models},
            "exit_code": op.exit_code if op else None,
            "command_ms": (op.end_ms - op.start_ms) if op else None,
            "recovery_ms": _recovery_ms(b, cur), "stability": cur.stability, "done": b.done_status,
            "config_matches_plan": cfg_sha is not None and b.config_sha256 == cfg_sha,
            "environment": {k: b.environment.get(k) for k in ("uname", "qnx_release", "slm_build", "changeguard_rev")},
        })

    pre_models = (prereg or {}).get("models", {})
    rule_exp = (prereg or {}).get("observed_rule", {}).get("expected") or (
        rule_expectation(cfg, row.target, row.ignore_stateless) if cfg is not None else {})
    names = sorted({c.component for _, vs in runs for c in vs[CURRENT_MODEL].components}
                   | set(pre_models.get(CURRENT_MODEL, pre_models.get(ORIGINAL_MODEL, {})).get("outcomes", {})))
    live = {m: {c.name: c.outcome for c in predict(cfg, row.target, row.operation, row.ignore_stateless,
                                                    model=m).components}
            for m in models} if cfg is not None and row.target in cfg.components else {}
    comps = []
    for name in names:
        observed: dict[str, int] = defaultdict(int)
        verdicts = {m: defaultdict(int) for m in models}
        rule = defaultdict(int)
        path, predicted, qids = [], {}, set()
        for _, vs in runs:
            for m in models:
                c = next((x for x in vs[m].components if x.component == name), None)
                if c is None:
                    continue
                verdicts[m][c.verdict] += 1
                predicted[m] = c.predicted
                if m == CURRENT_MODEL:
                    observed[c.observed] += 1
                    path = path or c.path
                    qids.update(c.question_ids)
                    exp = rule_exp.get(name)
                    if c.observed not in ("restarted", "stopped", "not_restarted"):
                        rule["inconclusive"] += 1
                    elif exp is None:
                        rule["no_expectation"] += 1
                    else:
                        hit = (c.observed != "not_restarted") == (exp in ("affected", "target"))
                        rule["correct" if hit else "wrong"] += 1
        pre = {m: pre_models.get(m, {}).get("outcomes", {}).get(name) for m in models}
        n = sum(observed.values())
        comps.append({
            "component": name, "path": path, "predicted": predicted or {m: live[m].get(name) for m in live},
            "preregistered": pre, "question_ids": sorted(qids), "rule_expected": rule_exp.get(name),
            "observed": dict(observed),
            "repeatable": (max(observed.values()) == n) if n else None,
            "verdicts": {m: dict(v) for m, v in verdicts.items()},
            "rule": dict(rule),
            "classification": {m: _classify(dict(verdicts[m]), n) for m in verdicts},
        })

    frozen = {m: (all(live.get(m, {}).get(k) == v for k, v in pre_models[m].get("outcomes", {}).items())
                  if m in pre_models else None) for m in models}
    if not runs:
        status = "not_run"
    elif any(not r["config_matches_plan"] for r in run_out):
        status = "config_mismatch"
    elif len(runs) < row.repeats:
        status = "partial"
    else:
        status = "complete"
    rep = runs[0] if runs else None
    return {
        **row.model_dump(), "role": role(row.id),
        "command": slmctl_command(row.operation, row.target, row.ignore_stateless),
        "config_sha256": cfg_sha, "status": status, "runs": run_out, "components": comps, "edges": edges,
        "preregistered": ({k: prereg.get(k) for k in ("recorded_at", "recorded_after_runs", "config_sha256",
                                                       "model_versions")} if prereg else None),
        "preregistered_matches_config": bool(prereg and cfg_sha and prereg.get("config_sha256") == cfg_sha),
        "preregistered_matches_model": frozen,
        "accuracy": _accuracy(comps, models) if runs else None,
        "recovery_ms": _stats([r["recovery_ms"] for r in run_out if r["recovery_ms"] is not None]),
        "command_ms": _stats([r["command_ms"] for r in run_out if r["command_ms"] is not None]),
        "timeline": {"experiment_id": rep[0].experiment_id, "events": _timeline(rep[0])} if rep else None,
    }


def _affected(c: dict | None) -> str:
    if c is None or not c["observed"]:
        return "not_run"
    kinds = {k for k in c["observed"]}
    if kinds <= {"restarted", "stopped"}:
        return "affected"
    if kinds == {"not_restarted"}:
        return "unaffected"
    return "mixed"


def _comparison(kind: str, a: dict | None, b: dict | None, title: str, aid: str, bid: str) -> dict:
    rows = []
    if a and b:
        ca = {c["component"]: c for c in a["components"]}
        cb = {c["component"]: c for c in b["components"]}
        for name in sorted(set(ca) | set(cb)):
            ea, eb = _affected(ca.get(name)), _affected(cb.get(name))
            rows.append({"component": name, "a": ca[name]["observed"] if name in ca else None,
                         "b": cb[name]["observed"] if name in cb else None, "a_effect": ea, "b_effect": eb,
                         "differs": "not_run" not in (ea, eb) and ea != eb})
    available = bool(a and b and a["runs"] and b["runs"])
    return {"kind": kind, "a": aid, "b": bid, "title": title, "available": available,
            "missing": [x for x, c in ((aid, a), (bid, b)) if not c or not c["runs"]],
            "rows": rows if available else [], "differences": sum(r["differs"] for r in rows) if available else 0}


def matrix(bundles: list[EvidenceBundle], plan: list[PlanRow], configs: Path, predictions: dict | None) -> dict:
    by_id = {r.id: r for r in plan}
    grouped: dict[str, list] = defaultdict(list)
    unplanned = []
    for b in bundles:
        if b.provenance != "runtime":
            continue
        row = by_id.get(series(b.experiment_id))
        if row is None or (b.operation, b.target_component, b.ignore_stateless) != (
                row.operation, row.target, row.ignore_stateless):
            unplanned.append(b.experiment_id)
            continue
        try:
            grouped[row.id].append((b, {m: validate(b, m) for m in MODEL_VERSIONS}))
        except ValueError:
            unplanned.append(b.experiment_id)

    conds = []
    for row in plan:
        path = configs / row.config
        cfg_sha, edges, cfg = None, [], None
        if path.is_file():
            xml = path.read_bytes()
            cfg_sha = hashlib.sha256(xml).hexdigest()
            cfg = parse_config(xml, source=row.config)
            edges = [{"dependent": c.name, "prerequisite": d.target, "state": d.state}
                     for c in cfg.components.values() for d in c.depends]
        prereg = (predictions or {}).get("conditions", {}).get(row.id)
        conds.append(_condition(row, prereg, cfg, cfg_sha, edges, grouped.get(row.id, [])))

    cmap = {c["id"]: c for c in conds}
    comparisons = [_comparison(k, cmap.get(a), cmap.get(b), t, a, b) for k, a, b, t in COMPARISONS]
    runs = sum(len(c["runs"]) for c in conds)
    accuracy = {}
    for r in ("development", "holdout"):
        rows = [c["accuracy"] for c in conds if c["role"] == r and c["accuracy"]]
        accuracy[r] = {k: {f: sum(x[k][f] for x in rows) for f in (rows[0][k] if rows else {})}
                       for k in (sorted(MODEL_VERSIONS) + ["rule"])} if rows else None
    return {
        "current_model": CURRENT_MODEL, "original_model": ORIGINAL_MODEL,
        "models": [m.model_dump() for m in MODEL_VERSIONS.values()], "observed_rule": OBSERVED_RULE,
        "summary": {"conditions": len(conds), "conditions_run": sum(bool(c["runs"]) for c in conds), "runs": runs,
                    "preregistered": sum(c["preregistered"] is not None for c in conds),
                    "configurations": len({c["config"] for c in conds if c["runs"]}),
                    "holdout_runs": sum(len(c["runs"]) for c in conds if c["role"] == "holdout")},
        "accuracy": accuracy,
        "conditions": conds, "comparisons": comparisons, "unplanned_runs": sorted(unplanned),
    }
