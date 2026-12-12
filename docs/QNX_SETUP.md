# QNX 8.0 runtime host: investigation and setup plan

> **Status: Option B executed on 2026-12-11** (Windows 11 host, SDP 8.0 Build 141, QNX Toolkit VirtualBox
> x86_64 target); experiments E1 and E2 each ran 3 times. Option A (Ubuntu + QEMU) has not been executed.
> The host application (parser, diff, impact prediction, CLI, CI) works without any QNX installation.

## Why a separate host is needed

The development machine is an Apple M1 Mac. According to the official documentation:

- The **QNX Toolkit for VS Code** requires a *"Linux or Windows host OS"*. Its SDP host licence packages are
  `com.qnx.qnx800.host.linux.x86_64.qlicense` and `com.qnx.qnx800.host.win.x86_64.qlicense`.
  No macOS package exists.
  ([quickstart](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxtoolkit.user_guide/topic/quickstart_guide.html))
- The **QNX 8.0 QEMU target image** guide uses Ubuntu 22.04/24.04 and a QEMU built with `--enable-kvm`,
  plus a `virbr0` network bridge.
  ([QSTI QEMU](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/getting_started.html))
- Emulating x86_64 on Apple Silicon is not documented and would be very slow. We do not rely on it.

## Licence

QNX Everywhere provides a free **non-commercial** SDP 8.0 licence through <https://www.qnx.com/getqnx>
(myQNX account required). Only the account holder can request and accept it. Check its terms
against the hackathon rules. SDP files, licence keys and target images must never be committed to this repository.

## Option A (recommended): x86_64 Ubuntu 24.04 host + QEMU target

1. Get a myQNX account and a non-commercial licence. Install the **QNX Software Center** for Linux.
2. In the Software Center, install **QNX SDP 8.0** into `~/qnx800` and the package
   `com.qnx.qnx800.quickstart.qemu`.
3. Unpack the image: run `unpack_qemu_image.sh` in `~/qnx800/images/qemu`. This creates `~/qnx800/images/qemu/qemu`.
4. Install QEMU. Upgrading to QEMU 10 is optional and only needed for graphics.
   ChangeGuard needs a console and network only, so the distribution's `qemu-system-x86` is enough.
5. Configure the bridge as the guide describes: `/etc/qemu/bridge.conf` containing `allow virbr0`.
6. Start the target:
   ```sh
   source ~/qnx800/qnxsdp-env.sh
   cd ~/qnx800/images/qemu/qemu
   mkqnximage --run          # serial console; Ctrl+A x to quit
   mkqnximage --getip        # from a second terminal
   ```
7. Verify the toolchain with `qcc -V`, then build the demo services with `make -C qnx/services`. To run the experiments, see [EXPERIMENTS.md](EXPERIMENTS.md) and [CODELAB.md](CODELAB.md), Part 4.

## Option B: Windows x86_64 host + QNX Toolkit virtual target

The QNX Toolkit can create a virtual target of type **qemu, vmware, vbox or qvm** for x86_64
(QNX TARGETS → *Add new QNX Virtual Target*). This avoids the Ubuntu-specific QEMU build steps.
Requirements: VS Code, the `qnx.qnx-vscode` extension, SDP 8.0 with the Windows host licence, and VirtualBox or VMware.

Observed on a Toolkit `vbox` x86_64 target (SDP 8.0 Build 141, Windows 11 host, 2026-12-11):
- The VM got the host-only address `192.168.56.101`. The Toolkit's SSH terminal runs
  `ssh -m hmac-sha2-512 root@<ip>`, and the password is `root`, as documented for mkqnximage images.
- `uname -a` reports `QNX vbox-qnx800-x86_64 8.0.0 … x86_64`. `/data` exists and is writable.
- **`slm` and `slmctl` are not on the image** (`which` and `find / -name "slm*"` print nothing).
  The SDP contains `target/qnx/x86_64/usr/sbin/slm` and `target/qnx/x86_64/bin/slmctl`. `run_experiments.sh` therefore copies the SDP's
  `slm`/`slmctl` into `/data/changeguard/bin` when the target lacks them; `cg_experiment.sh` puts that
  directory first on `PATH`. Nothing is copied into system folders.
- Copied by hand with `scp -o MACs=hmac-sha2-512 …` (Windows OpenSSH, no `-O` needed), the SDP's `slmctl`
  starts on the image: `slmctl -n /dev/slm-changeguard listall` with no instance running prints
  `slmctl: unable to open SLM interface: No such file or directory`. `slm` itself has not been started yet.

## Facts to verify on the first boot (recorded as evidence, not assumed)

| Question | How we will check |
|---|---|
| Is `slm` present on the image? | `which slm slmctl` / `ls /proc/boot`. Toolkit vbox image: **no** (see Option B) |
| Can a second slm instance run with its own control path? | `slm -n /dev/slm-changeguard … config.xml` then `ls /dev/slm-changeguard` |
| Default `depend` state when `state` is omitted | Experiment E5 ([EXPERIMENTS.md](EXPERIMENTS.md)) |
| Does `restart` without `-s` stop stateless dependents? | Experiments E1 vs E2 on `cg_logger` |
| slm/slmctl exit codes | Recorded from every experiment |
| Writable location for demo binaries | `/data`: writable on the Toolkit vbox image |

## Safety rules for the target

- The demo uses only its own slm instance (`-n /dev/slm-changeguard`). The system `/dev/slm` is never used.
- The experiment script accepts only a fixed list of operations on `cg_*` components.
- Nothing from an uploaded XML file is ever executed. Only the repository's own demo configs are deployed.
