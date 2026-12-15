package parity;

import java.util.concurrent.atomic.AtomicIntegerFieldUpdater;
import java.util.concurrent.atomic.AtomicLongFieldUpdater;
import java.util.concurrent.atomic.AtomicReferenceFieldUpdater;
import java.util.function.Consumer;

/** Check the return value, direct field and updater view after each operation. */
public final class UpdaterSuite {
    enum State { IDLE, QUEUED, BUSY }
    private volatile State state = State.IDLE;
    private volatile int i = 12;
    private volatile long l = 9_007_199_254_740_993L;

    private static final AtomicReferenceFieldUpdater<UpdaterSuite, State> R =
        AtomicReferenceFieldUpdater.newUpdater(UpdaterSuite.class, State.class, "state");
    private static final AtomicIntegerFieldUpdater<UpdaterSuite> I =
        AtomicIntegerFieldUpdater.newUpdater(UpdaterSuite.class, "i");
    private static final AtomicLongFieldUpdater<UpdaterSuite> L =
        AtomicLongFieldUpdater.newUpdater(UpdaterSuite.class, "l");

    public static void run(Consumer<String> out) {
        new UpdaterSuite().exercise(out);
    }

    private void exercise(Consumer<String> out) {
        ref(out, "getAndUpdate", R.getAndUpdate(this, s -> s == State.IDLE ? State.QUEUED : s));
        ref(out, "updateAndGet", R.updateAndGet(this, s -> s == State.QUEUED ? State.BUSY : null));
        ref(out, "getAndAccumulate", R.getAndAccumulate(this, State.IDLE, (a,b) -> a == State.BUSY ? b : a));
        ref(out, "accumulateAndGet", R.accumulateAndGet(this, State.QUEUED, (a,b) -> a == State.IDLE ? b : a));
        ref(out, "setNull", R.getAndSet(this, null));
        ref(out, "fromNull", R.getAndUpdate(this, s -> s == null ? State.IDLE : State.BUSY));
        ref(out, "casMiss", R.compareAndSet(this, State.BUSY, null));
        ref(out, "cas", R.compareAndSet(this, State.IDLE, State.BUSY));
        R.lazySet(this, State.IDLE);
        ref(out, "lazy", R.get(this));
        try {
            R.getAndUpdate(this, s -> { throw new IllegalStateException(); });
            ref(out, "throw", false);
        } catch (IllegalStateException ok) {
            ref(out, "throw", true);
        }
        try {
            R.updateAndGet(this, null);
            ref(out, "nullOp", false);
        } catch (NullPointerException ok) {
            ref(out, "nullOp", true);
        }
        integer(out, "getAndUpdate", I.getAndUpdate(this, x -> x * 5));
        integer(out, "updateAndGet", I.updateAndGet(this, x -> x - 7));
        integer(out, "getAndAccumulate", I.getAndAccumulate(this, 3, (a,b) -> a - b));
        integer(out, "accumulateAndGet", I.accumulateAndGet(this, 4, (a,b) -> a * b));
        // An intervening write invalidates the previous read, even on one thread.
        integer(out, "retry", I.getAndUpdate(this, v -> {
            if (v == 200) I.set(this, 50);
            return v + 13;
        }));
        integer(out, "cas", I.compareAndSet(this, 63, 4));
        integer(out, "getAndIncrement", I.getAndIncrement(this));
        integer(out, "decrementAndGet", I.decrementAndGet(this));
        integer(out, "addAndGet", I.addAndGet(this, Integer.MAX_VALUE));
        integer(out, "set", I.getAndSet(this, 15));
        wide(out, "getAndUpdate", L.getAndUpdate(this, x -> x + 2L));
        wide(out, "updateAndGet", L.updateAndGet(this, x -> x * 5L));
        wide(out, "getAndAccumulate", L.getAndAccumulate(this, 7L, (a,b) -> a - b));
        wide(out, "accumulateAndGet", L.accumulateAndGet(this, 8L, (a,b) -> a / b));
        wide(out, "getAndDecrement", L.getAndDecrement(this));
        wide(out, "decrementAndGet", L.decrementAndGet(this));
        wide(out, "getAndAdd", L.getAndAdd(this, Long.MIN_VALUE));
        wide(out, "incrementAndGet", L.incrementAndGet(this));
        wide(out, "getAndSet", L.getAndSet(this, Long.MAX_VALUE));
        wide(out, "overflow", L.incrementAndGet(this));
        wide(out, "cas", L.compareAndSet(this, Long.MIN_VALUE, 50L));
        UpdaterSuite other = new UpdaterSuite();
        out.accept("updater.isolated=" + other.state + "/" + other.i + "/" + other.l);
    }

    private void ref(Consumer<String> out, String key, Object value) {
        out.accept("updater.ref." + key + "=" + value + "/" + state + "/" + R.get(this));
    }

    private void integer(Consumer<String> out, String key, Object value) {
        out.accept("updater.int." + key + "=" + value + "/" + i + "/" + I.get(this));
    }

    private void wide(Consumer<String> out, String key, Object value) {
        out.accept("updater.long." + key + "=" + value + "/" + l + "/" + L.get(this));
    }

    public static void main(String[] args) {
        run(System.out::println);
    }
}
