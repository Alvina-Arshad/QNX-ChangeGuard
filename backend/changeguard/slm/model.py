"""Typed model of a QNX SDP 8.0 SLM configuration.

Field set follows the SDP 8.0 ``slm`` utility reference. Raw text is kept next
to parsed values so diffs and reports can quote the configuration exactly.
"""

from __future__ import annotations

from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field


class Severity(str, Enum):
    ERROR = "error"
    WARNING = "warning"
    INFO = "info"


class Issue(BaseModel):
    severity: Severity
    code: str
    message: str
    line: int | None = None
    component: str | None = None
    # True when the issue concerns a construct ChangeGuard recognises but does not model
    unsupported: bool = False


DependState = Literal["session", "stateless", "unspecified"]


class Dependency(BaseModel):
    target: str
    state: DependState
    raw_state: str | None = None
    line: int | None = None


class Priority(BaseModel):
    raw: str
    value: int | None = None
    policy: Literal["FIFO", "RR", "OTHER", "inherit"] | None = None


class Repair(BaseModel):
    mode: Literal["default", "none", "stop", "restart"] | str
    backoff_s: int | None = None


class WaitFor(BaseModel):
    wait: Literal["none", "delay", "pathname", "exits", "blocks"] | str
    data: str | None = None
    polltime: str | None = None


class StopSpec(BaseModel):
    signal: str | None = None
    stop: str | None = None
    child: str | None = None
    timeout_ms: int | None = None


class Component(BaseModel):
    name: str
    line: int | None = None
    command: str | None = None
    launch: list[str] = Field(default_factory=list)
    args: str | None = None
    args_list: list[str] = Field(default_factory=list)
    cd: str | None = None
    debug: str | None = None
    depends: list[Dependency] = Field(default_factory=list)
    envvars: list[str] = Field(default_factory=list)
    priority: Priority | None = None
    repair: Repair | None = None
    waitfor: WaitFor | None = None
    stop: StopSpec | None = None
    runmask: str | None = None
    user: str | None = None
    groups: str | None = None
    rlimit: str | None = None
    stdin: str | None = None
    stdout: str | None = None
    stderr: str | None = None
    tty: str | None = None
    type: str | None = None
    abilities: list[str] = Field(default_factory=list)

    @property
    def is_one_shot(self) -> bool:
        """Component expected to exit (waitfor wait="exits")."""
        return self.waitfor is not None and self.waitfor.wait == "exits"

    @property
    def is_builtin(self) -> bool:
        return "builtin" in self.launch


class Module(BaseModel):
    name: str
    line: int | None = None
    members: list[str] = Field(default_factory=list)
    resolved_members: list[str] = Field(default_factory=list)


class SlmConfig(BaseModel):
    source: str
    sha256: str
    prefixed: bool = True
    components: dict[str, Component] = Field(default_factory=dict)
    modules: dict[str, Module] = Field(default_factory=dict)
    issues: list[Issue] = Field(default_factory=list)

    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if i.severity == Severity.ERROR]

    @property
    def valid(self) -> bool:
        return not self.errors

    @property
    def parsed(self) -> bool:
        """False when the document could not be turned into a model at all."""
        return not any(i.code.startswith("XML_") and i.severity == Severity.ERROR for i in self.issues)
