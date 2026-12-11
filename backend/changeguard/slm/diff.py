"""Semantic diff between two SLM configurations.

Components are matched by ``name``; dependencies by target. Every change gets a
significance and a short, documentation-grounded note on why it matters.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from .model import Component, Issue, SlmConfig

Kind = Literal["added", "removed", "modified"]
Scope = Literal["component", "module", "dependency", "field"]
Significance = Literal["high", "medium", "low"]

FIELD_INFO: dict[str, tuple[Significance, str]] = {
    "command": ("high", "Executable changes take effect the next time slm starts the component."),
    "launch": ("high", "Launch options change how slm spawns the process (builtin/critical/pathname/session)."),
    "args": ("medium", "Arguments take effect the next time slm starts the component."),
    "priority": ("high", "Scheduling priority/policy affects real-time behaviour."),
    "repair": ("high", "Changes the recovery action slm takes when the process terminates abnormally."),
    "waitfor": ("medium", "Changes the readiness condition slm waits for before starting dependents."),
    "stop": ("medium", "Changes how slm terminates the process (signal, child handling, timeout)."),
    "runmask": ("medium", "Changes CPU affinity of the process."),
    "user": ("medium", "Changes the credentials the process runs with."),
    "groups": ("medium", "Changes supplementary groups."),
    "type": ("medium", "Changes the security type label."),
    "abilities": ("medium", "Changes procmgr abilities granted to the process."),
    "rlimit": ("medium", "Changes resource limits."),
    "envvars": ("low", "Environment changes take effect on next start."),
    "cd": ("low", "Working directory changes take effect on next start."),
    "debug": ("low", "Alternate debug arguments (used only in debug mode)."),
    "stdin": ("low", "I/O redirection."),
    "stdout": ("low", "I/O redirection."),
    "stderr": ("low", "I/O redirection."),
    "tty": ("low", "Session terminal."),
}


class Change(BaseModel):
    kind: Kind
    scope: Scope
    component: str | None = None
    field: str | None = None
    before: Any = None
    after: Any = None
    significance: Significance
    note: str
    line_before: int | None = None
    line_after: int | None = None


class IssueDelta(BaseModel):
    new: list[Issue] = Field(default_factory=list)
    resolved: list[Issue] = Field(default_factory=list)
    persisting: list[Issue] = Field(default_factory=list)


class ConfigDiff(BaseModel):
    baseline_sha256: str
    updated_sha256: str
    baseline_source: str
    updated_source: str
    changes: list[Change]
    issues: IssueDelta
    summary: dict[str, int]


_STRENGTH = {"stateless": 0, "unspecified": 1, "session": 2}


def _effective_depends(comp) -> dict:
    """One dependency per target; a repeated depend keeps its strongest state (as graph.build_graph does)."""
    out: dict = {}
    for d in comp.depends:
        if d.target not in out or _STRENGTH.get(d.state, 1) > _STRENGTH.get(out[d.target].state, 1):
            out[d.target] = d
    return out


def _field_value(comp: Component, field: str) -> Any:
    v = getattr(comp, field)
    if v is None:
        return None
    if hasattr(v, "model_dump"):
        return v.model_dump(exclude_none=True)
    return v


def _issue_key(i: Issue) -> tuple:
    return (i.severity, i.code, i.component, i.message)


def diff_configs(base: SlmConfig, upd: SlmConfig) -> ConfigDiff:
    changes: list[Change] = []

    for name in sorted(set(upd.components) - set(base.components)):
        c = upd.components[name]
        changes.append(Change(kind="added", scope="component", component=name, after=c.command,
                              significance="high", line_after=c.line,
                              note="New component: slm will launch it when its module/system is started."))
    for name in sorted(set(base.components) - set(upd.components)):
        c = base.components[name]
        changes.append(Change(kind="removed", scope="component", component=name, before=c.command,
                              significance="high", line_before=c.line,
                              note="Component removed: anything that depends on it can no longer start."))

    for name in sorted(set(base.components) & set(upd.components)):
        b, u = base.components[name], upd.components[name]
        for field, (sig, note) in FIELD_INFO.items():
            bv, uv = _field_value(b, field), _field_value(u, field)
            if bv != uv:
                kind: Kind = "added" if bv in (None, []) else "removed" if uv in (None, []) else "modified"
                changes.append(Change(kind=kind, scope="field", component=name, field=field, before=bv, after=uv,
                                      significance=sig, note=note, line_before=b.line, line_after=u.line))
        bd, ud = _effective_depends(b), _effective_depends(u)
        for t in sorted(set(ud) - set(bd)):
            changes.append(Change(kind="added", scope="dependency", component=name, field="depend",
                                  after={"target": t, "state": ud[t].state}, significance="high",
                                  line_after=ud[t].line,
                                  note=_dep_note("added", name, t, ud[t].state)))
        for t in sorted(set(bd) - set(ud)):
            changes.append(Change(kind="removed", scope="dependency", component=name, field="depend",
                                  before={"target": t, "state": bd[t].state}, significance="high",
                                  line_before=bd[t].line,
                                  note=_dep_note("removed", name, t, bd[t].state)))
        for t in sorted(set(bd) & set(ud)):
            if bd[t].state != ud[t].state:
                changes.append(Change(kind="modified", scope="dependency", component=name, field="depend.state",
                                      before={"target": t, "state": bd[t].state},
                                      after={"target": t, "state": ud[t].state}, significance="high",
                                      line_before=bd[t].line, line_after=ud[t].line,
                                      note=f"{name} → {t} changes from {bd[t].state} to {ud[t].state}: this changes "
                                           f"whether {name} is stopped when {t} is stopped or restarted."))

    for name in sorted(set(base.modules) | set(upd.modules)):
        bm, um = base.modules.get(name), upd.modules.get(name)
        if bm is None:
            changes.append(Change(kind="added", scope="module", component=name, after=um.members,
                                  significance="medium", note="New module."))
        elif um is None:
            changes.append(Change(kind="removed", scope="module", component=name, before=bm.members,
                                  significance="medium", note="Module removed."))
        elif bm.members != um.members:
            changes.append(Change(kind="modified", scope="module", component=name, field="members",
                                  before=bm.members, after=um.members, significance="medium",
                                  note="Module membership changed: affects slm -s/-x and slmctl operations on the module."))

    bkeys = {_issue_key(i): i for i in base.issues}
    ukeys = {_issue_key(i): i for i in upd.issues}
    issues = IssueDelta(
        new=[ukeys[k] for k in ukeys if k not in bkeys],
        resolved=[bkeys[k] for k in bkeys if k not in ukeys],
        persisting=[ukeys[k] for k in ukeys if k in bkeys],
    )
    summary = {
        "added": sum(c.kind == "added" for c in changes),
        "removed": sum(c.kind == "removed" for c in changes),
        "modified": sum(c.kind == "modified" for c in changes),
        "high": sum(c.significance == "high" for c in changes),
        "dependency_changes": sum(c.scope == "dependency" for c in changes),
        "new_errors": sum(i.severity == "error" for i in issues.new),
    }
    return ConfigDiff(baseline_sha256=base.sha256, updated_sha256=upd.sha256, baseline_source=base.source,
                      updated_source=upd.source, changes=changes, issues=issues, summary=summary)


def _dep_note(kind: str, comp: str, target: str, state: str) -> str:
    if kind == "added":
        tail = {
            "session": f"{comp} will now be stopped whenever {target} is stopped or restarted.",
            "stateless": f"{comp} now waits for {target} at startup but is documented as unaffected by its restarts.",
            "unspecified": "No state attribute: restart propagation is undocumented.",
        }[state]
        return f"New {state} dependency {comp} → {target}. {tail}"
    return f"Removed {state} dependency {comp} → {target}: {comp} no longer waits for {target} at startup" + (
        f" and is no longer stopped when {target} restarts." if state == "session" else ".")
