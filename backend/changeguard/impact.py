"""Static restart-impact prediction for ``slmctl stop|restart [-s] <component>``.

Semantics (QNX SDP 8.0 ``slm`` and ``slmctl`` references):

* ``restart`` = stop the component's dependents, stop the component, start it,
  then start the dependents that can be started.
* ``SLM:depend state="session"``: when the prerequisite is stopped or restarted,
  slm first stops the dependent.
* ``SLM:depend state="stateless"``: the dependent is unaffected.
* ``slmctl -s``: "ignore any stateless dependencies when stopping components".

The documentation leaves two points open, and ChangeGuard does **not** pick one silently:

H-stateless  Without ``-s``, does a stop/restart also stop *stateless* dependents?
             The depend reference says stateless dependents are unaffected, yet
             ``-s`` exists to ignore them, which implies they are otherwise considered.
H-default    What is a ``<SLM:depend>`` without ``state``?

The simulator therefore computes a *lower bound* (stateless never propagates,
unspecified treated as stateless) and an *upper bound* (stateless propagates
unless ``-s``; unspecified treated as session). Components in the lower bound
are ``certain``; components only in the upper bound are ``possible``, together
with the exact condition that would make them affected. Runtime experiments
(see qnx/scripts) are used to settle these points with evidence.

Editing a configuration file does not restart anything: these are predictions
for an explicit ``slmctl`` operation against a running slm instance.
"""

from __future__ import annotations

from collections import deque
from typing import Literal

from pydantic import BaseModel, Field

from .graph import build_graph
from .slm.model import SlmConfig

Operation = Literal["restart", "stop"]
Outcome = Literal["target", "certain", "possible", "unaffected"]

ASSUMPTIONS = [
    "All components are assumed to be running (started by slm) before the operation.",
    "Prediction covers propagation through SLM:depend only; process crashes, repair policies and "
    "application-level reconnection logic are not modelled.",
    "A restart replaces a process, so a restarted component is expected to obtain a new process ID; "
    "builtin components have no persistent process and cannot be observed by PID.",
    "Editing the XML configuration does not by itself restart any running component.",
    "Static prediction is not a guarantee of production safety or real-time behaviour.",
]


class PathEdge(BaseModel):
    dependent: str
    prerequisite: str
    state: str


class ComponentImpact(BaseModel):
    name: str
    outcome: Outcome
    path: list[PathEdge] = Field(default_factory=list)
    conditions: list[str] = Field(default_factory=list)
    # Machine-readable ids of the open documentation questions this outcome depends on
    question_ids: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


class ImpactPrediction(BaseModel):
    provenance: Literal["static"] = "static"
    config_sha256: str
    config_source: str
    operation: Operation
    target: str
    ignore_stateless: bool
    command: str
    components: list[ComponentImpact]
    certain: list[str]
    possible: list[str]
    unaffected: list[str]
    assumptions: list[str] = Field(default_factory=lambda: list(ASSUMPTIONS))


def slmctl_command(operation: Operation, target: str, ignore_stateless: bool) -> str:
    flag = " -s" if ignore_stateless else ""
    return f'slmctl "{operation}{flag} {target}"'


def _propagates(state: str, ignore_stateless: bool, upper: bool) -> bool:
    if state == "session":
        return True
    if state == "stateless":
        return upper and not ignore_stateless
    # unspecified
    return upper


def _reach(g, target: str, ignore_stateless: bool, upper: bool) -> dict[str, list[PathEdge]]:
    """BFS from target over reverse edges (prerequisite -> dependents). Returns shortest path per node."""
    paths: dict[str, list[PathEdge]] = {target: []}
    queue = deque([target])
    while queue:
        cur = queue.popleft()
        for dependent in sorted(g.predecessors(cur)):
            if dependent in paths or g.nodes[dependent].get("missing"):
                continue
            state = g.edges[dependent, cur]["state"]
            if _propagates(state, ignore_stateless, upper):
                paths[dependent] = paths[cur] + [PathEdge(dependent=dependent, prerequisite=cur, state=state)]
                queue.append(dependent)
    return paths


Q_STATELESS = "Q-STATELESS-NO-S"
Q_DEFAULT = "Q-DEFAULT-STATE"


def _conditions(path: list[PathEdge], ignore_stateless: bool) -> tuple[list[str], list[str]]:
    conds: list[str] = []
    qids: list[str] = []
    for e in path:
        if e.state == "stateless" and not ignore_stateless:
            conds.append(
                f"Only if stateless dependents are stopped when -s is not given "
                f"({e.dependent} → {e.prerequisite} is stateless)."
            )
            qids.append(Q_STATELESS)
        elif e.state == "unspecified":
            conds.append(
                f"Only if a depend without a state attribute behaves as session "
                f"({e.dependent} → {e.prerequisite})."
            )
            qids.append(Q_DEFAULT)
    return conds, sorted(set(qids))


def predict(cfg: SlmConfig, target: str, operation: Operation = "restart", ignore_stateless: bool = False) -> ImpactPrediction:
    if target not in cfg.components:
        raise KeyError(f"Component '{target}' is not defined in {cfg.source}")
    g = build_graph(cfg)
    lower = _reach(g, target, ignore_stateless, upper=False)
    upper = _reach(g, target, ignore_stateless, upper=True)

    impacts: list[ComponentImpact] = []
    for name in sorted(cfg.components):
        comp = cfg.components[name]
        notes: list[str] = []
        if comp.is_builtin:
            notes.append("Builtin component: no persistent process, PID-based observation not possible.")
        if comp.is_one_shot:
            notes.append("waitfor wait='exits': expected to run to completion; a restart re-runs it.")
        if name == target:
            impacts.append(ComponentImpact(name=name, outcome="target", notes=notes))
        elif name in lower:
            if operation == "stop":
                notes.append("Stopped as a dependent; slmctl stop does not restart it.")
            impacts.append(ComponentImpact(name=name, outcome="certain", path=lower[name], notes=notes))
        elif name in upper:
            path = upper[name]
            conds, qids = _conditions(path, ignore_stateless)
            impacts.append(ComponentImpact(name=name, outcome="possible", path=path,
                                           conditions=conds, question_ids=qids, notes=notes))
        else:
            impacts.append(ComponentImpact(name=name, outcome="unaffected", notes=notes))

    return ImpactPrediction(
        config_sha256=cfg.sha256,
        config_source=cfg.source,
        operation=operation,
        target=target,
        ignore_stateless=ignore_stateless,
        command=slmctl_command(operation, target, ignore_stateless),
        components=impacts,
        certain=[i.name for i in impacts if i.outcome == "certain"],
        possible=[i.name for i in impacts if i.outcome == "possible"],
        unaffected=[i.name for i in impacts if i.outcome == "unaffected"],
    )


# ---------------------------------------------------------------- baseline vs updated

Category = Literal[
    "newly_affected", "escalated", "still_affected", "deescalated", "no_longer_affected", "unaffected",
    "added_component", "removed_component",
]
LEVEL = {"target": 3, "certain": 2, "possible": 1, "unaffected": 0}


class ImpactDelta(BaseModel):
    name: str
    category: Category
    baseline: Outcome | None
    updated: Outcome | None
    baseline_path: list[PathEdge] = Field(default_factory=list)
    updated_path: list[PathEdge] = Field(default_factory=list)


class ImpactComparison(BaseModel):
    provenance: Literal["static"] = "static"
    operation: Operation
    target: str
    ignore_stateless: bool
    command: str
    baseline: ImpactPrediction | None
    updated: ImpactPrediction | None
    deltas: list[ImpactDelta]
    note: str | None = None


def compare(base: SlmConfig, upd: SlmConfig, target: str, operation: Operation = "restart",
            ignore_stateless: bool = False) -> ImpactComparison:
    bp = predict(base, target, operation, ignore_stateless) if target in base.components else None
    up = predict(upd, target, operation, ignore_stateless) if target in upd.components else None
    note = None
    if bp is None and up is None:
        raise KeyError(f"Component '{target}' is defined in neither configuration")
    if bp is None:
        note = f"'{target}' is new in the updated configuration; no baseline prediction exists."
    if up is None:
        note = f"'{target}' was removed in the updated configuration; no updated prediction exists."

    bmap = {c.name: c for c in bp.components} if bp else {}
    umap = {c.name: c for c in up.components} if up else {}
    deltas: list[ImpactDelta] = []
    for name in sorted(set(base.components) | set(upd.components)):
        b, u = bmap.get(name), umap.get(name)
        if name not in base.components:
            cat: Category = "added_component"
        elif name not in upd.components:
            cat = "removed_component"
        elif b is None or u is None:
            # Target exists in only one config: judge by the prediction that exists.
            only = b or u
            if only.outcome == "unaffected":
                cat = "unaffected"
            else:
                cat = "newly_affected" if b is None else "no_longer_affected"
        else:
            bl, ul = LEVEL[b.outcome], LEVEL[u.outcome]
            if bl == 0 and ul == 0:
                cat = "unaffected"
            elif bl == 0:
                cat = "newly_affected"
            elif ul == 0:
                cat = "no_longer_affected"
            elif bl == 1 and ul == 2:
                cat = "escalated"  # possible -> certain
            elif bl == 2 and ul == 1:
                cat = "deescalated"  # certain -> possible
            else:
                cat = "still_affected"
        deltas.append(ImpactDelta(
            name=name, category=cat,
            baseline=b.outcome if b else None, updated=u.outcome if u else None,
            baseline_path=b.path if b else [], updated_path=u.path if u else [],
        ))
    return ImpactComparison(operation=operation, target=target, ignore_stateless=ignore_stateless,
                            command=slmctl_command(operation, target, ignore_stateless),
                            baseline=bp, updated=up, deltas=deltas, note=note)


class BlastRadius(BaseModel):
    target: str
    baseline_certain: int | None
    baseline_possible: int | None
    updated_certain: int | None
    updated_possible: int | None

    @property
    def increased(self) -> bool:
        if self.baseline_certain is None or self.updated_certain is None:
            return False
        return (self.updated_certain > self.baseline_certain
                or self.updated_certain + self.updated_possible > self.baseline_certain + self.baseline_possible)


def blast_radius_matrix(base: SlmConfig, upd: SlmConfig, ignore_stateless: bool = False) -> list[BlastRadius]:
    """Restart blast radius (number of dependents affected) for every component in either config."""
    rows = []
    for name in sorted(set(base.components) | set(upd.components)):
        bp = predict(base, name, "restart", ignore_stateless) if name in base.components else None
        up = predict(upd, name, "restart", ignore_stateless) if name in upd.components else None
        rows.append(BlastRadius(
            target=name,
            baseline_certain=len(bp.certain) if bp else None,
            baseline_possible=len(bp.possible) if bp else None,
            updated_certain=len(up.certain) if up else None,
            updated_possible=len(up.possible) if up else None,
        ))
    return rows
