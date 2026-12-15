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

  const serverName = sanitizeCIdent(serverNode?.name ?? 'neutrino_srv');
  const clientName = sanitizeCIdent(clientNode?.name ?? 'neutrino_cli');
  const serverPrio = serverNode?.priority ?? 28;
  const clientPrio = clientNode?.priority ?? 24;
  const serverPolicy = serverNode?.schedPolicy ?? 'SCHED_FIFO';
  const clientPolicy = clientNode?.schedPolicy ?? 'SCHED_FIFO';
  const devPath = resmgrNode?.ppsPath || '/dev/neutrinopulse0';
  const firstSyncEdge = system.edges.find((e) => e.mechanism === 'MsgSend_Sync') ?? system.edges[0];
  const payloadSize = Math.max(32, Math.min(4096, firstSyncEdge?.payloadBytes ?? 128));
  const timeoutUs = Math.max(100, firstSyncEdge?.timeoutUs || 1000);
  const channelSym = sanitizeCIdent(firstSyncEdge?.channelSymbol ?? 'NP_IPC_CHID').toUpperCase();

  const serverC = `/*
 * NeutrinoPulse Studio — Generated QNX SDP 8.0 Server / Resource Manager
 * System: ${system.name}
 * Target: ${arch} (${system.buildConfig.boardProfile})
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/neutrino.h>
#include <sys/syspage.h>

#define NP_MSG_TYPE_CMD   (_IO_MAX + 1)
#define NP_ATTACH_POINT   "${serverName}_ipc"
#define NP_RESMGR_PATH    "${devPath}"
#define NP_PAYLOAD_BYTES  ${payloadSize}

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

int main(void) {
    /* Request I/O privilege when acting as user-space hardware resource manager */
    ThreadCtl(_NTO_TCTL_IO, 0);

    if (configure_realtime_thread(${serverPrio}, ${serverPolicy}) != 0) {
        fprintf(stderr, "[%s] Warning: falling back to inherited priority\\n", "${serverName}");
    }

    name_attach_t *attach = name_attach(NULL, NP_ATTACH_POINT, 0);
    if (attach == NULL) {
        perror("name_attach");
        return EXIT_FAILURE;
    }

    /* Optional resource manager binding for ${devPath} */
    dispatch_t *dpp = dispatch_create();
    resmgr_attr_t resmgr_attr;
    iofunc_attr_t io_attr;
    resmgr_connect_funcs_t connect_funcs;
    resmgr_io_funcs_t io_funcs;

    if (dpp != NULL) {
        memset(&resmgr_attr, 0, sizeof(resmgr_attr));
        resmgr_attr.nparts_max = 1;
        resmgr_attr.msg_max_size = sizeof(np_ipc_msg_t);
        iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
        iofunc_attr_init(&io_attr, S_IFNAM | 0666, 0, 0);
        resmgr_attach(dpp, &resmgr_attr, NP_RESMGR_PATH, _FTYPE_ANY, 0,
                      &connect_funcs, &io_funcs, &io_attr);
    }

    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    printf("[NeutrinoPulse] Server %s listening on chid=%d (%s, prio=%d, cps=%llu)\\n",
           "${serverName}", attach->chid, "${serverPolicy}", ${serverPrio},
           (unsigned long long)cps);

    np_ipc_msg_t msg;
    np_ipc_reply_t reply;
    struct _msg_info info;

    for (;;) {
        int rcvid = MsgReceive(attach->chid, &msg, sizeof(msg), &info);
        if (rcvid == -1) {
            perror("MsgReceive");
            continue;
        }
        if (rcvid == 0) {
            /* Pulse received (asynchronous non-blocking event) */
            continue;
        }

        uint64_t t_start = ClockCycles();
        if (msg.type == _IO_CONNECT) {
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }

        memset(&reply, 0, sizeof(reply));
        reply.status = EOK;
        reply.seq = msg.seq;
        uint64_t t_end = ClockCycles();
        reply.exec_cycles = t_end - t_start;

        if (MsgReply(rcvid, EOK, &reply, sizeof(reply)) == -1) {
            perror("MsgReply");
        }
    }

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

#define NP_MSG_TYPE_CMD  (_IO_MAX + 1)
#define NP_ATTACH_POINT  "${serverName}_ipc"
#define NP_TIMEOUT_NS    ((uint64_t)${timeoutUs}ULL * 1000ULL)
#define NP_PAYLOAD_BYTES ${payloadSize}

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

TARGETS = build/$(serverName) build/$(clientName)

all: $(TARGETS)

build:
\tmkdir -p build

build/$(serverName): src/neutrino_ipc_server.c | build
\t$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

build/$(clientName): src/neutrino_ipc_client.c | build
\t$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

clean:
\trm -rf build

.PHONY: all clean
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

  const bootHeader =
    arch === 'x86_64'
      ? `[virtual=x86_64,bios] .bootstrap = {\n    startup-x86 -D8250\n    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v\n}`
      : `[image=0x80000]\n[virtual=aarch64le,raw] .bootstrap = {\n    startup-${system.buildConfig.boardProfile === 'rpi5-bcm2712' ? 'bcm2712-rpi5 -v -D miniuart' : 'qemu-virt'}\n    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v\n}`;

  const startupProcs = system.nodes
    .map((n) => `    /proc/boot/${sanitizeCIdent(n.name)} &`)
    .join('\n');

  const binEntries = system.nodes
    .map((n) => `${sanitizeCIdent(n.name)} = build/${sanitizeCIdent(n.name)}`)
    .join('\n');

  const ifsBuildFile = `# NeutrinoPulse Studio — QNX SDP 8.0 mkifs System Image (.build)
# Preset: ${system.name}
# Board:  ${system.buildConfig.boardProfile} (${qccArchFlag})
# Build:  mkifs -v target.build neutrinopulse-${arch}.ifs

${bootHeader}

[+script] .script = {
    display_msg "Booting NeutrinoPulse QNX SDP 8.0 Image (${system.buildConfig.boardProfile})..."
    ${system.buildConfig.enableSlog2 ? 'slogger2 -s 16384 &' : '# slogger2 disabled'}
    ${system.buildConfig.enablePps ? 'pps -m /pps &\n    waitfor /pps 4' : '# pps disabled'}
${startupProcs || '    # No user processes configured'}
    devc-pty &
    ksh &
}

[type=link] /bin/sh = /proc/boot/ksh
[type=link] /dev/console = /dev/ser1
[type=link] /tmp = /dev/shmem

libc.so
libpps.so
libslog2.so

[data=copy]
devc-pty
ksh
${system.buildConfig.enableSlog2 ? 'slogger2\nslog2info\n' : ''}${system.buildConfig.enablePps ? 'pps\n' : ''}pidin
${binEntries}
`;

  return {
    serverC,
    clientC,
    makefile,
    cmakeToolchain,
    ifsBuildFile,
  };
}
