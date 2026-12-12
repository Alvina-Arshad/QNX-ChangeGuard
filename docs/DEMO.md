# Demonstration

The final recording script (2:45, scene by scene: screen, clicks, what viewers see, narration) is
[submission/DEMO_VIDEO_SCRIPT.md](../submission/DEMO_VIDEO_SCRIPT.md). The YouTube title, description and
thumbnail are in [submission/YOUTUBE_DESCRIPTION.md](../submission/YOUTUBE_DESCRIPTION.md).

**Setup:**

```sh
source .venv/bin/activate
cd frontend && npm run build && cd ..
changeguard serve            # http://127.0.0.1:8000
```

Import the real bundles from `evidence/*.json` (**Runtime validation → Import evidence bundle**) if the database
is new. Use a 1440×900 browser window, normal zoom and the Hybrid theme.

**Story:** predict the impact of an SLM change → explain it → test the prediction on real QNX 8.0 → the original
model was wrong (E2, then `stop -s`) → refine it only as far as the evidence goes → validate v3 on an unseen
holdout (12 runs, no wrong firm prediction) → enforce the review in CI.

**Never claim on camera:**

- a runtime result that was not captured;
- that the experiments prove production safety or real-time behaviour, or show a QNX bug;
- that the LLM produced findings: it can only rephrase them.
