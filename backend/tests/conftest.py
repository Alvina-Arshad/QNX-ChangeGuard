from pathlib import Path

import pytest

from changeguard.slm import parse_config

ROOT = Path(__file__).resolve().parents[2]
CONFIGS = ROOT / "qnx" / "configs"
SCENARIOS = ROOT / "examples" / "scenarios"


def load(path: Path):
    return parse_config(path.read_bytes(), source=path.name)


@pytest.fixture
def baseline():
    return load(CONFIGS / "baseline.xml")


@pytest.fixture
def updated():
    return load(CONFIGS / "updated.xml")


def wrap(body: str) -> str:
    return f"<SLM:system>{body}</SLM:system>"


def comp(name: str, inner: str = "", command: str = "/bin/x") -> str:
    cmd = f"<SLM:command>{command}</SLM:command>" if command else ""
    return f'<SLM:component name="{name}">{cmd}{inner}</SLM:component>'
