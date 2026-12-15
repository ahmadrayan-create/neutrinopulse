/*
 * NeutrinoPulse Studio — Reference QNX SDP 8.0 Real-Time Client
 * Connects via name_open()/ConnectAttach() and enforces bounded MsgSend() via TimerTimeout().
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

#define NP_ATTACH_NAME "neutrinopulse_srv"
#define NP_MSG_CMD     (_IO_MAX + 1)
#define NP_TIMEOUT_NS  (1000ULL * 1000ULL) /* 1 ms bounded timeout */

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

int main(void) {
    struct sched_param sp;
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = 24;
    pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);

    int coid = name_open(NP_ATTACH_NAME, 0);
    if (coid == -1) {
        perror("name_open");
        return EXIT_FAILURE;
    }

    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    np_msg_t req;
    np_reply_t rep;

    for (uint32_t seq = 1; seq <= 10; seq++) {
        memset(&req, 0, sizeof(req));
        req.type = NP_MSG_CMD;
        req.seq = seq;
        req.tx_cycles = ClockCycles();

        uint64_t timeout = NP_TIMEOUT_NS;
        TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &timeout, NULL);

        uint64_t t0 = ClockCycles();
        if (MsgSend(coid, &req, sizeof(req), &rep, sizeof(rep)) == -1) {
            perror("MsgSend");
            break;
        }
        uint64_t rtt_us = ((ClockCycles() - t0) * 1000000ULL) / (cps ? cps : 1);
        printf("[NeutrinoPulse Client] seq=%u status=%d rtt=%" PRIu64 " us\n",
               rep.seq, rep.status, rtt_us);

        struct timespec delay = { .tv_sec = 0, .tv_nsec = 5000000L };
        nanosleep(&delay, NULL);
    }

    name_close(coid);
    return EXIT_SUCCESS;
}
