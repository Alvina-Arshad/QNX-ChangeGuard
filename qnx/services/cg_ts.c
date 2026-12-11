/*
 * cg_ts: millisecond clock and sleep helper for the ChangeGuard experiment script.
 *   cg_ts            print "<CLOCK_REALTIME ms> <CLOCK_MONOTONIC ms>"
 *   cg_ts -s <ms>    sleep for <ms> milliseconds (nanosleep)
 * POSIX only. Exists because the target shell's date/sleep may have one-second resolution.
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static long long ms(clockid_t c) {
    struct timespec ts;
    clock_gettime(c, &ts);
    return (long long)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

int main(int argc, char **argv) {
    if (argc == 3 && strcmp(argv[1], "-s") == 0) {
        long v = strtol(argv[2], NULL, 10);
        struct timespec ts = {.tv_sec = v / 1000, .tv_nsec = (v % 1000) * 1000000L};
        while (nanosleep(&ts, &ts) == -1 && errno == EINTR) {
        }
        return 0;
    }
    if (argc != 1) {
        fprintf(stderr, "usage: cg_ts [-s ms]\n");
        return 2;
    }
    printf("%lld %lld\n", ms(CLOCK_REALTIME), ms(CLOCK_MONOTONIC));
    return 0;
}
