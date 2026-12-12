# Runtime evidence

This directory holds evidence bundles (`changeguard.evidence/v1` JSON) captured on a **real QNX 8.0 target**
by `qnx/scripts/run_experiments.sh`. The raw target output is kept in `evidence/raw/<experiment-id>/`.

Current contents: experiments E1 and E2, 3 runs each (2026-12-11/12), from a QNX Toolkit VirtualBox target. Never add bundles that did not come from a target:
synthetic bundles for testing are generated on the fly by the test suite and the Test Lab, and the API
refuses to import them as runtime evidence.
