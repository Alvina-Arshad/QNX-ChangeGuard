# Codelab submission (Best Codelab/Tutorial)

| | |
|---|---|
| **Title** | From Configuration Changes to Restart Impact: A Practical Guide to QNX 8.0 SLM Dependency Analysis |
| **Public URL** | https://alvina-arshad.github.io/QNX-ChangeGuard/ |
| **Fallback (Markdown on GitHub)** | https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/docs/CODELAB.md |
| **Hosting** | GitHub Pages from `main` / `docs`, static, no login, no backend, no API key, no paid service |
| **Length** | 12 parts plus troubleshooting and references; about 60 minutes host-only, plus about 45 minutes for the QNX experiment |

## Description (copy-paste)

```
A 12-part hands-on tutorial for engineers who maintain QNX 8.0 systems started by the System Launch and Monitor (SLM). Readers learn session and stateless dependencies from real SLM XML, compare two configurations and predict restart impact with copyable commands and their expected outputs, and run a controlled slmctl experiment on a QNX 8.0 target using native C services and an isolated SLM instance. The tutorial then walks through two real discoveries where QNX contradicted the prediction model, how the model was refined only as far as the evidence supported, and how the refinement was tested on an unseen holdout configuration (12 runs, no wrong firm prediction). Every part is labelled host-only or QNX-target-required; the experiment results are committed, so readers without a target can follow every analysis step. Ends with CI/CD integration, a knowledge check, a final challenge with solution, troubleshooting and official QNX references.
```

## Contents

| Part | Topic | Needs |
|---|---|---|
| — | Learning objectives, prerequisites | — |
| 1 | SLM fundamentals | reading |
| 2 | Session and stateless dependencies | reading |
| 3 | Install ChangeGuard | host only |
| 4 | Exercise: compare two configurations | host only |
| 5 | Exercise: predict restart impact | host only |
| 6 | Run a real experiment on QNX 8.0 | **QNX target** |
| 7 | Experimental discoveries (E1–E6d, real results) | reading / host only |
| 8 | Refining the prediction model (v1 → v2 → v3) | host only |
| 9 | Independent holdout validation (E9a–E9d, real results) | reading / host only |
| 10 | CI/CD integration (CLI exit codes, GitHub Action) | host only |
| 11 | Knowledge check (questions with answers) | — |
| 12 | Final challenge and solution | host only |
| — | Troubleshooting, official QNX references | — |

## Verification (2026-12-12)

The URL was opened in a fresh browser profile without logging in:

- the page returned HTTP 200 with the tutorial title;
- all embedded screenshots loaded;
- every link into the repository returned 200;
- the GitHub Actions example rendered with its `${{ }}` expressions intact.

The commands and outputs in Parts 4, 5, 10 and 12 were checked against the CLI. The results in Parts 7–9 are the
committed evidence.
