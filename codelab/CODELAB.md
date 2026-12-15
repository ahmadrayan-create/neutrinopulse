# Building & Verifying Deadlock-Free Neutrino IPC Pipelines on QNX SDP 8.0

**Target Audience:** Embedded systems engineers, robotics developers, and hackathon builders targeting QNX Neutrino RTOS 8.0  
**Estimated Duration:** 35 minutes  
**QNX Version:** QNX SDP 8.0 (QNX Everywhere)  
**Target Hardware:** QEMU (`x86_64` / `aarch64le`) and Raspberry Pi 5 (`bcm2712`)  
**Toolchain:** `qcc` (`ntox86_64-gcc` / `ntoaarch64-gcc`), GNU Make, CMake (`CMakeLists.txt` + `qnx-toolchain.cmake`), `mkifs`, and QNX Toolkit for VS Code

---

## Prerequisites

1. A free non-commercial **QNX SDP 8.0** license via QNX Everywhere (`source ~/qnx800/qnxsdp-env.sh`).
2. Node.js 20+ (to run the **NeutrinoPulse Studio** host workbench locally) or access to the hosted NeutrinoPulse Studio web workbench.
3. Optional target environment: QNX Quick Start Target QEMU image (`x86_64` or `aarch64le`) or Raspberry Pi 5 with the `bcm2712` BSP.

---

## Step 1: Understand Synchronous Neutrino IPC vs. Linux Sockets

In QNX Neutrino RTOS 8.0, inter-process communication is built on synchronous message passing (`MsgSend()`, `MsgReceive()`, `MsgReply()`). Unlike Linux POSIX sockets or pipes where data buffers across kernel queues, a QNX client calling `MsgSend()` blocks directly in `STATE_SEND` (and `STATE_REPLY` once received) until the server finishes and calls `MsgReply()`.

Inspect `qnx-artifacts/src/neutrino_ipc_client.c` (lines 58–68):

```c
uint64_t timeout = NP_TIMEOUT_NS; /* 1 ms bounded timeout */
TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &timeout, NULL);
if (MsgSend(coid, &req, sizeof(req), &rep, sizeof(rep)) == -1) {
    perror("MsgSend");
}
```

---

## Step 2: Detect & Eliminate SEND-Blocked IPC Deadlocks

If Thread A calls `MsgSend()` to Thread B while Thread B calls `MsgSend()` back to Thread A, both enter permanent `STATE_SEND` / `STATE_REPLY` deadlock.

1. Open **NeutrinoPulse Studio** and switch the Preset Selector to **`Fault Injection: SEND-Blocked Deadlock & Priority Inversion`**.
2. Observe Rule **`QNX-IPC-001`** in the **Deterministic Verifier**: it runs a pure TypeScript DFS cycle check (`src/engine/qnxDeterministicVerifier.ts`, lines 16–119) and flags the exact cycle `motion_safety_mon -> diag_log_resmgr -> motion_safety_mon`.
3. Click **Auto-Fix Faults** (`autoFixQnxSystem`, lines 354–440) to convert the reverse callback edge into an asynchronous **`Pulse_Async`** notification (`SIGEV_PULSE_INIT` / `MsgSendPulse()`).

---

## Step 3: Unify `dispatch_t` Resource Managers & Prevent `SCHED_FIFO` Priority Inversion

QNX drivers run in user space via `dispatch_create()`, `name_attach(dpp, ...)`, `resmgr_attach()`, and `message_attach()`. Never leave an orphaned `dispatch_t *dpp` unattached to `dispatch_block()`/`dispatch_handler()`—unifying GNS name resolution and POSIX `/dev/...` path handling on a single `dispatch_t` ensures `waitfor /dev/neutrinopulse0 4` succeeds reliably on boot.

Verify `qnx-artifacts/src/neutrino_ipc_server.c` (lines 80–151):
- Elevates thread scheduling with `pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp)`.
- Creates a unified `dispatch_t *dpp = dispatch_create()`, attaches `NP_ATTACH_POINT` via `name_attach(dpp, ...)`, binds `/dev/neutrinopulse0` via `resmgr_attach()`, registers custom messages via `message_attach()`, and dispatches inside `dispatch_block(ctp)` / `dispatch_handler(ctp)`.

In the workbench, inspect the **SMP Multi-Core Timing Oscilloscope** to verify per-core utilization (`coreMetrics`) and Rate-Monotonic Priority Assignment (shorter period gets higher priority on shared `coreAffinity`).

---

## Step 4: Export & Cross-Compile with `qcc`, GNU Make, or CMake

Click **QNX 8.0 Artifacts -> Download QNX Project (.zip)** in NeutrinoPulse Studio to download `neutrinopulse-qnx8-bundle.zip` (cross-platform on Windows, macOS, and Linux), or compile directly from `qnx-artifacts/`:

```bash
source ~/qnx800/qnxsdp-env.sh
cd qnx-artifacts

# Option A: GNU Make (QEMU x86_64 or Raspberry Pi 5 / QEMU aarch64le)
make ARCH=x86_64
make ARCH=aarch64le

# Option B: CMake + QNX Toolchain
cmake -B build -DCMAKE_TOOLCHAIN_FILE=qnx-toolchain.cmake -DQNX_ARCH=aarch64le
cmake --build build
```

---

## Step 5: Build a Bootable QNX `.build` IFS Image & Verify on Target

Package the instrumented microkernel (`procnto-smp-instr`), serial console driver (`devc-serminiuart` + `reopen /dev/ser1`), `slogger2`, QNX PPS (`pps -m /pps`), and your binaries:

```bash
mkifs -v neutrinopulse-rpi5.build neutrinopulse-rpi5.ifs
```

### Target Troubleshooting & Expected Output

On the running QNX 8.0 target console:

```sh
# Inspect process priorities, SCHED_FIFO flags, and IPC blocked states
pidin -p neutrino_ipc_server sched

# Expected output:
#      pid tid name               prio STATE       Blocked
#    45079   1 neutrino_ipc_server 28f RECEIVE     1

# Inspect system logs emitted by slogger2
slog2info -w
```
