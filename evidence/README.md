# Runtime evidence

This directory holds evidence bundles (`changeguard.evidence/v1` JSON) captured on a **real QNX 8.0 target**
by `qnx/scripts/run_experiments.sh`. The unaltered raw target output of every run is in `evidence/raw/<run-id>/`
(`raw.tsv` with samples, commands, exit codes and timings; per-service lifecycle `events/`; `slm`/`slmctl`/`use -i` output).

**Contents: 42 runs, 14 conditions, 4 configurations**, all from one QNX Toolkit VirtualBox target
(`QNX 8.0.0 x86_64`, slm `QNXOS_800-135`):

| Runs | Configuration | Date (UTC) | Role |
|---|---|---|---|
| E1, E2 (×3) | baseline.xml | 2026-12-11/12 | development; E2 contradicted model v1 |
| E3, E4 (×3) | updated.xml | 2026-12-12 13:11 | development |
| E5a, E5b (×3) | mixed.xml | 2026-12-12 13:15 | development |
| E6a–E6d (×3) | baseline.xml, mixed.xml | 2026-12-12 13:18 | development; E6b/E6d contradicted model v2 |
| E9a–E9d (×3) | holdout.xml | 2026-12-12 15:16 | **holdout** for model v3 (predictions frozen first); consistent with v3 |

E7 and E8 (optional) have not been run. Check any bundle with
`changeguard evidence validate evidence/<run-id>.json [--model 1|2|3]`, or browse them all in the dashboard
under **Runtime validation**.

Never add bundles that did not come from a target, and never edit a bundle to fit a model. Synthetic bundles for
testing are generated on the fly by the test suite and the Test Lab, and the API refuses to import them as runtime
evidence.
