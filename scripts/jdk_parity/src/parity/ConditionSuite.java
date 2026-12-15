package parity;

import java.util.Date;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Consumer;

/** A worker must park, release all holds and reacquire them before returning. */
public final class ConditionSuite {
    @FunctionalInterface
    interface Trial { Object call() throws Exception; }

    private static void check(Consumer<String> out, String name, Trial trial) {
        String value;
        try {
            value = String.valueOf(trial.call());
        } catch (Throwable t) {
            value = t.getClass().getName();
        }
        out.accept("condition." + name + "=" + value);
    }

    private static final class Exchange implements Runnable {
        final ReentrantLock lock = new ReentrantLock();
        final Condition gate = lock.newCondition();
        final int variant;
        volatile boolean started, done;
        String result;

        Exchange(int variant) { this.variant = variant; }

        @Override public void run() {
            lock.lock();
            lock.lock();
            try {
                started = true;
                String status = "returned";
                try {
                    if (variant == 1) gate.awaitUninterruptibly();
                    else if (variant == 2) status = "timed:" + gate.await(10, TimeUnit.SECONDS);
                    else if (variant == 3) status = "nanos:" + (gate.awaitNanos(10_000_000_000L) > 0);
                    else gate.await();
                } catch (InterruptedException ex) {
                    status = "interrupted";
                }
                result = status + "/" + lock.getHoldCount() + "/" + Thread.currentThread().isInterrupted();
                done = true;
            } finally {
                lock.unlock();
                lock.unlock();
            }
        }

        String exercise() throws InterruptedException {
            Thread worker = new Thread(this, "condition-waiter");
            worker.setDaemon(true);
            worker.start();
            for (int i = 0; !started && i < 200000; i++) Thread.yield();
            if (!started) throw new AssertionError("worker did not start");
            lock.lock();
            boolean early;
            int holds;
            try {
                holds = lock.getHoldCount();
                if (variant == 1 || variant == 4) {
                    worker.interrupt();
                    Thread.yield();
                }
                if (variant != 4) gate.signal();
                Thread.yield();
                early = done;
            } finally {
                lock.unlock();
            }
            worker.join(5000);
            return holds + "/" + early + "/" + result + "/" + worker.isAlive() + "/" + lock.isLocked();
        }
    }

    private static String timeout(int which) throws InterruptedException {
        ReentrantLock lock = new ReentrantLock();
        Condition condition = lock.newCondition();
        lock.lock();
        try {
            boolean expired = switch (which) {
                case 0 -> !condition.await(2, TimeUnit.MILLISECONDS);
                case 1 -> condition.awaitNanos(2_000_000L) <= 0;
                case 2 -> !condition.awaitUntil(new Date(0));
                case 3 -> !condition.await(0, TimeUnit.SECONDS);
                default -> condition.awaitNanos(-1) <= 0;
            };
            return expired + "/" + lock.getHoldCount();
        } finally {
            lock.unlock();
        }
    }

    private static final class Queue implements Runnable {
        final ReentrantLock lock = new ReentrantLock();
        final Condition changed = lock.newCondition();
        volatile int started, released;

        @Override public void run() {
            lock.lock();
            try {
                started++;
                changed.awaitUninterruptibly();
                released++;
            } finally {
                lock.unlock();
            }
        }

        String exercise() throws InterruptedException {
            Thread[] all = {new Thread(this), new Thread(this), new Thread(this)};
            for (int i = 0; i < all.length; i++) {
                all[i].setDaemon(true);
                all[i].start();
                for (int n = 0; started <= i && n < 200000; n++) Thread.yield();
                if (started <= i) throw new AssertionError("missing waiter");
            }
            lock.lock();
            int before = released;
            try {
                changed.signal();
            } finally {
                lock.unlock();
            }
            all[0].join(5000);
            int one = released;
            lock.lock();
            try {
                changed.signalAll();
            } finally {
                lock.unlock();
            }
            for (Thread t : all) t.join(5000);
            return before + "/" + one + "/" + released + "/" + lock.isLocked();
        }
    }

    private static String contender() throws InterruptedException {
        ReentrantLock lock = new ReentrantLock();
        String[] result = {"pending"};
        lock.lock();
        try {
            Thread t = new Thread(() -> {
                boolean got = lock.tryLock();
                result[0] = got + "/" + lock.isHeldByCurrentThread() + "/" + lock.getHoldCount();
                if (got) lock.unlock();
            });
            t.start();
            t.join(5000);
            return result[0] + "/" + lock.getHoldCount();
        } finally {
            lock.unlock();
        }
    }

    private static String writeWait() throws InterruptedException {
        ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
        var lock = rw.writeLock();
        lock.lock();
        try {
            return lock.newCondition().await(1, TimeUnit.MILLISECONDS) + "/" + rw.getWriteHoldCount();
        } finally {
            lock.unlock();
        }
    }

    public static void run(Consumer<String> out) {
        check(out, "signals", () -> new Queue().exercise());
        check(out, "contender", ConditionSuite::contender);
        check(out, "writeTimeout", ConditionSuite::writeWait);
        check(out, "readCondition", () -> new ReentrantReadWriteLock().readLock().newCondition().getClass().getName());
        check(out, "unlockedSignal", () -> { new ReentrantLock().newCondition().signal(); return "no error"; });
        check(out, "unlockedSignalAll", () -> { new ReentrantLock().newCondition().signalAll(); return "no error"; });
        check(out, "unlockedAwait", () -> new ReentrantLock().newCondition().await(0, TimeUnit.SECONDS));
        check(out, "preInterrupted", () -> {
            ReentrantLock lock = new ReentrantLock();
            Condition c = lock.newCondition();
            lock.lock();
            Thread.currentThread().interrupt();
            try {
                return c.await(2, TimeUnit.MILLISECONDS);
            } finally {
                Thread.interrupted();
                lock.unlock();
            }
        });
        for (int i = 0; i < 5; i++) {
            int which = i;
            check(out, "timeout" + i, () -> timeout(which));
            check(out, "exchange" + i, () -> new Exchange(which).exercise());
        }
    }

    public static void main(String[] args) {
        run(System.out::println);
    }
}
