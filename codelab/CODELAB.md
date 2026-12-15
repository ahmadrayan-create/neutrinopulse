# Building & Verifying Deadlock-Free Neutrino IPC Pipelines on QNX SDP 8.0

**Target Audience:** Embedded systems engineers, robotics developers, and hackathon builders targeting QNX Neutrino RTOS 8.0  
**Estimated Duration:** 35 minutes  
**QNX Version:** QNX SDP 8.0 (QNX Everywhere)  
**Target Hardware:** QEMU (`x86_64` / `aarch64le`) and Raspberry Pi 5 (`bcm2712`)  
**Toolchain:** `qcc` (`ntox86_64-gcc` / `ntoaarch64-gcc`), GNU Make, CMake, `mkifs`, and QNX Toolkit for VS Code

---

## Prerequisites

1. A free non-commercial **QNX SDP 8.0** license via QNX Everywhere (`source ~/qnx800/qnxsdp-env.sh`).
2. Node.js 20+ (to run the **NeutrinoPulse Studio** host workbench locally) or access to the hosted NeutrinoPulse Studio web workbench.
3. Optional target environment: QNX Quick Start Target QEMU image (`x86_64` or `aarch64le`) or Raspberry Pi 5 with the `bcm2712` BSP.

---

## Step 1: Understand Synchronous Neutrino IPC vs. Linux Sockets

In QNX Neutrino RTOS 8.0, inter-process communication is built on synchronous message passing (`MsgSend()`, `MsgReceive()`, `MsgReply()`). Unlike Linux POSIX sockets or pipes where data buffers across kernel queues, a QNX client calling `MsgSend()` blocks directly in `STATE_SEND` (and `STATE_REPLY` once received) until the server finishes and calls `MsgReply()`.

Inspect `qnx-artifacts/src/neutrino_ipc_client.c`:

```c
uint64_t timeout = 1000ULL * 1000ULL; /* 1 ms bounded timeout */
TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &timeout, NULL);
if (MsgSend(coid, &req, sizeof(req), &rep, sizeof(rep)) == -1) {
    perror("MsgSend");
}
```

---

## Step 2: Detect & Eliminate SEND-Blocked IPC Deadlocks

If Thread A calls `MsgSend()` to Thread B while Thread B calls `MsgSend()` back to Thread A, both enter permanent `STATE_SEND` / `STATE_REPLY` deadlock.

1. Open **NeutrinoPulse Studio** and switch the Preset Selector to **`Fault Injection: SEND-Blocked Deadlock & Priority Inversion`**.
2. Observe Rule **`QNX-IPC-001`** in the **Deterministic Verifier**: it runs a pure TypeScript DFS cycle check (`src/engine/qnxDeterministicVerifier.ts`) and flags the exact cycle `motion_safety_mon -> diag_log_resmgr -> motion_safety_mon`.
3. Click **Auto-Fix Faults** to convert the reverse callback edge into an asynchronous **`Pulse_Async`** notification (`MsgDeliverEvent()`).

---

## Step 3: Prevent `SCHED_FIFO` Priority Inversion in Resource Managers

QNX drivers run in user space via `resmgr_attach()` and `iofunc_func_init()`. When a high-priority client (`SCHED_FIFO` priority 30) sends synchronously to a low-priority server (priority 10), medium-priority threads can starve the server.

Verify that `qnx-artifacts/src/neutrino_ipc_server.c` elevates thread priority with `pthread_setschedparam(..., SCHED_FIFO, ...)` and attaches `/dev/neutrinopulse0` cleanly in user space.

---

## Step 4: Cross-Compile with `qcc` for QEMU or Raspberry Pi 5

```bash
source ~/qnx800/qnxsdp-env.sh
cd qnx-artifacts

# For QEMU x86_64:
make ARCH=x86_64

# For Raspberry Pi 5 / QEMU aarch64le:
make ARCH=aarch64le
```

Or configure with CMake:

```bash
cmake -B build -DCMAKE_TOOLCHAIN_FILE=qnx-toolchain.cmake -DQNX_ARCH=aarch64le
cmake --build build
```

---

## Step 5: Build a Bootable QNX `.build` IFS Image & Verify on Target

Package the microkernel (`procnto-smp-instr`), `slogger2`, QNX PPS (`pps -m /pps`), and your binaries:

```bash
mkifs -v neutrinopulse-rpi5.build neutrinopulse-rpi5.ifs
```

### Target Troubleshooting Commands

On the running QNX 8.0 target shell:

```sh
# Inspect active processes, threads, priorities, and SEND/REPLY blocked states
pidin

# Inspect system logs emitted by slogger2
slog2info
```
