"""One-call analysis of a baseline/updated configuration pair, plus CI checks."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from .graph import graph_payload
from .impact import BlastRadius, blast_radius_matrix
from .slm.diff import ConfigDiff, diff_configs
from .slm.model import SlmConfig

CheckId = Literal["invalid", "new-errors", "impact-increase", "dependency-change", "unsupported"]
ALL_CHECKS: dict[str, str] = {
    "invalid": "Updated configuration has errors or could not be parsed",
    "new-errors": "Updated configuration introduces errors not present in the baseline",
    "impact-increase": "Restart blast radius of any component increased",
    "dependency-change": "Any dependency was added, removed or changed state",
    "unsupported": "Updated configuration uses constructs ChangeGuard does not model",
    "ordering-weakened": "A dependency or a readiness condition (SLM:waitfor) was removed or relaxed, so a "
                         "component may start before what it relied on is ready",
}
DEFAULT_FAIL_ON = ("invalid", "impact-increase")


class CheckResult(BaseModel):
    id: str
    description: str
    triggered: bool
    enforced: bool
    detail: list[str]

    @property
    def status(self) -> str:
        if not self.triggered:
            return "pass"
        return "fail" if self.enforced else "warn"


class PairAnalysis(BaseModel):
    provenance: Literal["static"] = "static"
    baseline: SlmConfig
    updated: SlmConfig
    diff: ConfigDiff
    baseline_graph: dict
    updated_graph: dict
    blast_radius: list[BlastRadius]
    ignore_stateless: bool
    checks: list[CheckResult]

    @property
    def passed(self) -> bool:
        return all(c.status != "fail" for c in self.checks)


def analyze_pair(base: SlmConfig, upd: SlmConfig, ignore_stateless: bool = False,
                 fail_on: tuple[str, ...] | list[str] = DEFAULT_FAIL_ON) -> PairAnalysis:
    unknown = set(fail_on) - set(ALL_CHECKS)
    if unknown:
        raise ValueError(f"Unknown check(s): {sorted(unknown)}; valid: {sorted(ALL_CHECKS)}")
    diff = diff_configs(base, upd)
    radius = blast_radius_matrix(base, upd, ignore_stateless) if base.parsed and upd.parsed else []

    details: dict[str, list[str]] = {
        "invalid": [f"{i.code}: {i.message}" for i in upd.errors],
        "new-errors": [f"{i.code}: {i.message}" for i in diff.issues.new if i.severity == "error"],
        "impact-increase": [
            f"{r.target}: certain {r.baseline_certain} → {r.updated_certain}, "
            f"possible {r.baseline_possible} → {r.updated_possible}"
            for r in radius if r.increased
        ],
        "dependency-change": [c.note for c in diff.changes if c.scope == "dependency"] + [
            f"New component {c.component} declares {len(upd.components[c.component].depends)} dependency(ies): "
            + ", ".join(f"{d.target} ({d.state})" for d in upd.components[c.component].depends)
            for c in diff.changes
            if c.scope == "component" and c.kind == "added" and upd.components[c.component].depends
        ],
        "unsupported": [f"{i.code}: {i.message}" for i in upd.issues if i.unsupported],
        "ordering-weakened": _ordering_weakened(diff),
    }
    checks = [
        CheckResult(id=cid, description=desc, triggered=bool(details[cid]), enforced=cid in fail_on,
                    detail=details[cid])
        for cid, desc in ALL_CHECKS.items()
    ]
    return PairAnalysis(baseline=base, updated=upd, diff=diff, baseline_graph=graph_payload(base),
                        updated_graph=graph_payload(upd), blast_radius=radius,
                        ignore_stateless=ignore_stateless, checks=checks)


def _ordering_weakened(diff) -> list[str]:
    """Startup-ordering guarantees that the updated configuration no longer gives.

    SLM starts a component only after its prerequisites are running and their waitfors are
    complete (SDP 8.0 slm reference). Removing a depend, or removing/relaxing a waitfor, drops
    that guarantee even though the restart blast radius gets smaller.
    """
    out: list[str] = []
    for c in diff.changes:
        if c.scope == "dependency" and c.kind == "removed":
            t = (c.before or {}).get("target")
            out.append(f"{c.component} no longer waits for {t} at startup, and a restart of {t} no longer stops it.")
        elif c.scope == "field" and c.field == "waitfor":
            before = (c.before or {}).get("wait", "none") if c.before else "none"
            after = (c.after or {}).get("wait", "none") if c.after else "none"
            if before != "none" and after in ("none", "delay") and before != after:
                out.append(f"{c.component}: readiness condition relaxed from wait='{before}' to "
                           f"{'no waitfor' if c.after is None else repr(after)}; its dependents may start "
                           "before it is ready.")
    return out
