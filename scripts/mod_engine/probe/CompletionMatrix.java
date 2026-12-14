import java.util.ArrayDeque;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

/** Run this same source against JDK 25 and the port in check_futures.mjs. */
public final class CompletionMatrix {
    private static final RuntimeException FAILURE = new IllegalStateException("original");
    private static final RuntimeException SECOND = new IllegalStateException("second");
    private static final RejectedExecutionException REJECTED = new RejectedExecutionException("rejected");
    private static final Executor NEVER = task -> { throw REJECTED; };

    private static CompletableFuture<?> stage(String op, CompletableFuture<Integer> f,
            CompletableFuture<Integer> g, Executor e) {
        return switch (op) {
            case "apply" -> f.thenApplyAsync(v -> v+1, e);
            case "compose" -> f.thenComposeAsync(v -> g, e);
            case "run" -> f.thenRunAsync(() -> {}, e);
            case "accept" -> f.thenAcceptAsync(v -> {}, e);
            case "handle" -> f.handleAsync((v,t) -> t == null ? v : -2, e);
            case "recover" -> f.exceptionallyAsync(t -> -1, e);
            case "recoverCompose" -> f.exceptionallyComposeAsync(t -> g, e);
            case "whenComplete" -> f.whenCompleteAsync((v,t) -> {}, e);
            case "combine" -> f.thenCombineAsync(g, Integer::sum, e);
            case "both" -> f.thenAcceptBothAsync(g, (v,w) -> {}, e);
            case "runBoth" -> f.runAfterBothAsync(g, () -> {}, e);
            case "either" -> f.applyToEitherAsync(g, v -> v+1, e);
            case "acceptEither" -> f.acceptEitherAsync(g, v -> {}, e);
            case "runEither" -> f.runAfterEitherAsync(g, () -> {}, e);
            default -> throw new AssertionError(op);
        };
    }

    private static void finish(CompletableFuture<Integer> f, boolean fail, int value) {
        if (fail) f.completeExceptionally(value==1 ? FAILURE : SECOND);
        else f.complete(value);
    }

    private static Object result(CompletableFuture<?> f) {
        if (!f.isDone()) return "unfinished";
        try {
            return f.join();
        } catch (CompletionException e) {
            return e.getCause().getMessage();
        }
    }

    public static void main(String[] args) {
        // The six bits select ready inputs, source failures, executor rejection
        // and completion order. Keep all combinations, including both failures.
        var operations = "apply compose run accept handle recover recoverCompose whenComplete " +
                "combine both runBoth either acceptEither runEither";
        for (String op : operations.split(" ")) {
            for (int key=0; key<64; key++) {
                var f = new CompletableFuture<Integer>();
                var g = new CompletableFuture<Integer>();
                var queue = new ArrayDeque<Runnable>();
                boolean fail = (key&4)!=0;
                if ((key&1)!=0) finish(f, fail, 1);
                if ((key&2)!=0) finish(g, (key & 32) != 0, 5);
                StringBuilder line = new StringBuilder(op).append(' ').append(key);
                try {
                    var child = stage(op, f, g, (key & 8) != 0 ? NEVER : queue::add);
                    var sibling = f.handle((v,t) -> t == null ? v : -2);
                    if ((key&16)!=0) finish(g, (key & 32) != 0, 5);
                    finish(f, fail, 1);
                    finish(g, (key & 32) != 0, 5);
                    line.append(' ').append(queue.size());
                    while (!queue.isEmpty()) queue.remove().run();
                    line.append(' ').append(result(child)).append(' ').append(result(sibling));
                } catch (RejectedExecutionException rejected) {
                    line.append(" threw ").append(rejected.getMessage());
                }
                System.out.println(line);
            }
        }
    }
}
