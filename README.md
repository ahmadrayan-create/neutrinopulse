# NeutrinoPulse Studio

**Host-Based QNX SDP 8.0 IPC, Real-Time Scheduling & IFS Image Workbench**

- **Primary Category:** Category 4 — Developer Tooling & Host Tools
- **Bonus Eligibility:** Best Codelab / Tutorial (`codelab/CODELAB.md` + in-app Interactive Codelab) · Best Use of QNX-Specific Technologies
- **License:** MIT (`LICENSE`)

---

## Overview & Why QNX 8.0

QNX Neutrino RTOS 8.0 guarantees deterministic microsecond scheduling and microkernel fault isolation by isolating drivers as user-space resource managers and coordinating processes via synchronous message passing (`MsgSend()`, `MsgReceive()`, `MsgReply()`). However, misconfigured IPC call graphs or `SCHED_FIFO` priority assignments can introduce **SEND-blocked deadlocks**, **priority inversions**, or **Rate-Monotonic CPU deadline misses** before code ever reaches target hardware.

**NeutrinoPulse Studio** is a host-based workbench (Windows, macOS, Linux via browser/Node.js) that models, deterministically verifies, visualizes, and exports authentic QNX SDP 8.0 C/Make/CMake/IFS target projects.

---

## Architecture: Deterministic Verification vs. Probabilistic AI

NeutrinoPulse Studio enforces a strict engineering boundary between probabilistic AI assistance and real-time safety guarantees:

1. **Deterministic Verification Engine (`src/engine/qnxDeterministicVerifier.ts`)** — Zero network dependency, sub-millisecond TypeScript execution:
   - `QNX-IPC-001`: Directed DFS cycle detection across synchronous `MsgSend_Sync` channels to prove freedom from SEND-blocked deadlocks.
   - `QNX-SCHED-002`: `SCHED_FIFO` priority inversion and resource-manager ceiling verification.
   - `QNX-WCET-003`: Rate-Monotonic CPU utilization $U = \sum (C_i / T_i)$ compared against the Liu & Layland RMA bound $n(2^{1/n} - 1)$ and rendered on a 10 ms hyperperiod oscilloscope.
   - `QNX-BUILD-004`: `qcc` cross-compiler variant validation (`-Vgcc_ntox86_64` / `-Vgcc_ntoaarch64le`) and `.build` IFS script integrity checks (`procnto-smp-instr`, `[+script]`, `pps`).
2. **Probabilistic Synthesis Layer (`server.ts` + `src/services/geminiService.ts`)** — Optional natural-language topology synthesis via Gemini (`GEMINI_API_KEY`), with automatic offline **Deterministic Local Synthesizer** fallback so the workbench functions 100% deterministically without any API key.

---

## Build & Run Instructions

### Explicit QNX Environment Specification
- **QNX Version:** QNX SDP 8.0 (QNX Neutrino RTOS 8.0 / QNX Everywhere)
- **Targets:** Host Workbench (Windows 10/11, Ubuntu/Linux, macOS) + QNX 8.0 Target Binaries for **QEMU (`x86_64` / `aarch64le`)** and **Raspberry Pi 5 (`bcm2712`)**
- **Toolchain:** QNX `qcc` (`-Vgcc_ntox86_64`, `-Vgcc_ntoaarch64le`), GNU Make, CMake (`qnx-toolchain.cmake`), `mkifs`, and QNX Toolkit for VS Code

### 1. Run the Host Workbench Locally

```bash
npm install
npm run dev
# Open http://localhost:3000
```

### 2. Cross-Compile & Package the QNX 8.0 Target Artifacts

```bash
source ~/qnx800/qnxsdp-env.sh
cd qnx-artifacts

# Build for QEMU x86_64 or Raspberry Pi 5 / QEMU aarch64le
make ARCH=aarch64le

# Or configure via CMake
cmake -B build -DCMAKE_TOOLCHAIN_FILE=qnx-toolchain.cmake -DQNX_ARCH=aarch64le
cmake --build build

# Package bootable QNX IFS image
mkifs -v neutrinopulse-rpi5.build neutrinopulse-rpi5.ifs
```

---

## Evidence of QNX 8.0 Use (File-by-File Verification Map)

| QNX 8.0 Primitive / Artifact | Exact Repository Path | Verification / Role |
| --- | --- | --- |
| `ChannelCreate()`, `name_attach()`, `MsgReceive()`, `MsgReply()` | `qnx-artifacts/src/neutrino_ipc_server.c`, `src/engine/qnxArtifactGenerator.ts` | Synchronous microkernel IPC server |
| `name_open()`, `TimerTimeout()`, `MsgSend()`, `ClockCycles()` | `qnx-artifacts/src/neutrino_ipc_client.c`, `src/engine/qnxArtifactGenerator.ts` | Bounded-latency real-time client |
| `resmgr_attach()`, `iofunc_func_init()`, `ThreadCtl(_NTO_TCTL_IO)` | `qnx-artifacts/src/neutrino_ipc_server.c`, `src/data/presets.ts` | User-space device resource manager |
| `SCHED_FIFO`, `SCHED_RR`, Rate-Monotonic WCET math | `src/engine/qnxDeterministicVerifier.ts`, `src/components/WcetOscilloscope.tsx` | Rules `QNX-SCHED-002` & `QNX-WCET-003` |
| QNX POSIX Publish-Subscribe (`/pps/...`) | `src/data/presets.ts`, `qnx-artifacts/neutrinopulse-rpi5.build` | Rule `QNX-BUILD-004` (`pps -m /pps`) |
| `qcc` (`-Vgcc_ntox86_64`, `-Vgcc_ntoaarch64le`) & CMake toolchain | `qnx-artifacts/Makefile`, `qnx-artifacts/qnx-toolchain.cmake` | Cross-compilation toolchain |
| `mkifs` `.build` IFS boot script (`procnto-smp-instr`, `slogger2`) | `qnx-artifacts/neutrinopulse-rpi5.build`, `src/engine/qnxArtifactGenerator.ts` | Bootable target image packaging |
| Hands-on QNX 8.0 Codelab | `codelab/CODELAB.md`, `src/components/InteractiveCodelabView.tsx` | 5-step reproducible QNX 8.0 lab |

---

## License

Released under the **MIT License**. See [`LICENSE`](./LICENSE).
