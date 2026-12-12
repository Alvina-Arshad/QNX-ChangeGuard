# Submission checklist

Deadline: **15 December 2026, 20:00 CET**. Rules: https://qnx.devpost.com/rules
Category: **Developer Tooling & Host Tools**. Participation: individual.

## Required by the rules

| # | Item | Status |
|---|---|---|
| 1 | A host-based developer tool that specifically supports QNX 8.0 | ✅ ChangeGuard (SLM analysis + runtime validation on QNX 8.0) |
| 2 | Meaningful, verifiable QNX-specific functionality | ✅ see `QNX_TECHNOLOGY_EVIDENCE.md` |
| 3 | Public open-source repository with a recognised licence | ✅ https://github.com/Alvina-Arshad/QNX-ChangeGuard, Apache-2.0. Default branch must contain the final code: ☐ merge `dev` → `main` (needs approval) |
| 4 | Installation and testing instructions | ✅ README *For judges* and *Quick start*, `docs/QNX_SETUP.md` |
| 5 | Public YouTube demo video, under 3 minutes | ☐ record with `DEMO_VIDEO_SCRIPT.md`, upload as **Public** (not Unlisted unless the rules allow it), check the length is < 3:00 |
| 6 | English submission materials | ✅ |
| 7 | Devpost form completed and submitted | ☐ paste `DEVPOST_SUBMISSION.md`, add screenshots and links |

## Optional: Best Codelab/Tutorial

| Item | Status |
|---|---|
| Codelab written (`docs/CODELAB.md`) | ✅ |
| Published on GitHub Pages | ☐ needs approval, then verify the public URL in a private browser window |
| Tutorial URL in the Devpost form | ☐ |

## Before pressing Submit

- ☐ The holdout results are filled in everywhere a file says *pending* (or the holdout is described as not run).
- ☐ CI passes on the pull request / `main`.
- ☐ The repository and codelab links open without logging in.
- ☐ The video link plays in a private window.
- ☐ The gallery contains the screenshots in the order given in `SCREENSHOT_GUIDE.md`.
- ☐ "Built with" tags entered.
- ☐ Nothing in the text claims a QNX bug, production safety, real-time guarantees or an accuracy percentage.

## Manual steps only you can do

1. Record and upload the video (YouTube, Public).
2. Fill in and submit the Devpost form.
3. Approve: merge `dev` into `main`, create the release, and publish GitHub Pages.
