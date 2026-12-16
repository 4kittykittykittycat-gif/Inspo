import java.util.ArrayDeque;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletionException;
import org.teavm.classlib.impl.Trampoline;
import org.teavm.classlib.java.util.concurrent.TCompletableFuture;

/** Compile alongside the port's actual single-threaded class library. */
public final class FutureChainCheck {
    private static final int DEPTH = 50_000;

    public static void main(String[] args) {
        var start = new TCompletableFuture<Integer>();
        var one = TCompletableFuture.completedFuture(1);
        var chain = start;
        for (int i=0; i<DEPTH; i++) chain = chain.thenCombine(one, Integer::sum);
        var events = new StringBuilder();
        chain.thenRun(() -> events.append('a')).thenRun(() -> events.append('b'));
        chain.thenRun(() -> events.append('c'));
        if (!start.complete(0) || start.complete(1) || !chain.isDone() || chain.join()!=DEPTH ||
                !events.toString().equals("abc")) throw new AssertionError("Lost completion at "+events);

        var relay = new TCompletableFuture<Integer>();
        var end = relay;
        for (int i=0; i<DEPTH; i++) {
            var next = new TCompletableFuture<Integer>();
            end.whenComplete((v,t) -> next.complete(v+1));
            end = next;
        }
        // At the deepest callback a join must still make progress on a
        // dependency completed inside it, without touching unrelated work.
        Trampoline.defer(() -> events.append('z'));
        var joined = end.thenApply(v -> {
            var sub = new TCompletableFuture<Integer>();
            var after = sub.thenApply(x -> x+1);
            sub.complete(v);
            return after.join();
        });
        relay.complete(0);
        if (joined.join()!=DEPTH+1 || events.length()!=3) throw new AssertionError("Nested completion");
        Trampoline.drainPending();
        if (!events.toString().equals("abcz")) throw new AssertionError("Unexpected deferred ordering");

        var failure = new TCompletableFuture<Integer>();
        var rejected = failure;
        for (int i=0; i<DEPTH; i++) rejected = rejected.thenApply(x -> x+1);
        var cause = new IllegalArgumentException("failed source");
        failure.completeExceptionally(cause);
        try {
            rejected.join();
            throw new AssertionError("Lost failure");
        } catch (CompletionException expected) {
            if (expected.getCause()!=cause) throw expected;
        }
        var cancelled = new TCompletableFuture<Integer>();
        var combined = TCompletableFuture.allOf(cancelled,chain);
        cancelled.cancel(false);
        try {
            combined.join();
            throw new AssertionError("Lost cancellation");
        } catch (CompletionException expected) {
            if (!(expected.getCause() instanceof CancellationException)) throw expected;
        }
        var tasks = new ArrayDeque<Runnable>();
        var pending = new TCompletableFuture<Integer>();
        var later = pending.thenApplyAsync(x -> x+1,tasks::add);
        pending.complete(4);
        if (later.isDone() || tasks.size()!=1) throw new AssertionError("Bypassed executor");
        tasks.remove().run();
        if (later.join()!=5 || Trampoline.hasWork()) throw new AssertionError("Unfinished work");
        var doomed = new TCompletableFuture<Integer>();
        var first = doomed.thenRun(() -> events.append('x'));
        var second = doomed.thenRunAsync(() -> events.append('y'), tasks::add);
        first.cancel(false);
        doomed.complete(17);
        second.cancel(false);
        tasks.remove().run();
        var third = TCompletableFuture.supplyAsync(() -> events.append('w'), tasks::add);
        third.cancel(false);
        tasks.remove().run();
        if (!events.toString().equals("abcz")) throw new AssertionError("Cancelled callback ran");

        var observer = new IllegalStateException("observer failed");
        var observed = failure.whenComplete((v,t) -> { throw observer; });
        try {
            observed.join();
            throw new AssertionError("Lost observed failure");
        } catch (CompletionException expected) {
            if (expected.getCause()!=cause || cause.getSuppressed().length!=1 ||
                    cause.getSuppressed()[0]!=observer) throw expected;
        }
        System.out.println("Passed success, mixed callbacks, rejection and scheduling at depth "+DEPTH);
    }
}
