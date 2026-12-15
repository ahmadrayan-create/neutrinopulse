import type { GeneratedArtifacts, QnxSystemPreset } from '../types/qnx';

function sanitizeCIdent(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[0-9]/.test(cleaned) ? `qnx_${cleaned}` : cleaned || 'qnx_node';
}

export function generateQnxArtifacts(system: QnxSystemPreset): GeneratedArtifacts {
  const arch = system.buildConfig.targetArch;
  const qccArchFlag = arch === 'x86_64' ? '-Vgcc_ntox86_64' : '-Vgcc_ntoaarch64le';
  const serverNode =
    system.nodes.find((n) => n.role === 'server') ??
    system.nodes.find((n) => n.role === 'resmgr') ??
    system.nodes[0];
  const clientNode =
    system.nodes.find((n) => n.id !== serverNode?.id) ??
    system.nodes[0];
  const resmgrNode = system.nodes.find((n) => n.role === 'resmgr');
  const ppsNode = system.nodes.find((n) => n.role === 'pps_broker');

  const serverName = sanitizeCIdent(serverNode?.name ?? 'neutrino_srv');
  const rawClientName = sanitizeCIdent(clientNode?.name ?? 'neutrino_cli');
  const clientName = rawClientName === serverName ? `${rawClientName}_client` : rawClientName;

  const serverPrio = serverNode?.priority ?? 28;
  const clientPrio = clientNode?.priority ?? 24;
  const serverPolicy = serverNode?.schedPolicy ?? 'SCHED_FIFO';
  const clientPolicy = clientNode?.schedPolicy ?? 'SCHED_FIFO';
  const devPath = resmgrNode?.ppsPath || '/dev/neutrinopulse0';
  const ppsObjectPath =
    ppsNode?.ppsPath && ppsNode.ppsPath.startsWith('/pps')
      ? ppsNode.ppsPath
      : '/pps/qnx/neutrinopulse/state';

  const firstSyncEdge = system.edges.find((e) => e.mechanism === 'MsgSend_Sync') ?? system.edges[0];
  const hasPulse = system.edges.some((e) => e.mechanism === 'Pulse_Async');
  const hasPps =
    system.buildConfig.enablePps &&
    (system.edges.some((e) => e.mechanism === 'PPS_Delta') || Boolean(ppsNode));

  const payloadSize = Math.max(32, Math.min(4096, firstSyncEdge?.payloadBytes ?? 128));
  const timeoutUs = Math.max(100, firstSyncEdge?.timeoutUs || 1000);
  const channelSym = sanitizeCIdent(firstSyncEdge?.channelSymbol ?? 'NP_IPC_CHID').toUpperCase();

  const ppsHelperBlock = hasPps
    ? `
static void publish_pps_delta(uint32_t seq, uint64_t exec_cycles) {
    int fd = open("${ppsObjectPath}", O_WRONLY | O_CREAT, 0666);
    if (fd != -1) {
        dprintf(fd, "seq:n:%u\\nexec_cycles:n:%" PRIu64 "\\nstatus::nominal\\n",
                seq, exec_cycles);
        close(fd);
    }
}
`
    : '';

  const pulseClientBlock = hasPulse
    ? `
    /* Asynchronous non-blocking Pulse notification (breaks cyclic wait dependencies) */
    struct sigevent pulse_ev;
    SIGEV_PULSE_INIT(&pulse_ev, coid, SIGEV_PULSE_PRIO_INHERIT, NP_PULSE_HEARTBEAT, 1);
    if (MsgSendPulse(coid, ${clientPrio}, NP_PULSE_HEARTBEAT, (int)pulse_ev.sigev_value.sival_int) == -1) {
        perror("MsgSendPulse");
    }
`
    : '';

  const serverC = `/*
 * NeutrinoPulse Studio — Generated QNX SDP 8.0 Unified Resource Manager & IPC Server
 * System: ${system.name}
 * Target: ${arch} (${system.buildConfig.boardProfile})
 */
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/neutrino.h>
#include <sys/stat.h>
#include <sys/syspage.h>
#include <unistd.h>

#define NP_ATTACH_POINT     "${serverName}_ipc"
#define NP_RESMGR_PATH      "${devPath}"
#define NP_MSG_TYPE_CMD     (_IO_MAX + 1)
#define NP_MSG_TYPE_MAX     (_IO_MAX + 64)
#define NP_PULSE_HEARTBEAT  (_PULSE_CODE_MINAVAIL + 1)
#define NP_PAYLOAD_BYTES    ${payloadSize}

typedef struct {
    uint16_t type;
    uint16_t subtype;
    uint32_t seq;
    uint64_t tx_cycles;
    uint8_t  payload[NP_PAYLOAD_BYTES];
} np_ipc_msg_t;

typedef struct {
    int32_t  status;
    uint32_t seq;
    uint64_t exec_cycles;
} np_ipc_reply_t;

static int configure_realtime_thread(int prio, int policy) {
    struct sched_param sp;
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = prio;
    if (pthread_setschedparam(pthread_self(), policy, &sp) != EOK) {
        perror("pthread_setschedparam");
        return -1;
    }
    return 0;
}
${ppsHelperBlock}
static int ipc_msg_callback(message_context_t *ctp, int type, unsigned flags, void *handle) {
    (void)flags;
    (void)handle;

    if (type < NP_MSG_TYPE_CMD || type > NP_MSG_TYPE_MAX) {
        return 0;
    }

    const np_ipc_msg_t *msg = (const np_ipc_msg_t *)ctp->msg;
    np_ipc_reply_t reply;
    uint64_t t_start = ClockCycles();

    memset(&reply, 0, sizeof(reply));
    reply.status = EOK;
    reply.seq = msg->seq;
    reply.exec_cycles = ClockCycles() - t_start;
${hasPps ? '\n    publish_pps_delta(reply.seq, reply.exec_cycles);\n' : ''}
    if (MsgReply(ctp->rcvid, EOK, &reply, sizeof(reply)) == -1) {
        perror("MsgReply");
    }
    return 0;
}

static int pulse_heartbeat_callback(message_context_t *ctp, int code, unsigned flags, void *handle) {
    (void)code;
    (void)flags;
    (void)handle;
    printf("[NeutrinoPulse] Async pulse received (val=%d)\\n",
           ctp->msg->pulse.value.sival_int);
    return 0;
}

int main(void) {
    /* Request I/O privilege when acting as user-space hardware resource manager */
    ThreadCtl(_NTO_TCTL_IO, 0);

    if (configure_realtime_thread(${serverPrio}, ${serverPolicy}) != 0) {
        fprintf(stderr, "[%s] Warning: falling back to inherited priority\\n", "${serverName}");
    }

    dispatch_t *dpp = dispatch_create();
    if (dpp == NULL) {
        perror("dispatch_create");
        return EXIT_FAILURE;
    }

    name_attach_t *attach = name_attach(dpp, NP_ATTACH_POINT, 0);
    if (attach == NULL) {
        perror("name_attach");
        dispatch_destroy(dpp);
        return EXIT_FAILURE;
    }

    resmgr_attr_t resmgr_attr;
    iofunc_attr_t io_attr;
    resmgr_connect_funcs_t connect_funcs;
    resmgr_io_funcs_t io_funcs;

    memset(&resmgr_attr, 0, sizeof(resmgr_attr));
    resmgr_attr.nparts_max = 1;
    resmgr_attr.msg_max_size = sizeof(np_ipc_msg_t);

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
    iofunc_attr_init(&io_attr, S_IFNAM | 0666, 0, 0);

    if (resmgr_attach(dpp, &resmgr_attr, NP_RESMGR_PATH, _FTYPE_ANY, 0,
                      &connect_funcs, &io_funcs, &io_attr) == -1) {
        perror("resmgr_attach");
        name_detach(attach, 0);
        return EXIT_FAILURE;
    }

    if (message_attach(dpp, NULL, NP_MSG_TYPE_CMD, NP_MSG_TYPE_MAX, ipc_msg_callback, NULL) == -1) {
        perror("message_attach");
        name_detach(attach, 0);
        return EXIT_FAILURE;
    }

    pulse_attach(dpp, MSG_FLAG_ALLOC_PULSE, NP_PULSE_HEARTBEAT, pulse_heartbeat_callback, NULL);

    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        perror("dispatch_context_alloc");
        name_detach(attach, 0);
        return EXIT_FAILURE;
    }

    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    printf("[NeutrinoPulse] Server %s ready on chid=%d path=%s (%s, prio=%d, cps=%" PRIu64 ")\\n",
           "${serverName}", attach->chid, NP_RESMGR_PATH, "${serverPolicy}", ${serverPrio}, cps);

    for (;;) {
        ctp = dispatch_block(ctp);
        if (ctp == NULL) {
            perror("dispatch_block");
            break;
        }
        dispatch_handler(ctp);
    }

    dispatch_context_free(ctp);
    name_detach(attach, 0);
    return EXIT_SUCCESS;
}
`;

  const clientC = `/*
 * NeutrinoPulse Studio — Generated QNX SDP 8.0 Real-Time Client
 * Channel Symbol: ${channelSym}
 * Bounded Timeout: ${timeoutUs} us
 */
#include <errno.h>
#include <inttypes.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/syspage.h>
#include <time.h>

#define NP_MSG_TYPE_CMD     (_IO_MAX + 1)
#define NP_PULSE_HEARTBEAT  (_PULSE_CODE_MINAVAIL + 1)
#define NP_ATTACH_POINT     "${serverName}_ipc"
#define NP_TIMEOUT_NS       ((uint64_t)${timeoutUs}ULL * 1000ULL)
#define NP_PAYLOAD_BYTES    ${payloadSize}

typedef struct {
    uint16_t type;
    uint16_t subtype;
    uint32_t seq;
    uint64_t tx_cycles;
    uint8_t  payload[NP_PAYLOAD_BYTES];
} np_ipc_msg_t;

typedef struct {
    int32_t  status;
    uint32_t seq;
    uint64_t exec_cycles;
} np_ipc_reply_t;

int main(void) {
    struct sched_param sp;
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = ${clientPrio};
    pthread_setschedparam(pthread_self(), ${clientPolicy}, &sp);

    int coid = name_open(NP_ATTACH_POINT, 0);
    if (coid == -1) {
        perror("name_open");
        return EXIT_FAILURE;
    }

    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    np_ipc_msg_t req;
    np_ipc_reply_t rep;
${pulseClientBlock}
    for (uint32_t seq = 1; seq <= 10; seq++) {
        memset(&req, 0, sizeof(req));
        req.type = NP_MSG_TYPE_CMD;
        req.seq = seq;
        req.tx_cycles = ClockCycles();

        /* Bounded TimerTimeout prevents indefinite SEND/REPLY blocking */
        uint64_t timeout = NP_TIMEOUT_NS;
        TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &timeout, NULL);

        uint64_t t0 = ClockCycles();
        if (MsgSend(coid, &req, sizeof(req), &rep, sizeof(rep)) == -1) {
            perror("MsgSend");
            break;
        }
        uint64_t rtt_us = ((ClockCycles() - t0) * 1000000ULL) / (cps ? cps : 1);
        printf("[%s] seq=%u reply_status=%d rtt=%" PRIu64 "us\\n",
               "${clientName}", rep.seq, rep.status, rtt_us);

        struct timespec slp = { .tv_sec = 0, .tv_nsec = 5000000L };
        nanosleep(&slp, NULL);
    }

    name_close(coid);
    return EXIT_SUCCESS;
}
`;

  const makefile = `# NeutrinoPulse Studio — QNX SDP 8.0 Cross-Compilation Makefile
# Usage:
#   make ARCH=x86_64
#   make ARCH=aarch64le

ARCH ?= ${arch}

ifeq ($(ARCH),x86_64)
  QCC_VARIANT = -Vgcc_ntox86_64
else ifeq ($(ARCH),aarch64le)
  QCC_VARIANT = -Vgcc_ntoaarch64le
else
  $(error Unsupported ARCH=$(ARCH). Use x86_64 or aarch64le)
endif

CC      = qcc
CFLAGS  = $(QCC_VARIANT) -Wall -Wextra -O2 -g
LDFLAGS = $(QCC_VARIANT)

TARGETS = build/${serverName} build/${clientName}

all: $(TARGETS)

build:
\tmkdir -p build

build/${serverName}: src/neutrino_ipc_server.c | build
\t$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

build/${clientName}: src/neutrino_ipc_client.c | build
\t$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

clean:
\trm -rf build

.PHONY: all clean
`;

  const cmakeLists = `cmake_minimum_required(VERSION 3.16)
project(neutrinopulse_qnx8 C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

add_executable(${serverName} src/neutrino_ipc_server.c)
add_executable(${clientName} src/neutrino_ipc_client.c)

install(TARGETS ${serverName} ${clientName} RUNTIME DESTINATION bin)
`;

  const cmakeToolchain = `# NeutrinoPulse Studio — QNX SDP 8.0 CMake Toolchain File
# Configure: cmake -B build -DCMAKE_TOOLCHAIN_FILE=qnx-toolchain.cmake -DQNX_ARCH=${arch}

set(CMAKE_SYSTEM_NAME QNX)
set(QNX_ARCH "${arch}" CACHE STRING "Target QNX architecture (x86_64 or aarch64le)")

if(QNX_ARCH STREQUAL "x86_64")
  set(CMAKE_SYSTEM_PROCESSOR x86_64)
  set(QCC_TARGET "-Vgcc_ntox86_64")
elseif(QNX_ARCH STREQUAL "aarch64le")
  set(CMAKE_SYSTEM_PROCESSOR aarch64)
  set(QCC_TARGET "-Vgcc_ntoaarch64le")
else()
  message(FATAL_ERROR "Unsupported QNX_ARCH: \${QNX_ARCH}")
endif()

set(CMAKE_C_COMPILER   qcc)
set(CMAKE_CXX_COMPILER q++)

set(CMAKE_C_FLAGS_INIT   "\${QCC_TARGET} ${system.buildConfig.qccFlags.filter((f) => !f.startsWith('-V')).join(' ') || '-Wall -O2'}")
set(CMAKE_CXX_FLAGS_INIT "\${QCC_TARGET} -Wall -O2")

set(CMAKE_FIND_ROOT_PATH $ENV{QNX_TARGET}/\${QNX_ARCH})
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
`;

  const isRpi5 = system.buildConfig.boardProfile === 'rpi5-bcm2712';
  const serialDriverBin = isRpi5 ? 'devc-serminiuart' : 'devc-ser8250';
  const serialStartLine = isRpi5
    ? '    devc-serminiuart -e -F -b115200 0x107d001000^0,154 &'
    : '    devc-ser8250 -e -F -b115200 &';

  const bootHeader =
    arch === 'x86_64'
      ? `[virtual=x86_64,bios] .bootstrap = {\n    startup-x86 -D8250\n    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v\n}`
      : `[image=0x80000]\n[virtual=aarch64le,raw] .bootstrap = {\n    startup-${isRpi5 ? 'bcm2712-rpi5 -v -D miniuart' : 'qemu-virt'}\n    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v\n}`;

  const startupProcs = [
    `    /proc/boot/${serverName} &`,
    `    waitfor ${devPath} 4`,
    `    /proc/boot/${clientName} &`,
  ].join('\n');

  const binEntries = [
    `${serverName} = build/${serverName}`,
    `${clientName} = build/${clientName}`,
  ].join('\n');

  const sharedLibs = [
    'libc.so',
    ...(system.buildConfig.enablePps ? ['libpps.so'] : []),
    ...(system.buildConfig.enableSlog2 ? ['libslog2.so'] : []),
  ].join('\n');

  const ifsBuildFile = `# NeutrinoPulse Studio — QNX SDP 8.0 mkifs System Image (.build)
# Preset: ${system.name}
# Board:  ${system.buildConfig.boardProfile} (${qccArchFlag})
# Build:  mkifs -v neutrinopulse.build neutrinopulse-${arch}.ifs
# Note:   procnto-smp-instr supports kernel instrumentation via tracelogger.

${bootHeader}

[+script] .script = {
    display_msg "Booting NeutrinoPulse QNX SDP 8.0 Image (${system.buildConfig.boardProfile})..."
${serialStartLine}
    waitfor /dev/ser1 4
    reopen /dev/ser1

    ${system.buildConfig.enableSlog2 ? 'slogger2 -s 16384 &' : '# slogger2 disabled'}
    ${system.buildConfig.enablePps ? 'pps -m /pps &\n    waitfor /pps 4' : '# pps disabled'}
${startupProcs}
    devc-pty &
    ksh &
}

[type=link] /bin/sh = /proc/boot/ksh
[type=link] /dev/console = /dev/ser1
[type=link] /tmp = /dev/shmem

${sharedLibs}

[data=copy]
${serialDriverBin}
devc-pty
ksh
${system.buildConfig.enableSlog2 ? 'slogger2\nslog2info\n' : ''}${system.buildConfig.enablePps ? 'pps\n' : ''}pidin

${binEntries}
`;

  return {
    serverC,
    clientC,
    makefile,
    cmakeLists,
    cmakeToolchain,
    ifsBuildFile,
  };
}
