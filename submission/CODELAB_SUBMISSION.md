# Codelab submission (Best Codelab/Tutorial)

| | |
|---|---|
| **Title** | From Configuration Changes to Restart Impact: A Practical Guide to QNX 8.0 SLM Dependency Analysis |
| **Public URL** | https://alvina-arshad.github.io/QNX-ChangeGuard/ |
| **Fallback (Markdown on GitHub)** | https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/docs/CODELAB.md |
| **Hosting** | GitHub Pages from `main` / `docs`, static, no login, no backend, no API key, no paid service |
| **Length** | 12 parts plus troubleshooting and references (16 lessons); about 60 minutes host-only, plus about 45 minutes for the QNX experiment |
| **Format** | One lesson per view with a lesson sidebar, Previous/Next, progress kept in the browser (localStorage only), a duration and a host-only / QNX-target label per lesson, copy buttons and syntax highlighting on every code block, expandable solutions, an interactive 6-question knowledge check with explanations, and click-to-enlarge screenshots. Static HTML, CSS and JavaScript (`docs/_layouts/codelab.html`, `docs/assets/`); without JavaScript it is one readable page |

## Description (copy-paste)

```
A 12-part hands-on tutorial for engineers who maintain QNX 8.0 systems started by the System Launch and Monitor (SLM). Readers learn session and stateless dependencies from real SLM XML, compare two configurations and predict restart impact with copyable commands and their expected outputs, and run a controlled slmctl experiment on a QNX 8.0 target using native C services and an isolated SLM instance. The tutorial then walks through two real discoveries where QNX contradicted the prediction model, how the model was refined only as far as the evidence supported, and how the refinement was tested on an unseen holdout configuration (12 runs, no wrong firm prediction). Every part is labelled host-only or QNX-target-required; the experiment results are committed, so readers without a target can follow every analysis step. Ends with CI/CD integration, an interactive knowledge check with explanations, a final challenge with solution, troubleshooting and official QNX references. The site works like a course: one lesson at a time, progress tracking, copy buttons on every command and expandable solutions.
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
| 11 | Knowledge check (6 interactive multiple-choice questions with explanations) | — |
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

## Course layout verification (2026-12-12)

Built locally with the GitHub Pages image (`ghcr.io/actions/jekyll-build-pages:v1.0.13`) and checked in Chrome
(29 automated checks, all passed, no console errors): 16 lessons, one visible at a time; Previous/Next; progress
saved and restored after reload; 45-minute "QNX target required" label on Part 6; copy button on all 16 code blocks
(clipboard receives the exact command); syntax highlighting; Part 5 and Part 12 solutions collapsed by default and
rendered as Markdown; screenshot enlarges; the 6 quiz questions give feedback and the tutorial's explanation;
anchors such as `#62-build-and-run` open the right lesson; at 390 px wide no horizontal overflow and the lesson menu
opens and closes; without JavaScript the whole tutorial is readable. Every host command was re-run and matched the
stated output and exit code; all 25 links and images returned HTTP 200.
