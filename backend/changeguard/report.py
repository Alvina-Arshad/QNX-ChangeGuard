"""Engineering review report (Markdown and standalone HTML) from one data model."""

from __future__ import annotations

import html
from datetime import datetime, timezone

from . import __version__
from .analysis import PairAnalysis
from .impact import predict
from .references import SOURCES, fact
from .uncertainty import question_status
from .validation import ValidationResult

Block = tuple  # ("p", text) | ("table", headers, rows) | ("list", items) | ("note", text)


def build_sections(a: PairAnalysis, validations: list[ValidationResult], bundles_meta: list[dict],
                   focus_target: str | None = None) -> list[tuple[str, list[Block]]]:
    secs: list[tuple[str, list[Block]]] = []
    runtime = [v for v in validations if v.provenance == "runtime"]

    secs.append(("Summary", [
        ("table", ["Item", "Value"], [
            ["Review result", "PASS" if a.passed else "FAIL"],
            ["Baseline", f"{a.baseline.source} (sha256 {a.baseline.sha256})"],
            ["Updated", f"{a.updated.source} (sha256 {a.updated.sha256})"],
            ["Restart mode analysed", f"slmctl restart{' -s' if a.ignore_stateless else ''}"],
            ["Changes", str(len(a.diff.changes))],
            ["Errors in updated config", str(len(a.updated.errors))],
            ["Runtime experiments considered", str(len(runtime)) if runtime else "0 (runtime validation pending)"],
        ]),
        ("note", "Static predictions, synthetic examples and runtime evidence are reported separately. "
                 "Nothing in this report establishes production safety or real-time behaviour."),
    ]))
    secs.append(("Quality gates", [("table", ["Check", "Status", "Enforced", "Detail"],
                                    [[c.id, c.status.upper(), "yes" if c.enforced else "advisory",
                                      "; ".join(c.detail) or "-"] for c in a.checks])]))
    secs.append(("Configuration changes", [
        ("table", ["Significance", "Kind", "Component", "Field", "Before", "After", "Why it matters"],
         [[c.significance, c.kind, c.component or "", c.field or c.scope, _v(c.before), _v(c.after), c.note]
          for c in a.diff.changes]) if a.diff.changes else ("p", "No semantic changes."),
        ("list", [f"New: {i.code}: {i.message}" for i in a.diff.issues.new]
         + [f"Fixed: {i.code}: {i.message}" for i in a.diff.issues.resolved]
         + [f"Persisting: {i.code}: {i.message}" for i in a.diff.issues.persisting]
         or ["No diagnostics changed."]),
    ]))
    secs.append(("Dependency relationships (updated configuration)", [
        ("table", ["Dependent", "Prerequisite", "State", "Meaning"],
         [[e["source"], e["target"], e["state"], e["explanation"]] for e in a.updated_graph["edges"]]),
        ("p", "Cycles: " + ("; ".join(" → ".join(c) for c in a.updated_graph["cycles"]) or "none")),
    ]))
    secs.append(("Restart impact predictions", [
        ("table", ["Component", "Baseline certain+possible", "Updated certain+possible", "Increased"],
         [[r.target, _rad(r.baseline_certain, r.baseline_possible), _rad(r.updated_certain, r.updated_possible),
           "yes" if r.increased else ""] for r in a.blast_radius]),
    ]))
    if focus_target and focus_target in a.updated.components:
        p = predict(a.updated, focus_target, "restart", a.ignore_stateless)
        secs[-1][1].append(("table", ["Component", "Outcome", "Dependency path", "Conditions"],
                            [[c.name, c.outcome,
                              " ⇐ ".join([focus_target] + [f"{e.dependent}[{e.state}]" for e in c.path]),
                              "; ".join(c.conditions)] for c in p.components]))

    if runtime:
        blocks: list[Block] = []
        for v in runtime:
            blocks.append(("p", f"Experiment {v.experiment_id}: {v.command}. Status {v.status.upper()}. Config "
                                f"{v.config_sha256[:12]}. Stability pre={v.stability['pre']} post={v.stability['post']}."))
            blocks.append(("table", ["Component", "Predicted", "Observed", "Verdict", "PID before → after", "Basis"],
                           [[c.component, c.predicted, c.observed, c.verdict,
                             f"{c.observation.pre_pid} → {c.observation.post_pid}", " ".join(c.observation.basis)]
                            for c in v.components]))
        secs.append(("Runtime observations and validation", blocks))
    else:
        secs.append(("Runtime observations and validation",
                     [("p", "Runtime validation pending: no QNX runtime evidence has been imported.")]))

    qs = question_status(validations, bundles_meta)
    secs.append(("Documentation uncertainties", [
        ("table", ["Question", "Status", "Summary"], [[f"{q.question.id}: {q.question.question}", q.status, q.summary]
                                                       for q in qs])]))
    secs.append(("Assumptions", [("list", a.blast_radius and [
        "All components are assumed running before an operation.",
        "Prediction covers SLM:depend propagation only; crashes, repair policies and application reconnect logic "
        "are not modelled.",
        "Editing a configuration does not restart running components.",
        "'Possible' outcomes depend on undocumented behaviour and are listed with their conditions.",
        "Runtime results apply only to the tested configuration and target.",
    ] or ["Configuration could not be analysed."])]))
    facts = sorted({f for q in qs for f in q.question.facts} | {"F-SESSION", "F-STATELESS", "F-RESTART-SEQ", "F-S-FLAG"})
    secs.append(("References", [
        ("list", [f"{fact(f)['id']}: {fact(f)['statement']} ({fact(f)['url']})" for f in facts]),
        ("list", [f"{s['title']}: {s['url']}" for s in SOURCES.values()]),
    ]))
    return secs


def _v(v) -> str:
    if v is None:
        return "-"
    if isinstance(v, dict):
        return ", ".join(f"{k}={x}" for k, x in v.items())
    if isinstance(v, list):
        return ", ".join(map(str, v))
    return str(v)


def _rad(c, p) -> str:
    return "-" if c is None else f"{c} + {p}"


def _header() -> tuple[str, str]:
    return "QNX ChangeGuard engineering review", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def to_markdown(sections) -> str:
    title, ts = _header()
    out = [f"# {title}", "", f"Generated {ts} by ChangeGuard {__version__}.", ""]
    for name, blocks in sections:
        out += [f"## {name}", ""]
        for b in blocks:
            if b[0] == "p":
                out += [b[1], ""]
            elif b[0] == "note":
                out += [f"> {b[1]}", ""]
            elif b[0] == "list":
                out += [f"- {i}" for i in b[1]] + [""]
            elif b[0] == "table":
                out.append("| " + " | ".join(b[1]) + " |")
                out.append("|" + "---|" * len(b[1]))
                for r in b[2]:
                    out.append("| " + " | ".join(str(x).replace("|", "\\|").replace("\n", " ") for x in r) + " |")
                out.append("")
    return "\n".join(out)


CSS = """
body{font:14px/1.5 -apple-system,Segoe UI,Inter,sans-serif;color:#0f172a;max-width:1100px;margin:32px auto;padding:0 24px}
h1{font-size:24px;margin:0} .meta{color:#475569;margin:4px 0 24px} h2{font-size:17px;margin:28px 0 8px;
border-bottom:1px solid #cbd5e1;padding-bottom:4px} table{border-collapse:collapse;width:100%;margin:8px 0;font-size:12.5px}
th,td{border:1px solid #e2e8f0;padding:5px 8px;text-align:left;vertical-align:top} th{background:#f1f5f9}
.note{background:#fefce8;border-left:3px solid #ca8a04;padding:8px 12px} code{font-family:ui-monospace,Menlo,monospace}
@media print{body{margin:0}}
"""


def to_html(sections) -> str:
    title, ts = _header()
    e = html.escape
    out = [f"<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><title>{e(title)}</title>"
           f"<style>{CSS}</style></head><body><h1>{e(title)}</h1><p class='meta'>Generated {e(ts)} by ChangeGuard "
           f"{e(__version__)}</p>"]
    for name, blocks in sections:
        out.append(f"<h2>{e(name)}</h2>")
        for b in blocks:
            if b[0] == "p":
                out.append(f"<p>{e(b[1])}</p>")
            elif b[0] == "note":
                out.append(f"<p class='note'>{e(b[1])}</p>")
            elif b[0] == "list":
                out.append("<ul>" + "".join(f"<li>{e(str(i))}</li>" for i in b[1]) + "</ul>")
            elif b[0] == "table":
                out.append("<table><thead><tr>" + "".join(f"<th>{e(h)}</th>" for h in b[1]) + "</tr></thead><tbody>"
                           + "".join("<tr>" + "".join(f"<td>{e(str(x))}</td>" for x in r) + "</tr>" for r in b[2])
                           + "</tbody></table>")
    out.append("</body></html>")
    return "".join(out)
