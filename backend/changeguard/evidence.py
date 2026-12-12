"""Runtime evidence: convert the raw output of ``qnx/scripts/cg_experiment.sh``
into a self-describing JSON bundle, and load or verify bundles.

The importer only *reads* what the target recorded. It never fills gaps with
assumed values. Anything it cannot parse is kept verbatim and reported in
``import_warnings``.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from .slm import parse_config
from .slm.model import SlmConfig

SCHEMA = "changeguard.evidence/v1"
RAW_SCHEMA = "changeguard.raw/v1"
MAX_RAW_FILE = 4 * 1024 * 1024


class SlmEntry(BaseModel):
    raw: str
    command: str | None = None
    component: str | None = None
    active: bool | None = None
    state: str | None = None
    pid: int | None = None


class Sample(BaseModel):
    phase: str
    seq: int
    ts_ms: int
    entries: list[SlmEntry] = Field(default_factory=list)
    error: str | None = None


class CommandRecord(BaseModel):
    name: str
    command: str
    start_ms: int
    end_ms: int
    exit_code: int
    stdout: str = ""
    stderr: str = ""


class Phase(BaseModel):
    name: str
    begin_ms: int | None = None
    end_ms: int | None = None
    result: str | None = None


class ServiceEvent(BaseModel):
    ts_ms: int
    mono_ms: int | None = None
    component: str
    pid: int
    ppid: int | None = None
    event: str
    detail: str = ""


class EvidenceBundle(BaseModel):
    schema_id: str = Field(SCHEMA, alias="schema")
    provenance: Literal["runtime", "synthetic"]
    experiment_id: str
    imported_at: str
    environment: dict[str, str]
    config_name: str
    config_sha256: str
    config_xml: str
    operation: str
    target_component: str
    ignore_stateless: bool
    command: str
    operation_result: CommandRecord | None = None
    phases: list[Phase] = Field(default_factory=list)
    samples: list[Sample] = Field(default_factory=list)
    commands: list[CommandRecord] = Field(default_factory=list)
    service_events: list[ServiceEvent] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    import_warnings: list[str] = Field(default_factory=list)
    raw_files: dict[str, str] = Field(default_factory=dict)
    done_status: str | None = None

    model_config = {"populate_by_name": True}

    @property
    def fingerprint(self) -> str:
        """Stable id of the bundle content (sha256 of canonical JSON)."""
        data = self.model_dump(by_alias=True, mode="json")
        return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()

    def config(self) -> SlmConfig:
        return parse_config(self.config_xml.encode(), source=f"{self.experiment_id}:{self.config_name}")

    def phase(self, name: str) -> Phase | None:
        return next((p for p in self.phases if p.name == name), None)

    def snapshot(self, name: str) -> list[SlmEntry] | None:
        """Entries parsed from a recorded query command (e.g. 'pre-active'), or None if absent."""
        rec = next((c for c in self.commands if c.name == name), None)
        if rec is None:
            return None
        entries = [e for e in (_parse_slm_line(line) for line in rec.stdout.splitlines()) if e is not None]
        _assign(entries, command_map(self.config()))
        return entries


class EvidenceError(ValueError):
    pass


# ---------------------------------------------------------------- parsing helpers

def _parse_slm_line(line: str) -> SlmEntry | None:
    """Parse one line of `slmctl "<query> -v"`: '<command> ACTIVE|INACTIVE <state> [pid]'."""
    text = line.strip()
    if not text:
        return None
    tokens = text.split()
    idx = next((i for i, t in enumerate(tokens) if t in ("ACTIVE", "INACTIVE")), None)
    if idx is None or idx == 0:
        return SlmEntry(raw=text)
    entry = SlmEntry(raw=text, command=" ".join(tokens[:idx]), active=tokens[idx] == "ACTIVE")
    if idx + 1 < len(tokens):
        entry.state = tokens[idx + 1]
    if idx + 2 < len(tokens) and tokens[idx + 2].isdigit():
        entry.pid = int(tokens[idx + 2])
    return entry


def command_map(cfg: SlmConfig) -> dict[str, str]:
    """Map configured command strings (and their basenames, if unique) to component names."""
    exact: dict[str, str] = {}
    base: dict[str, list[str]] = {}
    for c in cfg.components.values():
        if c.command:
            exact[c.command] = c.name
            base.setdefault(c.command.rsplit("/", 1)[-1], []).append(c.name)
    for b, names in base.items():
        if len(names) == 1:
            exact.setdefault(b, names[0])
    return exact


def _assign(entries: list[SlmEntry], cmap: dict[str, str]) -> None:
    # QNX 8.0 slmctl "active -v" prints '<component> <command> ACTIVE|INACTIVE <state> [pid]' (observed in E1/E2),
    # so a first token naming a configured component is used first; the command path is the fallback.
    names = set(cmap.values())
    for e in entries:
        if e.command:
            first = e.command.split()[0]
            e.component = (first if first in names else None) or cmap.get(e.command) or cmap.get(first) or cmap.get(
                first.rsplit("/", 1)[-1])


def _read_text(path: Path) -> str:
    if not path.exists():
        return ""
    if path.stat().st_size > MAX_RAW_FILE:
        raise EvidenceError(f"{path.name} exceeds {MAX_RAW_FILE} bytes")
    return path.read_text(encoding="utf-8", errors="replace")


def _int(v: str) -> int | None:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- raw -> bundle

def import_raw(directory: str | Path) -> EvidenceBundle:
    d = Path(directory)
    raw_path = d / "raw.tsv"
    if not raw_path.is_file():
        raise EvidenceError(f"{raw_path} not found: not a cg_experiment.sh result directory")
    config_xml = _read_text(d / "config.xml")
    if not config_xml:
        raise EvidenceError("config.xml missing: the configuration used by the experiment is required")

    raw_files: dict[str, str] = {}
    for f in sorted(d.rglob("*")):
        if f.is_file() and not f.name.startswith("."):
            raw_files[str(f.relative_to(d))] = hashlib.sha256(f.read_bytes()).hexdigest()

    meta: dict[str, str] = {}
    phases: dict[str, Phase] = {}
    samples: dict[tuple[str, int], Sample] = {}
    commands: list[CommandRecord] = []
    errors: list[str] = []
    warnings: list[str] = []

    for n, line in enumerate(_read_text(raw_path).splitlines(), 1):
        if not line.strip():
            continue
        f = line.split("\t")
        kind = f[0]
        try:
            if kind == "META" and len(f) >= 2:
                meta[f[1]] = "\t".join(f[2:])
            elif kind == "PHASE" and len(f) >= 4:
                ph = phases.setdefault(f[2], Phase(name=f[2]))
                if f[3] == "begin":
                    ph.begin_ms = int(f[1])
                else:
                    ph.end_ms = int(f[1])
                    ph.result = f[4] if len(f) > 4 else None
            elif kind == "SAMPLE" and len(f) >= 5:
                key = (f[1], int(f[2]))
                s = samples.setdefault(key, Sample(phase=f[1], seq=int(f[2]), ts_ms=int(f[3])))
                text = "\t".join(f[4:])
                if text.startswith("#slmctl-exit="):
                    s.error = text[1:]
                else:
                    entry = _parse_slm_line(text)
                    if entry:
                        s.entries.append(entry)
            elif kind == "CMD" and len(f) >= 6:
                name = f[1]
                commands.append(CommandRecord(
                    name=name, start_ms=int(f[2]), end_ms=int(f[3]), exit_code=int(f[4]), command="\t".join(f[5:]),
                    stdout=_read_text(d / f"{name}.out"), stderr=_read_text(d / f"{name}.err")))
            elif kind == "ERROR" and len(f) >= 3:
                errors.append(f"{f[1]} {f[2]}")
            else:
                warnings.append(f"raw.tsv line {n}: unrecognised record kept out of the bundle: {line[:120]}")
        except ValueError:
            warnings.append(f"raw.tsv line {n}: malformed record: {line[:120]}")

    if meta.get("schema") != RAW_SCHEMA:
        raise EvidenceError(f"raw.tsv schema is {meta.get('schema')!r}, expected {RAW_SCHEMA!r}")
    for required in ("experiment_id", "operation", "target_component", "config_name"):
        if required not in meta:
            raise EvidenceError(f"raw.tsv lacks META {required}")

    cfg = parse_config(config_xml.encode(), source=meta["config_name"])
    cmap = command_map(cfg)
    for s in samples.values():
        _assign(s.entries, cmap)
        for e in s.entries:
            if e.command and not e.component:
                warnings.append(f"sample {s.phase}#{s.seq}: command {e.command!r} matches no configured component")

    events: list[ServiceEvent] = []
    for ev_file in sorted((d / "events").glob("*.events")):
        comp = ev_file.stem
        for n, line in enumerate(_read_text(ev_file).splitlines(), 1):
            f = line.split("\t")
            if len(f) < 5 or _int(f[0]) is None or _int(f[2]) is None:
                warnings.append(f"{ev_file.name} line {n}: malformed lifecycle record")
                continue
            events.append(ServiceEvent(ts_ms=int(f[0]), mono_ms=_int(f[1]), component=comp, pid=int(f[2]),
                                       ppid=_int(f[3]), event=f[4], detail="\t".join(f[5:])))
    events.sort(key=lambda e: (e.ts_ms, e.component))
    if not events:
        warnings.append("No service lifecycle events were recorded.")

    op = meta["operation"]
    ignore = meta.get("ignore_stateless") == "1"
    op_rec = next((c for c in commands if c.name == "operation"), None)
    env_keys = ("uname", "qnx_release", "qnx_machine", "slm_build", "changeguard_rev", "hostname", "slm_path", "slmctl_path", "slogger2_running", "slm_pid", "control_path",
                "config_cksum", "started_ms", "finished_ms", "sample_ms", "stable_samples", "timeout_ms",
                "ctrl_path_after_exit")
    done = _read_text(d / "DONE").strip() or None
    if done is None:
        warnings.append("DONE marker missing: the experiment may not have finished.")

    return EvidenceBundle(
        provenance="synthetic" if meta.get("synthetic") == "1" else "runtime",
        experiment_id=meta["experiment_id"],
        imported_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        environment={k: meta[k] for k in env_keys if k in meta},
        config_name=meta["config_name"],
        config_sha256=hashlib.sha256(config_xml.encode()).hexdigest(),
        config_xml=config_xml,
        operation=op,
        target_component=meta["target_component"],
        ignore_stateless=ignore,
        command=f'slmctl "{op}{" -s" if ignore else ""} {meta["target_component"]}"',
        operation_result=op_rec,
        phases=list(phases.values()),
        samples=sorted(samples.values(), key=lambda s: s.seq),
        commands=commands,
        service_events=events,
        errors=errors,
        import_warnings=warnings,
        raw_files=raw_files,
        done_status=done,
    )


def load_bundle(data: bytes | str) -> EvidenceBundle:
    try:
        obj = json.loads(data)
    except json.JSONDecodeError as exc:
        raise EvidenceError(f"Not JSON: {exc}") from None
    if not isinstance(obj, dict) or obj.get("schema") != SCHEMA:
        raise EvidenceError(f"Not a ChangeGuard evidence bundle (schema must be {SCHEMA!r})")
    try:
        bundle = EvidenceBundle.model_validate(obj)
    except Exception as exc:  # pydantic.ValidationError
        raise EvidenceError(f"Invalid evidence bundle: {exc}") from None
    actual = hashlib.sha256(bundle.config_xml.encode()).hexdigest()
    if actual != bundle.config_sha256:
        raise EvidenceError("config_sha256 does not match the embedded configuration")
    return bundle


def dump_bundle(bundle: EvidenceBundle) -> str:
    return bundle.model_dump_json(by_alias=True, indent=2)
