# YouTube upload

**Visibility: Public.** The rules require a public video under 3 minutes. Check that it plays in a private browser
window after upload.

## Title (74 / 100 characters)

```
QNX ChangeGuard: Predict, Validate & Explain SLM Restart Impact on QNX 8.0
```

## Description

```
QNX ChangeGuard is a host-side developer tool for QNX SDP 8.0. It predicts which services a System Launch and Monitor (SLM) configuration change will take down, then checks those predictions on a real QNX 8.0 target.

In this demo:
0:00 The problem: one attribute in SLM XML changes what a restart takes down
0:15 Overview: the update increases restart impact
0:33 Configuration review: which change, and why it matters
0:50 Service architecture: session vs stateless dependency paths
1:08 Impact simulator: what-if edits on a copy
1:20 Real QNX 8.0 runtime evidence (native C services, isolated slm instance)
1:35 The original prediction was wrong, and ChangeGuard shows it
1:58 Model v1 → v2 → v3, and a holdout test on an unseen configuration
2:20 Rule-based engineering assistant with citations
2:32 CI: the same checks as a GitHub Action

Results: 42 real QNX 8.0 runs on four configurations. Two wrong assumptions were found and corrected; on 12 holdout runs, model v3 made no wrong firm prediction. These results come from one virtual target and one slm build. They are not QNX defect reports and say nothing about production safety or real-time behaviour.

Code (Apache-2.0): https://github.com/Alvina-Arshad/QNX-ChangeGuard
Codelab: https://alvina-arshad.github.io/QNX-ChangeGuard/

QNX Global Hackathon 2026, Developer Tooling & Host Tools.
```

Adjust the chapter times if your recording differs. Each chapter needs a timestamp on its own line, and the first
must be 0:00.

## Tags

```
QNX, QNX 8.0, QNX SDP, SLM, slmctl, embedded systems, RTOS, developer tools, configuration review, dependency analysis, GitHub Actions, hackathon
```

## Thumbnail

Use [`youtube-thumbnail.png`](youtube-thumbnail.png): 1920×1080, 395 KB, under YouTube's 2 MB limit. It shows the
title, the three headline numbers (42 real QNX runs, v1→v3, 0 wrong firm predictions on the holdout) and the real
Service architecture screen. Custom thumbnails need a verified YouTube account; otherwise pick a frame from scene 4.
