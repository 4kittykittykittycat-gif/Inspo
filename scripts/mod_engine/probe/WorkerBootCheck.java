package net.minecraft.client.web;

/** Exercise the actual BOOT receiver with a deterministic clock. */
public final class WorkerBootCheck {
    private static final long MS = 1_000_000L;
    private static final long LIMIT = 180_000L * MS;
    private static final byte[] PARTS = {5, 1};
    private static final byte[] MODS = {5, 2};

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
        check(boot.receive(PARTS, LIMIT) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT) == 0);
        check(boot.receive(WebWorkerBoot.timeout(), LIMIT) == WebWorkerBoot.ACCEPT_FAILED);
        check(boot.receive(WebWorkerBoot.ready(), LIMIT) == WebWorkerBoot.IGNORE);
        check(!boot.waiting());

        // The worker completed its downloads at 26 s and mod installation
        // at 167 s. Neither event makes its transport safe to use yet.
        boot.begin(0L);
        check(boot.receive(PARTS, 26_000*MS) == WebWorkerBoot.IGNORE);
        check(boot.receive(MODS, 167_000*MS) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT) == 167_000 && boot.waiting());
        check(boot.receive(WebWorkerBoot.ready(), 201_000*MS) == WebWorkerBoot.ACCEPT_READY);
        check(!boot.waiting() && boot.remainingMillis(LIMIT*2) == 0);
        check(boot.receive(MODS, LIMIT*2) == WebWorkerBoot.IGNORE);

        boot.begin(0L);
        for (byte[] bad : new byte[][] {null, {}, {5}, {5, 0}, {5, 3}, {5, 1, 2}, MODS, WebWorkerBoot.clientTitle()}) {
            check(boot.receive(bad, LIMIT-MS) == WebWorkerBoot.IGNORE);
            check(boot.remainingMillis(LIMIT-MS) == 1);
        }
        check(boot.receive(PARTS, LIMIT-MS) == WebWorkerBoot.IGNORE);
        check(boot.receive(PARTS, LIMIT) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT) == 179_999);
        check(boot.receive(MODS, LIMIT*2-2*MS) == WebWorkerBoot.IGNORE);
        check(boot.receive(MODS, LIMIT*2) == WebWorkerBoot.IGNORE);
        check(boot.receive(new byte[] {5, 3}, LIMIT*2) == WebWorkerBoot.IGNORE);
        check(boot.remainingMillis(LIMIT*3) == 0);
        check(boot.receive(WebWorkerBoot.timeout(), LIMIT*3) == WebWorkerBoot.ACCEPT_FAILED);

        boot.begin(40*MS);
        check(boot.receive(PARTS, 45*MS) == WebWorkerBoot.IGNORE);
        byte[] failure = WebWorkerBoot.failed("explicit worker error");
        check(boot.receive(failure, 50*MS) == WebWorkerBoot.ACCEPT_FAILED);
        check(WebWorkerBoot.failureDetail(failure).equals("explicit worker error"));
        check(!boot.waiting());
        boot.reset();
        check(boot.receive(WebWorkerBoot.ready(), 51*MS) == WebWorkerBoot.IGNORE);
        System.out.println("Worker boot progress, deadline and failure checks passed");
    }
}
