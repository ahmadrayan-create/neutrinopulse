/*
 * NeutrinoPulse Studio — Reference QNX SDP 8.0 User-Space Resource Manager & IPC Server
 * Uses genuine QNX Neutrino APIs: ThreadCtl, ChannelCreate, name_attach, resmgr_attach,
 * iofunc_func_init, MsgReceive, MsgReply, ClockCycles, SCHED_FIFO.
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
#include <sys/syspage.h>

#define NP_ATTACH_NAME   "neutrinopulse_srv"
#define NP_RESMGR_PATH   "/dev/neutrinopulse0"
#define NP_MSG_CMD       (_IO_MAX + 1)
#define NP_PULSE_HEARTBEAT (_PULSE_CODE_MINAVAIL + 1)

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

int main(void) {
    if (ThreadCtl(_NTO_TCTL_IO, 0) == -1) {
        perror("ThreadCtl(_NTO_TCTL_IO)");
    }

    if (set_fifo_priority(28) != EOK) {
        fprintf(stderr, "Warning: could not set SCHED_FIFO prio=28 (run as root or procmgr)\n");
    }

    name_attach_t *attach = name_attach(NULL, NP_ATTACH_NAME, 0);
    if (attach == NULL) {
        perror("name_attach");
        return EXIT_FAILURE;
    }

    dispatch_t *dpp = dispatch_create();
    resmgr_attr_t resmgr_attr;
    iofunc_attr_t io_attr;
    resmgr_connect_funcs_t connect_funcs;
    resmgr_io_funcs_t io_funcs;

    if (dpp != NULL) {
        memset(&resmgr_attr, 0, sizeof(resmgr_attr));
        resmgr_attr.nparts_max = 1;
        resmgr_attr.msg_max_size = sizeof(np_msg_t);
        iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
        iofunc_attr_init(&io_attr, S_IFNAM | 0666, 0, 0);
        if (resmgr_attach(dpp, &resmgr_attr, NP_RESMGR_PATH, _FTYPE_ANY, 0,
                          &connect_funcs, &io_funcs, &io_attr) == -1) {
            perror("resmgr_attach");
        }
    }

    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    printf("[NeutrinoPulse] QNX 8.0 Server ready: chid=%d path=%s cps=%" PRIu64 "\n",
           attach->chid, NP_RESMGR_PATH, cps);

    union {
        np_msg_t msg;
        struct _pulse pulse;
    } rx;
    np_reply_t rep;
    struct _msg_info info;

    for (;;) {
        int rcvid = MsgReceive(attach->chid, &rx, sizeof(rx), &info);
        if (rcvid == -1) {
            perror("MsgReceive");
            continue;
        }
        if (rcvid == 0) {
            if (rx.pulse.code == NP_PULSE_HEARTBEAT) {
                printf("[NeutrinoPulse] Asynchronous pulse received (val=%d)\n", rx.pulse.value.sival_int);
            }
            continue;
        }

        uint64_t t0 = ClockCycles();
        if (rx.msg.type == _IO_CONNECT) {
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }

        memset(&rep, 0, sizeof(rep));
        rep.status = EOK;
        rep.seq = rx.msg.seq;
        rep.exec_cycles = ClockCycles() - t0;

        if (MsgReply(rcvid, EOK, &rep, sizeof(rep)) == -1) {
            perror("MsgReply");
        }
    }

    name_detach(attach, 0);
    return EXIT_SUCCESS;
}
