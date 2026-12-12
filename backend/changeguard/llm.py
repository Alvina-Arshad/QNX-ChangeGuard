"""OPTIONAL generative rephrasing of a deterministic answer (Anthropic Claude API).

Disabled unless ALL of these hold:
  * the optional SDK is installed:      pip install "qnx-changeguard[llm]"
  * the server operator opts in:        CHANGEGUARD_LLM=anthropic
  * credentials are available:          `ant auth login` or ANTHROPIC_API_KEY
  * the request carries explicit consent (consent=true), because the deterministic
    answer contains configuration details (component names, paths, arguments).

The model receives ONLY the question and the deterministic answer with its
citations. It is instructed to rephrase, not to add findings. The original
deterministic answer is always returned alongside.
"""

from __future__ import annotations

import os

from .explain import Answer

MODEL = os.environ.get("CHANGEGUARD_LLM_MODEL", "claude-opus-5-5")

SYSTEM = (
    "You rewrite an engineering explanation produced by a deterministic analysis tool for QNX SLM "
    "configurations. Rules: use only facts present in the provided answer and citations; do not add QNX APIs, "
    "options, behaviours or numbers that are not in it; keep every uncertainty and limitation; keep component "
    "names in backticks; answer in at most 180 words of Markdown. If the provided answer cannot support a "
    "statement, leave it out."
)


class LlmUnavailable(RuntimeError):
    pass


def status() -> dict:
    # Never in the public demo: visitors' configuration content must not leave the server.
    enabled = os.environ.get("CHANGEGUARD_LLM") == "anthropic" and os.environ.get("CHANGEGUARD_PUBLIC") != "1"
    try:
        import anthropic  # noqa: F401
        installed = True
    except ImportError:
        installed = False
    return {"available": enabled and installed, "enabled_by_operator": enabled, "sdk_installed": installed,
            "provider": "anthropic" if enabled else None, "model": MODEL if enabled else None}


def rephrase(det: Answer, consent: bool, client=None) -> Answer:
    if not consent:
        raise LlmUnavailable("Explicit consent is required: the answer contains configuration details.")
    st = status()
    if client is None and not st["available"]:
        raise LlmUnavailable("Generative mode is not enabled on this server (deterministic answers remain available).")
    if client is None:
        import anthropic
        client = anthropic.Anthropic()

    cites = "\n".join(f"- [{c.kind}] {c.ref}: {c.detail}" for c in det.citations)
    prompt = (f"Question: {det.question}\n\nDeterministic answer:\n{det.markdown}\n\nCitations:\n{cites}\n\n"
              f"Limitations:\n" + "\n".join(f"- {x}" for x in det.limitations))
    response = client.beta.messages.create(
        model=MODEL,
        max_tokens=2000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "low"},
        system=SYSTEM,
        messages=[{"role": "user", "content": prompt}],
    )
    if response.stop_reason == "refusal":
        raise LlmUnavailable("The model declined to rephrase this answer; use the deterministic answer.")
    text = "".join(b.text for b in response.content if getattr(b, "type", None) == "text").strip()
    if not text:
        raise LlmUnavailable("Empty generative response.")
    return Answer(mode="generative", intent=det.intent, question=det.question, markdown=text,
                  citations=det.citations, follow_ups=det.follow_ups,
                  limitations=det.limitations + [f"Rephrased by {MODEL}; verify against the deterministic answer."],
                  generated_from=det.markdown, diagram=det.diagram)
