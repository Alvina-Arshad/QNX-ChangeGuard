"""SQLite persistence: uploaded configurations, analysis history and runtime evidence."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

from .evidence import EvidenceBundle, dump_bundle, load_bundle
from .slm import parse_config
from .slm.model import SlmConfig

SCHEMA = """
CREATE TABLE IF NOT EXISTS configs (
  sha256 TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL, content BLOB NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, baseline_sha TEXT NOT NULL, updated_sha TEXT NOT NULL,
  baseline_name TEXT, updated_name TEXT, ignore_stateless INTEGER NOT NULL, fail_on TEXT NOT NULL, passed INTEGER NOT NULL,
  summary TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS evidence (
  fingerprint TEXT PRIMARY KEY, experiment_id TEXT NOT NULL, provenance TEXT NOT NULL, config_sha256 TEXT NOT NULL,
  config_name TEXT, command TEXT, imported_at TEXT NOT NULL, bundle TEXT NOT NULL
);
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Store:
    def __init__(self, path: str | Path):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(self.path, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock:
            self._db.executescript(SCHEMA)

    # ------------------------------------------------------------ configs
    def put_config(self, content: bytes, name: str, origin: str = "upload") -> SlmConfig:
        cfg = parse_config(content, source=name)
        with self._lock, self._db:
            self._db.execute("INSERT OR IGNORE INTO configs VALUES (?,?,?,?,?)",
                             (cfg.sha256, name, origin, content, _now()))
        return cfg

    def get_config(self, sha: str) -> SlmConfig | None:
        row = self._db.execute("SELECT name, content FROM configs WHERE sha256=?", (sha,)).fetchone()
        return parse_config(row["content"], source=row["name"]) if row else None

    def get_config_text(self, sha: str) -> tuple[str, str] | None:
        row = self._db.execute("SELECT name, content FROM configs WHERE sha256=?", (sha,)).fetchone()
        return (row["name"], bytes(row["content"]).decode("utf-8", errors="replace")) if row else None

    def list_configs(self) -> list[dict]:
        rows = self._db.execute("SELECT sha256, name, origin, created_at, length(content) AS size FROM configs "
                                "ORDER BY created_at DESC").fetchall()
        return [dict(r) for r in rows]

    # ------------------------------------------------------------ analyses
    def add_analysis(self, baseline: SlmConfig, updated: SlmConfig, ignore_stateless: bool, fail_on: list[str],
                     passed: bool, summary: dict) -> int:
        """Record an analysis. Re-running the same review as the most recent entry does not add a duplicate."""
        with self._lock, self._db:
            last = self._db.execute(
                "SELECT id, baseline_sha, updated_sha, ignore_stateless, fail_on FROM analyses ORDER BY id DESC LIMIT 1"
            ).fetchone()
            if last and (last["baseline_sha"], last["updated_sha"], bool(last["ignore_stateless"]), last["fail_on"]) == (
                    baseline.sha256, updated.sha256, ignore_stateless, ",".join(fail_on)):
                return int(last["id"])
            cur = self._db.execute(
                "INSERT INTO analyses (created_at, baseline_sha, updated_sha, baseline_name, updated_name, "
                "ignore_stateless, fail_on, passed, summary) VALUES (?,?,?,?,?,?,?,?,?)",
                (_now(), baseline.sha256, updated.sha256, baseline.source, updated.source, int(ignore_stateless),
                 ",".join(fail_on), int(passed), json.dumps(summary)))
            return int(cur.lastrowid)

    def list_analyses(self, limit: int = 20) -> list[dict]:
        rows = self._db.execute("SELECT * FROM analyses ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["summary"] = json.loads(d["summary"])
            d["passed"] = bool(d["passed"])
            d["ignore_stateless"] = bool(d["ignore_stateless"])
            out.append(d)
        return out

    # ------------------------------------------------------------ evidence
    def put_evidence(self, bundle: EvidenceBundle) -> str:
        fp = bundle.fingerprint
        with self._lock, self._db:
            self._db.execute("INSERT OR IGNORE INTO evidence VALUES (?,?,?,?,?,?,?,?)",
                             (fp, bundle.experiment_id, bundle.provenance, bundle.config_sha256, bundle.config_name,
                              bundle.command, _now(), dump_bundle(bundle)))
        return fp

    def get_evidence(self, fp: str) -> EvidenceBundle | None:
        row = self._db.execute("SELECT bundle FROM evidence WHERE fingerprint=?", (fp,)).fetchone()
        return load_bundle(row["bundle"]) if row else None

    def list_evidence(self) -> list[dict]:
        rows = self._db.execute("SELECT fingerprint, experiment_id, provenance, config_sha256, config_name, command, "
                                "imported_at FROM evidence ORDER BY imported_at DESC, experiment_id").fetchall()
        return [dict(r) for r in rows]

    def all_evidence(self) -> list[EvidenceBundle]:
        return [load_bundle(r["bundle"]) for r in self._db.execute("SELECT bundle FROM evidence").fetchall()]

    def delete_evidence(self, fp: str) -> bool:
        with self._lock, self._db:
            return self._db.execute("DELETE FROM evidence WHERE fingerprint=?", (fp,)).rowcount > 0
