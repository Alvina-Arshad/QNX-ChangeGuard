/*
 * cg_node: QNX ChangeGuard demonstration service (QNX SDP 8.0).
 *
 * SYNTHETIC medical-equipment style service used ONLY to observe SLM restart
 * behaviour in an isolated slm instance. It is not medical software.
 *
 * The same source is installed under five names (cg_logger, cg_sensor,
 * cg_processor, cg_alert, cg_display) so that `slmctl "active -v"` output,
 * which reports the configured command, maps unambiguously to a component.
 *
 * QNX APIs used (QNX SDP 8.0 C Library Reference):
 *   name_attach() / name_detach()   register /dev/name/local/<name>
 *   name_open()   / name_close()    connect to another service by name
 *   MsgReceive() / MsgReply() / MsgError() / MsgSend()   synchronous message passing
 *   ConnectDetach()                 on _PULSE_CODE_DISCONNECT
 *
 * Options:
 *   -n name      register this name with name_attach() (required)
 *   -s server    poll this server for values (MsgSend), reconnect on loss
 *   -r hz        internal sample rate for a source (default 10)
 *   -o file      act as the log sink: append received log messages to file
 *   -L logger    name of the log sink to send to (default cg_logger; "none" disables)
 *   -d dir       directory for the lifecycle event file (default /data/changeguard/run)
 *
 * Lifecycle evidence: every start, readiness, connection change and stop is
 * appended to <dir>/<name>.events as one tab-separated line:
 *   realtime_ms  monotonic_ms  pid  ppid  EVENT  detail
 * Each line is written with a single write() on an O_APPEND descriptor.
 */

#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <pthread.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <sys/dispatch.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>

#define CG_MSG_READ (_IO_MAX + 1)
#define CG_MSG_LOG  (_IO_MAX + 2)
#define CG_LOG_TEXT 160

typedef struct {
    uint16_t type;
    uint16_t subtype;
} cg_hdr_t;

typedef struct {
    cg_hdr_t hdr;
} cg_read_msg_t;

typedef struct {
    int32_t status;
    uint32_t seq;
    int32_t server_pid;
    int32_t value_milli;
} cg_read_reply_t;

typedef struct {
    cg_hdr_t hdr;
    int32_t sender_pid;
    char text[CG_LOG_TEXT];
} cg_log_msg_t;

typedef union {
    uint16_t type;
    struct _pulse pulse;
    cg_hdr_t hdr;
    cg_read_msg_t read;
    cg_log_msg_t log;
} cg_recv_t;

static const char *g_name;
static const char *g_server;
static const char *g_logger = "cg_logger";
static const char *g_logfile;
static const char *g_rundir = "/data/changeguard/run";
static int g_rate_hz = 10;

static volatile sig_atomic_t g_stop_signal;
static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static int32_t g_value_milli;
static uint32_t g_seq;
static FILE *g_sink;

/* ------------------------------------------------------------ evidence */

static int64_t now_ms(clockid_t clk) {
    struct timespec ts;
    clock_gettime(clk, &ts);
    return (int64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

static void lifecycle(const char *event, const char *fmt, ...) {
    char path[256], detail[192] = "", line[512];
    if (fmt) {
        va_list ap;
        va_start(ap, fmt);
        vsnprintf(detail, sizeof detail, fmt, ap);
        va_end(ap);
    }
    snprintf(path, sizeof path, "%s/%s.events", g_rundir, g_name);
    int n = snprintf(line, sizeof line, "%lld\t%lld\t%d\t%d\t%s\t%s\n",
                     (long long)now_ms(CLOCK_REALTIME), (long long)now_ms(CLOCK_MONOTONIC),
                     (int)getpid(), (int)getppid(), event, detail);
    int fd = open(path, O_WRONLY | O_CREAT | O_APPEND, 0644);
    if (fd >= 0) {
        if (write(fd, line, (size_t)n) < 0) { /* evidence is best effort */ }
        close(fd);
    }
}

/* ------------------------------------------------------------ log client */

static int g_log_coid = -1;

static void send_log(const char *fmt, ...) {
    if (g_logfile || strcmp(g_logger, "none") == 0) {
        return;
    }
    cg_log_msg_t msg = {.hdr = {.type = CG_MSG_LOG}, .sender_pid = (int32_t)getpid()};
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(msg.text, sizeof msg.text, fmt, ap);
    va_end(ap);

    pthread_mutex_lock(&g_lock);
    if (g_log_coid == -1) {
        g_log_coid = name_open(g_logger, 0);
        if (g_log_coid != -1) {
            lifecycle("LOGGER_CONNECTED", "%s", g_logger);
        }
    }
    if (g_log_coid != -1 && MsgSend(g_log_coid, &msg, sizeof msg, NULL, 0) == -1) {
        lifecycle("LOGGER_LOST", "%s errno=%d", g_logger, errno);
        name_close(g_log_coid);
        g_log_coid = -1; /* stateless use: reconnect on next message */
    }
    pthread_mutex_unlock(&g_lock);
}

/* ------------------------------------------------------------ worker threads */

static void block_signals_in_thread(void) {
    sigset_t set;
    sigemptyset(&set);
    sigaddset(&set, SIGTERM);
    sigaddset(&set, SIGINT);
    sigaddset(&set, SIGHUP);
    pthread_sigmask(SIG_BLOCK, &set, NULL);
}

static void sleep_ms(long ms) {
    struct timespec ts = {.tv_sec = ms / 1000, .tv_nsec = (ms % 1000) * 1000000L};
    while (nanosleep(&ts, &ts) == -1 && errno == EINTR) {
    }
}

/* Source role: synthesise a waveform at g_rate_hz. */
static void *sampler(void *arg) {
    (void)arg;
    block_signals_in_thread();
    long period = 1000 / (g_rate_hz > 0 ? g_rate_hz : 1);
    for (uint32_t i = 0; !g_stop_signal; i++) {
        double t = (double)now_ms(CLOCK_MONOTONIC) / 1000.0;
        pthread_mutex_lock(&g_lock);
        g_value_milli = (int32_t)(72000.0 + 8000.0 * sin(t)); /* synthetic "heart-rate-like" value */
        g_seq++;
        pthread_mutex_unlock(&g_lock);
        if (i % (uint32_t)(g_rate_hz * 10 > 0 ? g_rate_hz * 10 : 1) == 0) {
            send_log("%s sample seq=%u", g_name, g_seq);
        }
        sleep_ms(period);
    }
    return NULL;
}

/* Client role: poll g_server, derive own value, reconnect when the server goes away. */
static void *poller(void *arg) {
    (void)arg;
    block_signals_in_thread();
    int coid = -1;
    double avg = 0.0;
    unsigned polls = 0;
    while (!g_stop_signal) {
        if (coid == -1) {
            coid = name_open(g_server, 0);
            if (coid == -1) {
                sleep_ms(200);
                continue;
            }
            lifecycle("SERVER_CONNECTED", "%s", g_server);
        }
        cg_read_msg_t req = {.hdr = {.type = CG_MSG_READ}};
        cg_read_reply_t rep;
        if (MsgSend(coid, &req, sizeof req, &rep, sizeof rep) == -1) {
            lifecycle("SERVER_LOST", "%s errno=%d", g_server, errno);
            name_close(coid);
            coid = -1;
            continue;
        }
        avg = polls == 0 ? rep.value_milli : 0.8 * avg + 0.2 * rep.value_milli;
        pthread_mutex_lock(&g_lock);
        g_value_milli = (int32_t)avg;
        g_seq++;
        pthread_mutex_unlock(&g_lock);
        if (++polls % 50 == 1) {
            send_log("%s from %s pid=%d value=%d", g_name, g_server, rep.server_pid, rep.value_milli);
        }
        sleep_ms(100);
    }
    if (coid != -1) {
        name_close(coid);
    }
    return NULL;
}

/* ------------------------------------------------------------ server loop */

static void on_signal(int signo) {
    g_stop_signal = signo;
}

static void usage(void) {
    fprintf(stderr, "usage: cg_node -n name [-s server] [-r hz] [-o logfile] [-L logger|none] [-d rundir]\n");
    exit(2);
}

int main(int argc, char **argv) {
    int opt;
    while ((opt = getopt(argc, argv, "n:s:r:o:L:d:")) != -1) {
        switch (opt) {
        case 'n': g_name = optarg; break;
        case 's': g_server = optarg; break;
        case 'r': g_rate_hz = atoi(optarg); break;
        case 'o': g_logfile = optarg; break;
        case 'L': g_logger = optarg; break;
        case 'd': g_rundir = optarg; break;
        default: usage();
        }
    }
    if (!g_name) {
        usage();
    }

    struct sigaction sa = {.sa_handler = on_signal}; /* no SA_RESTART: MsgReceive returns EINTR */
    sigemptyset(&sa.sa_mask);
    sigaction(SIGTERM, &sa, NULL);
    sigaction(SIGINT, &sa, NULL);
    sigaction(SIGHUP, &sa, NULL);

    lifecycle("START", "argv0=%s server=%s", argv[0], g_server ? g_server : "-");

    if (g_logfile) {
        g_sink = fopen(g_logfile, "a");
        if (!g_sink) {
            lifecycle("ERROR", "cannot open %s errno=%d", g_logfile, errno);
        }
    }

    name_attach_t *attach = name_attach(NULL, g_name, 0);
    if (attach == NULL) {
        lifecycle("ERROR", "name_attach(%s) errno=%d", g_name, errno);
        return EXIT_FAILURE;
    }
    lifecycle("READY", "/dev/name/local/%s chid=%d", g_name, attach->chid);

    pthread_t worker;
    int have_worker = 0;
    if (g_server) {
        have_worker = pthread_create(&worker, NULL, poller, NULL) == 0;
    } else if (!g_logfile) {
        have_worker = pthread_create(&worker, NULL, sampler, NULL) == 0;
    }

    cg_recv_t msg;
    while (!g_stop_signal) {
        rcvid_t rcvid = MsgReceive(attach->chid, &msg, sizeof msg, NULL);
        if (rcvid == -1) {
            if (errno == EINTR) {
                continue;
            }
            lifecycle("ERROR", "MsgReceive errno=%d", errno);
            break;
        }
        if (rcvid == 0) { /* pulse */
            if (msg.pulse.code == _PULSE_CODE_DISCONNECT) {
                ConnectDetach(msg.pulse.scoid);
            }
            continue;
        }
        if (msg.type == _IO_CONNECT) { /* sent by name_open() */
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }
        if (msg.type > _IO_BASE && msg.type <= _IO_MAX) {
            MsgError(rcvid, ENOSYS);
            continue;
        }
        switch (msg.type) {
        case CG_MSG_READ: {
            cg_read_reply_t rep = {.status = 0, .server_pid = (int32_t)getpid()};
            pthread_mutex_lock(&g_lock);
            rep.seq = g_seq;
            rep.value_milli = g_value_milli;
            pthread_mutex_unlock(&g_lock);
            MsgReply(rcvid, EOK, &rep, sizeof rep);
            break;
        }
        case CG_MSG_LOG:
            msg.log.text[CG_LOG_TEXT - 1] = '\0';
            if (g_sink) {
                fprintf(g_sink, "%lld pid=%d %s\n", (long long)now_ms(CLOCK_REALTIME), msg.log.sender_pid,
                        msg.log.text);
                fflush(g_sink);
            }
            MsgReply(rcvid, EOK, NULL, 0);
            break;
        default:
            MsgError(rcvid, ENOSYS);
        }
    }

    lifecycle("STOP", "signal=%d", (int)g_stop_signal);
    if (have_worker) {
        pthread_cancel(worker);
        pthread_join(worker, NULL);
    }
    name_detach(attach, 0);
    if (g_sink) {
        fclose(g_sink);
    }
    return EXIT_SUCCESS;
}
