"""Plain-text and Markdown rendering for the CLI and CI (e.g. GitHub step summaries)."""

from __future__ import annotations

from .analysis import PairAnalysis
from .impact import ImpactPrediction

ICON = {"pass": "✅", "warn": "⚠️", "fail": "❌"}


def _fmt(v) -> str:
    if v is None:
        return "—"
    if isinstance(v, dict):
        return ", ".join(f"{k}={val}" for k, val in v.items())
    if isinstance(v, list):
        return ", ".join(map(str, v)) or "—"
    return str(v)


def pair_markdown(a: PairAnalysis) -> str:
    out = ["## QNX ChangeGuard review", ""]
    out.append(f"**Result:** {'PASS' if a.passed else 'FAIL'}  ")
    out.append(f"Baseline `{a.baseline.source}` (`{a.baseline.sha256[:12]}`) → "
               f"updated `{a.updated.source}` (`{a.updated.sha256[:12]}`)  ")
    out.append(f"Restart mode analysed: `slmctl restart{' -s' if a.ignore_stateless else ''}` · provenance: static prediction")
    out += ["", "### Checks", "", "| | Check | Detail |", "|---|---|---|"]
    for c in a.checks:
        detail = "<br>".join(c.detail[:5]) + (f"<br>…{len(c.detail) - 5} more" if len(c.detail) > 5 else "")
        out.append(f"| {ICON[c.status]} | {c.id}{'' if c.enforced else ' (advisory)'} | {detail or '—'} |")

    out += ["", f"### Changes ({len(a.diff.changes)})", ""]
    if a.diff.changes:
        out += ["| Significance | Kind | Component | Field | Before | After |", "|---|---|---|---|---|---|"]
        for c in a.diff.changes:
            out.append(f"| {c.significance} | {c.kind} | `{c.component}` | {c.field or c.scope} | "
                       f"{_fmt(c.before)} | {_fmt(c.after)} |")
    else:
        out.append("No semantic changes.")

    if a.blast_radius:
        out += ["", "### Restart blast radius (dependents affected: certain + possible)", "",
                "| Component | Baseline | Updated | |", "|---|---|---|---|"]
        for r in a.blast_radius:
            b = "—" if r.baseline_certain is None else f"{r.baseline_certain} + {r.baseline_possible}"
            u = "—" if r.updated_certain is None else f"{r.updated_certain} + {r.updated_possible}"
            out.append(f"| `{r.target}` | {b} | {u} | {'⬆️ increased' if r.increased else ''} |")
        out += ["", "_\"possible\" = affected only under an undocumented reading of SLM semantics "
                    "(stateless propagation without `-s`, or a depend without `state`)._"]

    issues = a.updated.issues
    if issues:
        out += ["", "### Diagnostics (updated configuration)", ""]
        for i in issues:
            loc = f" (line {i.line})" if i.line else ""
            out.append(f"- **{i.severity.value}** `{i.code}`{loc}: {i.message}")
    out += ["", "_Static analysis only. It does not prove production safety or real-time behaviour._"]
    return "\n".join(out) + "\n"


def pair_text(a: PairAnalysis) -> str:
    lines = [f"QNX ChangeGuard review: {'PASS' if a.passed else 'FAIL'}",
             f"  baseline {a.baseline.source} sha256={a.baseline.sha256[:12]}",
             f"  updated  {a.updated.source} sha256={a.updated.sha256[:12]}", "", "Checks:"]
    for c in a.checks:
        lines.append(f"  [{c.status.upper():4}] {c.id}{'' if c.enforced else ' (advisory)'}")
        for d in c.detail:
            lines.append(f"         - {d}")
    lines += ["", f"Changes ({len(a.diff.changes)}):"]
    for c in a.diff.changes:
        lines.append(f"  {c.significance:6} {c.kind:8} {c.component} {c.field or c.scope}: "
                     f"{_fmt(c.before)} -> {_fmt(c.after)}")
    return "\n".join(lines) + "\n"


def impact_text(p: ImpactPrediction) -> str:
    lines = [f"Static prediction for: {p.command} (prediction model v{p.model_version})",
             f"  config {p.config_source} sha256={p.config_sha256[:12]}", ""]
    for c in p.components:
        path = " ⇐ ".join([p.target] + [e.dependent + f"[{e.state}]" for e in c.path]) if c.path else ""
        lines.append(f"  {c.outcome:10} {c.name}  {path}")
        for cond in c.conditions:
            lines.append(f"             condition: {cond}")
        for n in c.notes:
            lines.append(f"             note: {n}")
    return "\n".join(lines) + "\n"
