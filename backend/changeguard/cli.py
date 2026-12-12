"""ChangeGuard command-line interface.

Exit codes: 0 = passed, 1 = an enforced check failed / config invalid, 2 = usage or I/O error.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from .analysis import ALL_CHECKS, DEFAULT_FAIL_ON, analyze_pair
from .impact import CURRENT_MODEL, MODEL_VERSIONS, predict
from .render import impact_text, pair_markdown, pair_text
from .slm import parse_config


def _load(path: str):
    p = Path(path)
    return parse_config(p.read_bytes(), source=str(p))


def _emit(text: str, output: str | None) -> None:
    if output:
        Path(output).write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)


def cmd_check(args) -> int:
    cfg = _load(args.config)
    if args.format == "json":
        _emit(cfg.model_dump_json(indent=2) + "\n", args.output)
    else:
        lines = [f"{cfg.source}: {'valid' if cfg.valid else 'INVALID'} "
                 f"({len(cfg.components)} components, {len(cfg.modules)} modules, sha256={cfg.sha256[:12]})"]
        for i in cfg.issues:
            loc = f":{i.line}" if i.line else ""
            lines.append(f"  {i.severity.value:7} {i.code}{loc} {i.message}")
        _emit("\n".join(lines) + "\n", args.output)
    return 0 if cfg.valid else 1


def cmd_review(args) -> int:
    fail_on = [c.strip() for c in args.fail_on.split(",") if c.strip()] if args.fail_on else []
    analysis = analyze_pair(_load(args.baseline), _load(args.updated), args.ignore_stateless, fail_on)
    if args.format == "json":
        _emit(analysis.model_dump_json(indent=2) + "\n", args.output)
    elif args.format == "markdown":
        _emit(pair_markdown(analysis), args.output)
    else:
        _emit(pair_text(analysis), args.output)
    return 0 if analysis.passed else 1


def cmd_impact(args) -> int:
    cfg = _load(args.config)
    pred = predict(cfg, args.component, args.operation, args.ignore_stateless, args.model)
    _emit(pred.model_dump_json(indent=2) + "\n" if args.format == "json" else impact_text(pred), args.output)
    return 0


def cmd_evidence_import(args) -> int:
    from .evidence import dump_bundle, import_raw

    bundle = import_raw(args.directory)
    _emit(dump_bundle(bundle) + "\n", args.output)
    print(f"{bundle.provenance} evidence {bundle.experiment_id}: {len(bundle.service_events)} lifecycle events, "
          f"{len(bundle.samples)} samples, {len(bundle.import_warnings)} import warnings", file=sys.stderr)
    return 0


def cmd_evidence_validate(args) -> int:
    from .evidence import load_bundle
    from .validation import validate

    v = validate(load_bundle(Path(args.bundle).read_text(encoding="utf-8")), args.model)
    if args.format == "json":
        _emit(v.model_dump_json(indent=2) + "\n", args.output)
    else:
        lines = [f"{v.provenance.upper()} experiment {v.experiment_id}: {v.command}: {v.status.upper()} "
                 f"(prediction model v{v.model_version})",
                 f"  config sha256={v.config_sha256[:12]} stability={v.stability}", ""]
        for c in v.components:
            lines.append(f"  {c.verdict:20} {c.component:14} predicted={c.predicted:10} observed={c.observed}")
            for b in c.observation.basis:
                lines.append(f"{'':24}{b}")
        lines.append("")
        for q in v.questions:
            lines.append(f"  {q.question_id}: {q.status}. {q.detail}")
        lines += ["", *[f"  note: {c}" for c in v.caveats]]
        _emit("\n".join(lines) + "\n", args.output)
    return 0 if v.status == "consistent" else 1


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _bundles(directory: str):
    from .evidence import load_bundle

    return [load_bundle(f.read_text(encoding="utf-8")) for f in sorted(Path(directory).glob("*.json"))]


def cmd_experiments_preregister(args) -> int:
    from .experiments import load_plan, load_predictions, preregister, series

    out = Path(args.output)
    existing = load_predictions(out) if out.exists() else None
    if out.exists() and existing is None:
        raise ValueError(f"{out} exists but is not a ChangeGuard predictions file")
    run_series = {series(b.experiment_id) for b in _bundles(args.evidence) if b.provenance == "runtime"}
    data, added = preregister(load_plan(args.plan), Path(args.configs), existing, run_series)
    out.write_text(json.dumps(data, indent=2, sort_keys=False) + "\n", encoding="utf-8")
    kept = len(data["conditions"]) - len(added)
    print(f"recorded predictions for {', '.join(added) or 'no new conditions'}; {kept} existing entries unchanged",
          file=sys.stderr)
    late = [a for a in added if data["conditions"][a]["recorded_after_runs"]]
    if late:
        print(f"note: {', '.join(late)} already had runtime evidence; marked recorded_after_runs", file=sys.stderr)
    return 0


def cmd_experiments_matrix(args) -> int:
    from .experiments import load_plan, load_predictions, matrix

    m = matrix(_bundles(args.evidence), load_plan(args.plan), Path(args.configs), load_predictions(args.predictions))
    if args.format == "json":
        _emit(json.dumps(m, indent=2) + "\n", args.output)
        return 0
    lines = [f"{m['summary']['conditions_run']}/{m['summary']['conditions']} conditions run, "
             f"{m['summary']['runs']} runs (model v{m['current_model']}; v{m['original_model']} in brackets)", ""]
    for c in m["conditions"]:
        lines.append(f"{c['id']:5} {c['status']:15} {c['command']:36} {c['config']}")
        for x in c["components"]:
            obs = ", ".join(f"{k} x{v}" for k, v in x["observed"].items()) or "-"
            cl = x["classification"]
            lines.append(f"{'':6}{x['component']:13} {cl[m['current_model']]:21} "
                         f"[{cl[m['original_model']]}] observed: {obs}")
    lines.append("")
    for k in m["comparisons"]:
        state = f"{k['differences']} difference(s)" if k["available"] else f"waiting for {', '.join(k['missing'])}"
        lines.append(f"{k['a']:4} vs {k['b']:4} {k['title']}: {state}")
    _emit("\n".join(lines) + "\n", args.output)
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="changeguard", description="Predict, validate and explain QNX SLM configuration changes.")
    sub = p.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("check", help="Parse and validate one SLM configuration")
    c.add_argument("config")
    c.add_argument("--format", choices=["text", "json"], default="text")
    c.add_argument("-o", "--output")
    c.set_defaults(func=cmd_check)

    r = sub.add_parser("review", help="Compare baseline and updated configurations and run CI checks")
    r.add_argument("baseline")
    r.add_argument("updated")
    r.add_argument("--fail-on", default=",".join(DEFAULT_FAIL_ON),
                   help=f"Comma-separated enforced checks; others are advisory. Available: {', '.join(ALL_CHECKS)}. "
                        "Use '' for advisory only.")
    r.add_argument("-s", "--ignore-stateless", action="store_true",
                   help="Analyse 'slmctl restart -s' (ignore stateless dependencies when stopping)")
    r.add_argument("--format", choices=["text", "markdown", "json"], default="text")
    r.add_argument("-o", "--output")
    r.set_defaults(func=cmd_review)

    i = sub.add_parser("impact", help="Predict the effect of slmctl stop/restart on one component")
    i.add_argument("config")
    i.add_argument("component")
    i.add_argument("--operation", choices=["restart", "stop"], default="restart")
    i.add_argument("-s", "--ignore-stateless", action="store_true")
    i.add_argument("--model", choices=sorted(MODEL_VERSIONS), default=CURRENT_MODEL,
                   help="Prediction model version (1 = original reading of -s, 2 = revised after experiment E2)")
    i.add_argument("--format", choices=["text", "json"], default="text")
    i.add_argument("-o", "--output")
    i.set_defaults(func=cmd_impact)

    e = sub.add_parser("evidence", help="Runtime evidence from cg_experiment.sh")
    esub = e.add_subparsers(dest="evidence_cmd", required=True)
    ei = esub.add_parser("import-raw", help="Convert a cg_experiment.sh result directory into a JSON bundle")
    ei.add_argument("directory")
    ei.add_argument("-o", "--output")
    ei.set_defaults(func=cmd_evidence_import)
    ev = esub.add_parser("validate", help="Compare a bundle's observations with the static prediction")
    ev.add_argument("bundle")
    ev.add_argument("--model", choices=sorted(MODEL_VERSIONS), default=CURRENT_MODEL,
                    help="Prediction model version to validate against (1 = original, 2 = restart -s revision, 3 = current)")
    ev.add_argument("--format", choices=["text", "json"], default="text")
    ev.add_argument("-o", "--output")
    ev.set_defaults(func=cmd_evidence_validate)

    root = _repo_root()
    x = sub.add_parser("experiments", help="Experiment plan, recorded predictions and comparison matrix")
    xsub = x.add_subparsers(dest="experiments_cmd", required=True)
    for name, func, hlp in (("preregister", cmd_experiments_preregister,
                             "Record every model's predictions for plan conditions that have none yet"),
                            ("matrix", cmd_experiments_matrix, "Compare recorded predictions with imported evidence")):
        xp = xsub.add_parser(name, help=hlp)
        xp.add_argument("--plan", default=str(root / "qnx" / "experiments" / "plan.tsv"))
        xp.add_argument("--configs", default=str(root / "qnx" / "configs"))
        xp.add_argument("--evidence", default=str(root / "evidence"), help="Directory of evidence bundles (*.json)")
        if name == "preregister":
            xp.add_argument("-o", "--output", default=str(root / "qnx" / "experiments" / "predictions.json"))
        else:
            xp.add_argument("--predictions", default=str(root / "qnx" / "experiments" / "predictions.json"))
            xp.add_argument("--format", choices=["text", "json"], default="text")
            xp.add_argument("-o", "--output")
        xp.set_defaults(func=func)

    s = sub.add_parser("serve", help="Run the web API (and built UI) on 127.0.0.1")
    s.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8000)))
    s.add_argument("--host", default="127.0.0.1",
                   help="Bind address. Keep 127.0.0.1 for the local tool; 0.0.0.0 only for the hosted public demo")
    s.set_defaults(func=cmd_serve)
    return p


def cmd_serve(args) -> int:
    import uvicorn

    if args.host not in ("127.0.0.1", "localhost", "::1") and os.environ.get("CHANGEGUARD_PUBLIC") != "1":
        print("changeguard: error: binding to a non-loopback address is only allowed in the read-only public "
              "demo mode (CHANGEGUARD_PUBLIC=1)", file=sys.stderr)
        return 2
    uvicorn.run("changeguard.api.app:create_app", factory=True, host=args.host, port=args.port)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except (OSError, KeyError, ValueError) as exc:  # EvidenceError is a ValueError
        print(f"changeguard: error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
