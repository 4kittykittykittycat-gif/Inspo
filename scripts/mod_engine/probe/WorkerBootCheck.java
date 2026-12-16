package net.minecraft.client.web;

/** Exercise the actual BOOT receiver with a deterministic clock. */
public final class WorkerBootCheck {
    private static final long MS = 1_000_000L;
    private static final long LIMIT = 180_000L * MS;
    private static final long EPOCH = 0x017698badcfeL;

    private static byte[] progress(int phase, long sentNanos) {
        long timestamp = EPOCH + sentNanos / MS;
        byte[] message = {5, (byte)phase, 0, 0, 0, 0, 0, 0};
        for (int i = 2; i < 8; ++i, timestamp >>>= 8) message[i] = (byte)timestamp;
        return message;
    }

    private static int deliver(WebWorkerBoot boot, byte[] message, long now) {
        return boot.receive(message, now, EPOCH + now / MS);
    }

    private static void check(boolean value) {
        if (!value) throw new AssertionError();
    }

    public static void main(String[] args) {
        var boot = new WebWorkerBoot();
        check(!boot.waiting());
        boot.begin(0L);
        check(boot.remainingMillis(0L) == 180_000);
        check(boot.remainingMillis(LIMIT-1L) == 1);
        check(boot.remainingMillis(LIMIT) == 0);
        check(deliver(boot, progress(1, LIMIT), LIMIT) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT) == 0);
        check(deliver(boot, WebWorkerBoot.timeout(), LIMIT) == WebWorkerBoot.ACCEPT_FAILED);
        check(deliver(boot, WebWorkerBoot.ready(), LIMIT) == WebWorkerBoot.IGNORE);
        check(!boot.waiting());

        // The worker completed its downloads at 26 s and mod installation
        // at 167 s. Neither event makes its transport safe to use yet.
        boot.begin(0L);
        check(deliver(boot, progress(1, 26_000*MS), 26_000*MS) == WebWorkerBoot.IGNORE);
        check(deliver(boot, progress(2, 167_000*MS), 167_000*MS) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT) == 167_000 && boot.waiting());
        check(deliver(boot, WebWorkerBoot.ready(), 201_000*MS) == WebWorkerBoot.ACCEPT_READY);
        check(!boot.waiting() && boot.remainingMillis(LIMIT*2) == 0);
        check(deliver(boot, progress(2, LIMIT*2), LIMIT*2) == WebWorkerBoot.IGNORE);

        boot.begin(0L);
        for (byte[] bad : new byte[][] {null, {}, {5}, {5, 0}, {5, 3}, {5, 1}, {5, 1, 2}, {5, 1, 0, 0, 0, 0, 0, 0}, progress(2, 1), WebWorkerBoot.clientTitle()}) {
            check(deliver(boot, bad, LIMIT-MS) == WebWorkerBoot.IGNORE);
            check(boot.remainingMillis(LIMIT-MS) == 1);
        }
        check(deliver(boot, progress(1, LIMIT-MS), LIMIT-MS) == WebWorkerBoot.IGNORE);
        check(deliver(boot, progress(1, LIMIT), LIMIT) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT) == 179_999);
        check(deliver(boot, progress(2, LIMIT*2-2*MS), LIMIT*2-2*MS) == WebWorkerBoot.IGNORE);
        check(deliver(boot, progress(2, LIMIT*2), LIMIT*2) == WebWorkerBoot.IGNORE);
        check(deliver(boot, new byte[] {5, 3}, LIMIT*2) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT*3) == 0);
        check(deliver(boot, WebWorkerBoot.timeout(), LIMIT*3) == WebWorkerBoot.ACCEPT_FAILED);

        // The page was blocked for 193 seconds. Both phases completed
        // in time. Use 123 + 180 seconds for expiry, never 193 + 180.
        boot.begin(0L);
        check(deliver(boot, progress(1, 31_000*MS), 193_000*MS) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(193_000*MS) == 18_000);
        check(deliver(boot, progress(2, 123_000*MS), 193_000*MS) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(193_000*MS) == 110_000 && boot.waiting());
        check(boot.remainingMillis(303_000*MS) == 0);
        check(deliver(boot, WebWorkerBoot.timeout(), 303_000*MS) == WebWorkerBoot.ACCEPT_FAILED);

        // A phase that expired in transit can still establish the time
        // window for the second queued milestone.
        boot.begin(0L);
        deliver(boot, progress(1, 30_000*MS), 300_000*MS);
        check(boot.remainingMillis(300_000*MS) == 0);
        deliver(boot, progress(2, 200_000*MS), 300_000*MS);
        check(boot.remainingMillis(300_000*MS) == 80_000);
        check(deliver(boot, WebWorkerBoot.ready(), 301_000*MS) == WebWorkerBoot.ACCEPT_READY);

        boot.begin(50*MS);
        deliver(boot, progress(1, 49*MS), 60*MS);       // stale
        deliver(boot, progress(1, 61*MS), 60*MS);       // future
        check(boot.remainingMillis(60*MS) == 179_990);
        deliver(boot, progress(1, 60*MS), 70*MS);
        deliver(boot, progress(2, 55*MS), 80*MS);       // time reversed
        deliver(boot, progress(2, LIMIT+60*MS), LIMIT+70*MS);
        check(boot.remainingMillis(LIMIT+70*MS) == 0);

        boot.begin(40*MS);
        check(deliver(boot, progress(1, 45*MS), 45*MS) == WebWorkerBoot.IGNORE);
        byte[] failure = WebWorkerBoot.failed("explicit worker error");
        check(deliver(boot, failure, 50*MS) == WebWorkerBoot.ACCEPT_FAILED);
        check(WebWorkerBoot.failureDetail(failure).equals("explicit worker error"));
        check(!boot.waiting());
        boot.reset();
        check(deliver(boot, WebWorkerBoot.ready(), 51*MS) == WebWorkerBoot.IGNORE);
        System.out.println("Worker boot progress, deadline and failure checks passed");
    }
}
