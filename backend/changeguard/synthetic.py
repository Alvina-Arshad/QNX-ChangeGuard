"""SYNTHETIC raw experiment generator: for tests and the Test Lab validation self-test ONLY.

Produces a directory in the exact cg_experiment.sh format, with ``META synthetic 1``,
so the importer marks the bundle ``provenance="synthetic"``. The API refuses to
store synthetic bundles as runtime evidence. Nothing here talks to QNX.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from .slm import parse_config

Behaviour = Literal["restart", "keep", "stop", "absent", "disagree"]


def write_synthetic_raw(directory: str | Path, config_xml: str, config_name: str, target: str,
                        behaviour: dict[str, Behaviour], operation: str = "restart",
                        ignore_stateless: bool = False, post_result: str = "stable",
                        experiment_id: str = "synthetic-1") -> Path:
    d = Path(directory)
    (d / "events").mkdir(parents=True, exist_ok=True)
    cfg = parse_config(config_xml.encode(), source=config_name)
    t0 = 1_700_000_000_000
    rows: list[list[str]] = [
        ["META", "schema", "changeguard.raw/v1"], ["META", "synthetic", "1"],
        ["META", "experiment_id", experiment_id], ["META", "config_name", config_name],
        ["META", "operation", operation], ["META", "target_component", target],
        ["META", "ignore_stateless", "1" if ignore_stateless else "0"],
        ["META", "uname", "SYNTHETIC (no QNX target involved)"],
        ["PHASE", str(t0), "pre", "begin", ""], ["PHASE", str(t0 + 1000), "pre", "end", "stable"],
        ["PHASE", str(t0 + 2000), "operation", "begin", ""],
    ]
    pre_lines, post_lines = [], []
    events: dict[str, list[str]] = {}
    for i, (name, comp) in enumerate(sorted(cfg.components.items())):
        b = behaviour.get(name, "keep")
        pid_pre, pid_post = 1000 + i, 2000 + i
        cmd = comp.command or name
        ev = events.setdefault(name, [])
        if b != "absent":
            pre_lines.append(f"{cmd} ACTIVE DONE {pid_pre}")
            ev.append(f"{t0 - 5000}\t0\t{pid_pre}\t900\tSTART\targv0={cmd}")
        if b == "restart":
            post_lines.append(f"{cmd} ACTIVE DONE {pid_post}")
            ev.append(f"{t0 + 2100 + i}\t0\t{pid_pre}\t900\tSTOP\tsignal=15")
            ev.append(f"{t0 + 2300 + i}\t0\t{pid_post}\t900\tSTART\targv0={cmd}")
        elif b == "keep":
            post_lines.append(f"{cmd} ACTIVE DONE {pid_pre}")
        elif b == "stop":
            ev.append(f"{t0 + 2100 + i}\t0\t{pid_pre}\t900\tSTOP\tsignal=15")
        elif b == "disagree":  # slmctl shows a new PID, the service logged nothing
            post_lines.append(f"{cmd} ACTIVE DONE {pid_post}")
    rows += [
        ["CMD", "pre-active", str(t0 + 1100), str(t0 + 1150), "0", 'slmctl -n /dev/slm-changeguard active -v'],
        ["CMD", "operation", str(t0 + 2000), str(t0 + 2050), "0", f"slmctl {operation} {target}"],
        ["PHASE", str(t0 + 2060), "operation", "end", "exit=0"],
        ["PHASE", str(t0 + 2070), "post", "begin", ""], ["PHASE", str(t0 + 5000), "post", "end", post_result],
        ["CMD", "post-active", str(t0 + 5100), str(t0 + 5150), "0", 'slmctl -n /dev/slm-changeguard active -v'],
    ]
    (d / "raw.tsv").write_text("\n".join("\t".join(r) for r in rows) + "\n")
    (d / "pre-active.out").write_text("\n".join(pre_lines) + "\n")
    (d / "post-active.out").write_text("\n".join(post_lines) + "\n")
    (d / "operation.out").write_text("")
    (d / "config.xml").write_text(config_xml)
    (d / "DONE").write_text("exit=0\n")
    for name, lines in events.items():
        if lines:
            (d / "events" / f"{name}.events").write_text("\n".join(lines) + "\n")
    return d
