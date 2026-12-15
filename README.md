# NeutrinoPulse Studio

**Host-Based QNX SDP 8.0 IPC, SMP Real-Time Scheduling & IFS Image Workbench**

- **Primary Category:** Category 4 — Developer Tooling & Host Tools
- **Bonus Eligibility:** Best Codelab / Tutorial (`codelab/CODELAB.md` + in-app Interactive Codelab) · Best Use of QNX-Specific Technologies
- **License:** MIT (`LICENSE`)

---

## Overview & Why QNX 8.0

QNX Neutrino RTOS 8.0 guarantees deterministic microsecond scheduling and microkernel fault isolation by isolating drivers as user-space resource managers and coordinating processes via synchronous message passing (`MsgSend()`, `MsgReceive()`, `MsgReply()`). However, misconfigured IPC call graphs, missing `dispatch_t` bindings, `SCHED_FIFO` priority inversions, or SMP core deadline overruns can stall target hardware before code is even packaged.

**NeutrinoPulse Studio** is a host-based workbench (Windows, macOS, Linux via browser/Node.js) that models, deterministically verifies, visualizes on an SMP multi-core oscilloscope, and exports authentic QNX SDP 8.0 C/Make/CMake/IFS target `.zip` projects.

---

## Architecture: Deterministic Verification vs. Probabilistic AI

NeutrinoPulse Studio enforces a strict engineering boundary between probabilistic AI assistance and real-time safety guarantees:

1. **Deterministic Verification Engine (`src/engine/qnxDeterministicVerifier.ts`)** — Zero network dependency, sub-millisecond TypeScript execution:
   - `QNX-IPC-001` (`lines 16–119`): Directed DFS cycle detection across synchronous `MsgSend_Sync` channels to prove freedom from SEND-blocked deadlocks.
   - `QNX-SCHED-002` (`lines 121–200`): `SCHED_FIFO` priority ceiling checks across synchronous calls plus per-core Rate-Monotonic Priority Assignment (RMPA) validation.
   - `QNX-WCET-003` (`lines 202–295`): SMP multi-core utilization grouped by `coreAffinity` compared against per-core Liu & Layland RMA bounds $n(2^{1/n} - 1)$, plotted across a 10 ms hyperperiod oscilloscope with `ClockCycles()` hover telemetry (`src/components/WcetOscilloscope.tsx`).
   - `QNX-BUILD-004` (`lines 297–339`): `qcc` cross-compiler variant validation (`-Vgcc_ntox86_64` / `-Vgcc_ntoaarch64le`) and `.build` IFS script integrity checks (`procnto-smp-instr`, `[+script]`, `pps`).
2. **Probabilistic Synthesis Layer (`server.ts`, `api/gemini/*.ts`, `src/services/geminiService.ts`)** — Optional advisory natural-language topology synthesis via Gemini (`GEMINI_API_KEY`), with automatic offline **Deterministic Local Synthesizer** fallback so the workbench functions 100% deterministically without any API key or backend configuration.

---

## Build & Run Instructions

### Explicit QNX Environment Specification
- **QNX Version:** QNX SDP 8.0 (QNX Neutrino RTOS 8.0 / QNX Everywhere)
- **Targets:** Host Workbench (Windows 10/11, Ubuntu/Linux, macOS) + QNX 8.0 Target Binaries for **QEMU (`x86_64` / `aarch64le`)** and **Raspberry Pi 5 (`bcm2712`)**
- **Toolchain:** QNX `qcc` (`-Vgcc_ntox86_64`, `-Vgcc_ntoaarch64le`), GNU Make, CMake (`CMakeLists.txt` + `qnx-toolchain.cmake`), `mkifs`, and QNX Toolkit for VS Code

### 1. Run the Host Workbench Locally

```bash
npm install
npm run dev
# Open http://localhost:3000
```

### 2. Run Deterministic Unit Tests

```bash
npx tsx --test src/engine/*.test.ts src/lib/*.test.ts
```

### 3. Cross-Compile & Package the QNX 8.0 Target Artifacts

```bash
source ~/qnx800/qnxsdp-env.sh
cd qnx-artifacts

# Build for QEMU x86_64 or Raspberry Pi 5 / QEMU aarch64le
make ARCH=aarch64le

# Or configure via CMake + QNX Toolchain
cmake -B build -DCMAKE_TOOLCHAIN_FILE=qnx-toolchain.cmake -DQNX_ARCH=aarch64le
cmake --build build

# Package bootable QNX IFS image (procnto-smp-instr + devc-serminiuart + slogger2 + pps)
mkifs -v neutrinopulse-rpi5.build neutrinopulse-rpi5.ifs
```

### 4. Sample Expected QNX 8.0 Target Output

```text
# pidin -p neutrino_ipc_server sched
     pid tid name               prio STATE       Blocked
   45079   1 neutrino_ipc_server 28f RECEIVE     1

# slog2info -w
[NeutrinoPulse] Unified QNX 8.0 Server ready: chid=1 path=/dev/neutrinopulse0 cps=54000000
[NeutrinoPulse Client] seq=1 status=0 rtt=42 us
```

---

## Evidence of QNX 8.0 Use (File-by-File Verification Map)

| QNX 8.0 Primitive / Artifact | Exact Repository Path & Lines | Verification / Role |
| --- | --- | --- |
| `dispatch_create()`, `name_attach(dpp, ...)`, `message_attach()`, `MsgReply()` | `qnx-artifacts/src/neutrino_ipc_server.c:89-147`, `src/engine/qnxArtifactGenerator.ts:162-215` | Unified GNS + resource manager dispatch loop |
| `name_open()`, `TimerTimeout()`, `MsgSend()`, `ClockCycles()` | `qnx-artifacts/src/neutrino_ipc_client.c:42-72`, `src/engine/qnxArtifactGenerator.ts:285-305` | Bounded-latency real-time client |
| `resmgr_attach()`, `iofunc_func_init()`, `ThreadCtl(_NTO_TCTL_IO)` | `qnx-artifacts/src/neutrino_ipc_server.c:81-119`, `src/data/presets.ts:10-25` | User-space device resource manager |
| `SCHED_FIFO`, `SCHED_RR`, SMP `coreAffinity` RMPA & WCET | `src/engine/qnxDeterministicVerifier.ts:121-295`, `src/components/WcetOscilloscope.tsx` | Rules `QNX-SCHED-002` & `QNX-WCET-003` |
| QNX POSIX Publish-Subscribe (`/pps/...`) | `src/data/presets.ts:52-65`, `qnx-artifacts/neutrinopulse-rpi5.build:19-20` | Rule `QNX-BUILD-004` (`pps -m /pps`) |
| `qcc` (`-Vgcc_ntox86_64`, `-Vgcc_ntoaarch64le`), `CMakeLists.txt`, `.zip` bundle | `qnx-artifacts/Makefile:1-35`, `qnx-artifacts/CMakeLists.txt:1-11`, `qnx-artifacts/qnx-toolchain.cmake:1-25`, `src/lib/zipBuilder.ts` | Cross-platform QNX 8.0 build & packaging |
| `mkifs` `.build` IFS script (`procnto-smp-instr`, `devc-serminiuart`, `slogger2`) | `qnx-artifacts/neutrinopulse-rpi5.build:6-49`, `src/engine/qnxArtifactGenerator.ts:389-447` | Bootable target image packaging |
| Hands-on QNX 8.0 Codelab | `codelab/CODELAB.md`, `src/components/InteractiveCodelabView.tsx` | 5-step reproducible QNX 8.0 lab |

---

## License

Released under the **MIT License**. See [`LICENSE`](./LICENSE).
