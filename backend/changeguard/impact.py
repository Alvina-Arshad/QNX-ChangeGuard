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

Model versions (see ``MODEL_VERSIONS``) keep every reading reproducible:

v1  Original reading of ``-s``: with ``-s``, stateless dependents are certainly unaffected.
v2  Revised after experiment E2 (real QNX 8.0 target, baseline.xml): ``restart -s`` stopped and
    restarted the stateless dependents, contradicting v1. For ``restart -s`` stateless dependents are
    now ``possible`` (question Q-STATELESS-WITH-S). ``stop -s`` keeps the v1 reading: there is no
    ``stop -s`` evidence yet, so the observation is not extended to it (Q-STATELESS-STOP-S).
v3  Revised after experiments E6b and E6d (``stop -s`` on baseline.xml and mixed.xml): ``stop -s`` stopped the
    stateless dependents too, contradicting v2. For ``stop -s`` stateless dependents are now ``possible``
    (Q-STATELESS-STOP-S), exactly as for ``restart -s``. v3 was frozen, with its predictions recorded, before the
    independent holdout experiments E9a-E9d on a configuration that played no part in deriving it.
"""

from __future__ import annotations

from collections import deque
from typing import Literal

from pydantic import BaseModel, Field

from .graph import build_graph
from .slm.model import SlmConfig

Operation = Literal["restart", "stop"]
Outcome = Literal["target", "certain", "possible", "unaffected"]
ModelId = Literal["1", "2", "3"]


class ModelVersion(BaseModel):
    version: str
    label: str
    introduced: str
    stateless_with_s: str
    summary: str
    reason: str
    evidence: list[str] = Field(default_factory=list)
    scope: str
    not_extended_to: str | None = None
    # Experiments the version was derived from, and the experiments reserved to test it independently.
    derived_from: list[str] = Field(default_factory=list)
    holdout: list[str] = Field(default_factory=list)


MODEL_VERSIONS: dict[str, ModelVersion] = {m.version: m for m in [
    ModelVersion(
        version="1", label="v1: original reading of -s", introduced="2026-12-11",
        stateless_with_s="unaffected (certain), for stop -s and restart -s",
        summary="Reads 'slmctl -s: ignore any stateless dependencies when stopping components' as "
                "'leave stateless dependents alone'. With -s, a stateless edge never propagates.",
        reason="Initial interpretation of the slmctl reference before any runtime evidence existed.",
        scope="All configurations (static reading of the documentation).",
    ),
    ModelVersion(
        version="2", label="v2: restart -s revised from evidence", introduced="2026-12-12",
        stateless_with_s="restart -s: possible (Q-STATELESS-WITH-S). stop -s: unaffected, as in v1.",
        summary="For restart -s, components that reach the target only through stateless edges are "
                "'possible' instead of 'unaffected', so the model no longer claims certainty it does not have.",
        reason="Experiment E2 (3 runs, QNX 8.0.0 x86_64 VirtualBox target, baseline.xml sha256 71e62054e80d) "
               "observed slmctl \"restart -s cg_logger\" stopping and restarting all four stateless "
               "dependents, which v1 predicted would keep running. One configuration on one target is not "
               "enough to make 'affected' certain, so v2 marks the outcome as conditional and cites the evidence.",
        evidence=["E2"],
        scope="restart -s only. Other operations and flags are unchanged from v1.",
        not_extended_to="stop -s: no stop -s experiment had been run, so v2 keeps the v1 reading and flags "
                        "it (Q-STATELESS-STOP-S, experiments E6a-E6d).",
        derived_from=["E2"],
    ),
    ModelVersion(
        version="3", label="v3: stop -s revised from evidence", introduced="2026-12-12",
        stateless_with_s="restart -s and stop -s: possible (Q-STATELESS-WITH-S, Q-STATELESS-STOP-S).",
        summary="For stop -s, as already for restart -s, components that reach the target only through "
                "stateless edges are 'possible' instead of 'unaffected'. Session edges, plain stop and plain "
                "restart are unchanged.",
        reason="Experiments E6b and E6d (3 runs each, QNX 8.0.0 x86_64 VirtualBox target, baseline.xml and "
               "mixed.xml) observed slmctl \"stop -s\" stopping every stateless dependent, which v2 predicted "
               "would keep running. Across E2, E4, E5b, E6b and E6d, -s made stateless edges propagate for both "
               "operations. Three configurations on one target are still not enough to make 'affected' certain, "
               "so v3 marks the outcome as conditional and cites the evidence.",
        evidence=["E2", "E4", "E5b", "E6b", "E6d"],
        scope="stop -s and restart -s. Plain stop, plain restart, session edges and depends without a state "
              "attribute are unchanged from v2.",
        derived_from=["E2", "E4", "E5b", "E6b", "E6d"],
        holdout=["E9a", "E9b", "E9c", "E9d"],
    ),
]}
CURRENT_MODEL: ModelId = "3"
ORIGINAL_MODEL: ModelId = "1"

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
    model_version: str = CURRENT_MODEL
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


def _stateless_with_s_possible(operation: Operation, model: str) -> bool:
    """v2: restart -s may stop stateless dependents (E2); stop -s unchanged. v3: stop -s too (E6b, E6d)."""
    if model == "1":
        return False
    return operation == "restart" or model != "2"


def _propagates(state: str, ignore_stateless: bool, upper: bool, operation: Operation = "restart",
                model: str = CURRENT_MODEL) -> bool:
    if state == "session":
        return True
    if state == "stateless":
        if not ignore_stateless:
            return upper
        return upper and _stateless_with_s_possible(operation, model)
    # unspecified
    return upper


def _reach(g, target: str, ignore_stateless: bool, upper: bool, operation: Operation = "restart",
           model: str = CURRENT_MODEL) -> dict[str, list[PathEdge]]:
    """BFS from target over reverse edges (prerequisite -> dependents). Returns shortest path per node."""
    paths: dict[str, list[PathEdge]] = {target: []}
    queue = deque([target])
    while queue:
        cur = queue.popleft()
        for dependent in sorted(g.predecessors(cur)):
            if dependent in paths or g.nodes[dependent].get("missing"):
                continue
            state = g.edges[dependent, cur]["state"]
            if _propagates(state, ignore_stateless, upper, operation, model):
                paths[dependent] = paths[cur] + [PathEdge(dependent=dependent, prerequisite=cur, state=state)]
                queue.append(dependent)
    return paths


Q_STATELESS = "Q-STATELESS-NO-S"
Q_STATELESS_S = "Q-STATELESS-WITH-S"
Q_STATELESS_STOP_S = "Q-STATELESS-STOP-S"
Q_DEFAULT = "Q-DEFAULT-STATE"


def _conditions(path: list[PathEdge], ignore_stateless: bool,
                operation: Operation = "restart", model: str = CURRENT_MODEL) -> tuple[list[str], list[str]]:
    conds: list[str] = []
    qids: list[str] = []
    for e in path:
        if e.state == "stateless" and not ignore_stateless:
            conds.append(
                f"Only if stateless dependents are stopped when -s is not given "
                f"({e.dependent} → {e.prerequisite} is stateless)."
            )
            qids.append(Q_STATELESS)
        elif e.state == "stateless" and operation == "stop":
            conds.append(
                f"Only if stop -s stops stateless dependents, as observed in experiments E6b and E6d for two "
                f"configurations on one QNX 8.0 target ({e.dependent} → {e.prerequisite} is stateless)."
            )
            qids.append(Q_STATELESS_STOP_S)
        elif e.state == "stateless":
            seen = ("experiment E2 for one configuration" if model == "2"
                    else "experiments E2, E4 and E5b for three configurations")
            conds.append(
                f"Only if restart -s stops stateless dependents, as observed in {seen} on one QNX 8.0 target "
                f"({e.dependent} → {e.prerequisite} is stateless)."
            )
            qids.append(Q_STATELESS_S)
        elif e.state == "unspecified":
            conds.append(
                f"Only if a depend without a state attribute behaves as session "
                f"({e.dependent} → {e.prerequisite})."
            )
            qids.append(Q_DEFAULT)
    return conds, sorted(set(qids))


def predict(cfg: SlmConfig, target: str, operation: Operation = "restart", ignore_stateless: bool = False,
            model: str = CURRENT_MODEL) -> ImpactPrediction:
    if model not in MODEL_VERSIONS:
        raise ValueError(f"Unknown prediction model version {model!r}")
    if target not in cfg.components:
        raise KeyError(f"Component '{target}' is not defined in {cfg.source}")
    g = build_graph(cfg)
    lower = _reach(g, target, ignore_stateless, upper=False, operation=operation, model=model)
    upper = _reach(g, target, ignore_stateless, upper=True, operation=operation, model=model)
    # stop -s under v2: show where the restart -s observation would apply, without applying it.
    flagged: set[str] = set()
    if model == "2" and operation == "stop" and ignore_stateless:
        flagged = set(_reach(g, target, True, upper=True, operation="restart", model=model)) - set(upper)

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
            conds, qids = _conditions(path, ignore_stateless, operation, model)
            impacts.append(ComponentImpact(name=name, outcome="possible", path=path,
                                           conditions=conds, question_ids=qids, notes=notes))
        else:
            if name in flagged:
                notes.append("restart -s stopped stateless dependents in experiment E2; that observation is not "
                             "extended to stop -s without stop -s evidence (Q-STATELESS-STOP-S).")
            impacts.append(ComponentImpact(name=name, outcome="unaffected", notes=notes,
                                           question_ids=[Q_STATELESS_STOP_S] if name in flagged else []))

    return ImpactPrediction(
        model_version=model,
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
            ignore_stateless: bool = False, model: str = CURRENT_MODEL) -> ImpactComparison:
    bp = predict(base, target, operation, ignore_stateless, model) if target in base.components else None
    up = predict(upd, target, operation, ignore_stateless, model) if target in upd.components else None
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
