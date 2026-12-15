/*
 * NeutrinoPulse Studio — Reference QNX SDP 8.0 Unified Resource Manager & IPC Server
 * Uses genuine QNX Neutrino APIs: ThreadCtl, dispatch_create, name_attach(dpp, ...),
 * resmgr_attach, iofunc_func_init, message_attach, dispatch_context_alloc,
 * dispatch_block, dispatch_handler, MsgReply, ClockCycles, SCHED_FIFO.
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
#include <sys/iofunc.h>
#include <sys/neutrino.h>
#include <sys/stat.h>
#include <sys/syspage.h>

#define NP_ATTACH_NAME      "neutrinopulse_srv"
#define NP_RESMGR_PATH      "/dev/neutrinopulse0"
#define NP_MSG_CMD          (_IO_MAX + 1)
#define NP_MSG_MAX          (_IO_MAX + 64)
#define NP_PULSE_HEARTBEAT  (_PULSE_CODE_MINAVAIL + 1)

typedef struct {
    uint16_t type;
    uint16_t subtype;
    uint32_t seq;
    uint64_t tx_cycles;
    uint8_t  payload[128];
} np_msg_t;

typedef struct {
    int32_t  status;
    uint32_t seq;
    uint64_t exec_cycles;
} np_reply_t;

static int set_fifo_priority(int prio) {
    struct sched_param sp;
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = prio;
    return pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
}

static int ipc_msg_callback(message_context_t *ctp, int type, unsigned flags, void *handle) {
    (void)flags;
    (void)handle;

    if (type < NP_MSG_CMD || type > NP_MSG_MAX) {
        return 0;
    }

    const np_msg_t *msg = (const np_msg_t *)ctp->msg;
    np_reply_t rep;
    uint64_t t0 = ClockCycles();

    memset(&rep, 0, sizeof(rep));
    rep.status = EOK;
    rep.seq = msg->seq;
    rep.exec_cycles = ClockCycles() - t0;

    if (MsgReply(ctp->rcvid, EOK, &rep, sizeof(rep)) == -1) {
        perror("MsgReply");
    }
    return 0;
}

static int pulse_heartbeat_callback(message_context_t *ctp, int code, unsigned flags, void *handle) {
    (void)code;
    (void)flags;
    (void)handle;
    printf("[NeutrinoPulse] Asynchronous pulse received (val=%d)\n",
           ctp->msg->pulse.value.sival_int);
    return 0;
}

int main(void) {
    if (ThreadCtl(_NTO_TCTL_IO, 0) == -1) {
        perror("ThreadCtl(_NTO_TCTL_IO)");
    }

    if (set_fifo_priority(28) != EOK) {
        fprintf(stderr, "Warning: could not set SCHED_FIFO prio=28 (run as root or procmgr)\n");
    }

    dispatch_t *dpp = dispatch_create();
    if (dpp == NULL) {
        perror("dispatch_create");
        return EXIT_FAILURE;
    }

    name_attach_t *attach = name_attach(dpp, NP_ATTACH_NAME, 0);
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
    resmgr_attr.msg_max_size = sizeof(np_msg_t);

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
    iofunc_attr_init(&io_attr, S_IFNAM | 0666, 0, 0);

    if (resmgr_attach(dpp, &resmgr_attr, NP_RESMGR_PATH, _FTYPE_ANY, 0,
                      &connect_funcs, &io_funcs, &io_attr) == -1) {
        perror("resmgr_attach");
        name_detach(attach, 0);
        return EXIT_FAILURE;
    }

    if (message_attach(dpp, NULL, NP_MSG_CMD, NP_MSG_MAX, ipc_msg_callback, NULL) == -1) {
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
    printf("[NeutrinoPulse] Unified QNX 8.0 Server ready: chid=%d path=%s cps=%" PRIu64 "\n",
           attach->chid, NP_RESMGR_PATH, cps);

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
