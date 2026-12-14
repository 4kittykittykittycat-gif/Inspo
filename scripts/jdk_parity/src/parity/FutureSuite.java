package parity;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Consumer;

/**
 * CompletableFuture and CompletionStage: results that come later, the order stages run in, and how
 * exceptions are wrapped on the way. Everything runs on one thread, so the output is the same each time.
 */
public final class FutureSuite {
	private static Consumer<String> live;

	private static void emit(final String line) {
		live.accept(line);
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + String.valueOf(v));
	}

	private interface Check {
		void run() throws Throwable;
	}

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName() + ": " + t.getMessage());
		}
	}

	private static String chain(Throwable t) {
		StringBuilder b = new StringBuilder();
		for (; t != null; t = t.getCause()) {
			if (b.length() > 0) b.append(" <- ");
			b.append(t.getClass().getSimpleName()).append(':').append(t.getMessage());
		}
		return b.toString();
	}

	private static String state(final CompletableFuture<?> f) {
		String value = "";
		if (f.isDone() && !f.isCompletedExceptionally()) value = String.valueOf(f.join());
		return f.isDone() + "/" + f.isCompletedExceptionally() + "/" + f.isCancelled() + "/" + value;
	}

	private static String thrown(final Check body) {
		try {
			body.run();
			return "none";
		} catch (Throwable t) {
			return chain(t);
		}
	}

	/** Runs tasks only when told to. */
	private static final class Later implements Executor {
		final ArrayDeque<Runnable> tasks = new ArrayDeque<>();

		@Override
		public void execute(final Runnable command) {
			tasks.add(command);
		}

		int drain() {
			int n = 0;
			for (Runnable r; (r = tasks.poll()) != null; n++) r.run();
			return n;
		}
	}

	/** A mod's own future. */
	private static final class Named<T> extends CompletableFuture<T> {
		final String name;

		Named(final String name) {
			this.name = name;
		}

		@Override
		public <U> CompletableFuture<U> newIncompleteFuture() {
			return new Named<>(name + "'");
		}
	}

	public static void run(final Consumer<String> out) {
		live = out;
		c("new", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			p("new.state", state(f));
			p("new.now", f.getNow("absent"));
			p("new.complete", f.complete("x"));
			p("new.again", f.complete("y"));
			p("new.fail", f.completeExceptionally(new IllegalStateException("late")));
			p("new.after", state(f) + " " + f.get() + " " + f.getNow("absent"));
		});
		c("wait", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			List<String> log = new ArrayList<>();
			CompletableFuture<Integer> len = f.thenApply(v -> { log.add("apply " + v); return v.length(); });
			CompletableFuture<Void> acc = len.thenAccept(v -> log.add("accept " + v));
			CompletableFuture<Void> run = acc.thenRun(() -> log.add("run"));
			p("wait.before", log + " " + state(len) + " " + state(run) + " " + f.getNumberOfDependents());
			f.complete("four");
			p("wait.after", log + " " + state(len) + " " + state(run) + " " + f.getNumberOfDependents());
		});
		c("order", () -> {
			CompletableFuture<Integer> f = new CompletableFuture<>();
			List<String> log = new ArrayList<>();
			for (int i = 0; i < 5; i++) {
				int n = i;
				f.thenAccept(v -> log.add("a" + n)).thenRun(() -> log.add("b" + n)).thenRun(() -> log.add("c" + n));
			}
			p("order.deps", f.getNumberOfDependents());
			f.complete(1);
			p("order", log);
		});
		c("orderTree", () -> {
			CompletableFuture<Integer> f = new CompletableFuture<>();
			List<String> log = new ArrayList<>();
			CompletableFuture<Integer> a = f.thenApply(v -> { log.add("a"); return v + 1; });
			CompletableFuture<Integer> b = f.thenApply(v -> { log.add("b"); return v + 2; });
			a.thenAccept(v -> log.add("a1:" + v));
			a.thenAccept(v -> log.add("a2:" + v));
			b.thenAccept(v -> log.add("b1:" + v));
			b.thenAccept(v -> log.add("b2:" + v)).thenRun(() -> log.add("b3"));
			a.thenCombine(b, (x, y) -> { log.add("both " + x + "," + y); return x * y; }).thenAccept(v -> log.add("product " + v));
			f.complete(10);
			p("orderTree", log);
		});
		c("inside", () -> {
			CompletableFuture<Integer> f = new CompletableFuture<>();
			List<String> log = new ArrayList<>();
			f.thenAccept(v -> {
				log.add("outer");
				f.thenAccept(w -> log.add("late"));
				log.add("outer end");
			});
			f.thenAccept(v -> log.add("second"));
			f.complete(3);
			p("inside", log);
		});
		c("compose", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			CompletableFuture<String> inner = new CompletableFuture<>();
			CompletableFuture<String> g = f.thenCompose(v -> inner.thenApply(w -> v + w));
			p("compose.0", state(g));
			f.complete("a");
			p("compose.1", state(g));
			inner.complete("b");
			p("compose.2", state(g));
			CompletableFuture<String> bad = CompletableFuture.completedFuture("q").thenCompose(v -> null);
			p("compose.null", thrown(bad::join));
			CompletableFuture<String> fails = CompletableFuture.completedFuture("q").thenCompose(v -> CompletableFuture.failedFuture(new IllegalArgumentException("no")));
			p("compose.fails", thrown(fails::join) + " | " + thrown(fails::get));
			p("compose.throws", thrown(() -> CompletableFuture.completedFuture("q").thenCompose(v -> { throw new IllegalStateException("t"); }).join()));
		});
		c("combine", () -> {
			CompletableFuture<String> a = new CompletableFuture<>();
			CompletableFuture<String> b = new CompletableFuture<>();
			List<String> log = new ArrayList<>();
			CompletableFuture<String> both = a.thenCombine(b, (x, y) -> x + y);
			CompletableFuture<Void> acc = a.thenAcceptBoth(b, (x, y) -> log.add(x + "&" + y));
			CompletableFuture<Void> run = a.runAfterBoth(b, () -> log.add("ran"));
			b.complete("2");
			p("combine.1", state(both) + " " + state(acc) + " " + state(run) + " " + log);
			a.complete("1");
			p("combine.2", state(both) + " " + state(acc) + " " + state(run) + " " + log);
			p("combine.self", a.thenCombine(a, (x, y) -> x + y).join());
			CompletableFuture<String> bad = new CompletableFuture<>();
			CompletableFuture<String> waits = new CompletableFuture<>();
			CompletableFuture<String> d = bad.thenCombine(waits, (x, y) -> x + y);
			bad.completeExceptionally(new IllegalStateException("first"));
			p("combine.oneFailed", state(d));
			waits.complete("w");
			p("combine.bothDone", state(d) + " " + thrown(d::join));
		});
		c("either", () -> {
			CompletableFuture<String> a = new CompletableFuture<>();
			CompletableFuture<String> b = new CompletableFuture<>();
			List<String> log = new ArrayList<>();
			CompletableFuture<String> one = a.applyToEither(b, v -> "got " + v);
			a.acceptEither(b, v -> log.add("accept " + v));
			a.runAfterEither(b, () -> log.add("run"));
			p("either.0", state(one));
			b.complete("b");
			p("either.1", state(one) + " " + log);
			a.complete("a");
			p("either.2", state(one) + " " + log);
			p("either.both", a.applyToEither(b, v -> v).join());
		});
		c("errors", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			CompletableFuture<Integer> g = f.thenApply(String::length);
			CompletableFuture<Integer> h = g.thenApply(v -> v + 1);
			CompletableFuture<Integer> saved = h.exceptionally(t -> { emit("errors.seen=" + chain(t)); return -1; });
			CompletableFuture<String> handled = h.handle((v, t) -> v + "/" + chain(t));
			CompletableFuture<String> direct = f.handle((v, t) -> v + "/" + chain(t));
			f.completeExceptionally(new IllegalStateException("broken"));
			p("errors.f", thrown(f::join) + " | " + thrown(f::get));
			p("errors.g", thrown(g::join) + " | " + thrown(g::get));
			p("errors.h", thrown(h::join) + " | " + thrown(h::get));
			p("errors.saved", saved.join());
			p("errors.handled", handled.join());
			p("errors.direct", direct.join());
			p("errors.now", thrown(() -> h.getNow(5)));
			p("errors.untouched", CompletableFuture.completedFuture("ok").exceptionally(t -> "no").join());
		});
		c("whenComplete", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			List<String> log = new ArrayList<>();
			CompletableFuture<String> w = f.whenComplete((v, t) -> log.add(v + "/" + chain(t)));
			CompletableFuture<String> bad = f.whenComplete((v, t) -> { throw new IllegalArgumentException("in callback"); });
			p("when.0", log + " " + state(w));
			f.complete("v");
			p("when.1", log + " " + state(w) + " " + thrown(bad::join));
			CompletableFuture<String> e = CompletableFuture.failedFuture(new IllegalStateException("orig"));
			CompletableFuture<String> both = e.whenComplete((v, t) -> { throw new IllegalArgumentException("second"); });
			p("when.keeps", thrown(both::join));
			try {
				both.join();
			} catch (CompletionException x) {
				p("when.suppressed", x.getCause().getSuppressed().length + " " + chain(x.getCause().getSuppressed()[0]));
			}
		});
		c("cancel", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			CompletableFuture<String> g = f.thenApply(v -> v + "!");
			p("cancel.0", f.cancel(true) + " " + state(f) + " " + state(g));
			p("cancel.again", f.cancel(false) + " " + f.complete("x"));
			p("cancel.get", thrown(f::get) + " | " + thrown(f::join));
			p("cancel.dep", thrown(g::get) + " | " + thrown(g::join));
			p("cancel.done", CompletableFuture.completedFuture("d").cancel(true));
			CompletableFuture<String> h = new CompletableFuture<>();
			h.completeExceptionally(new CancellationException("own"));
			p("cancel.own", state(h) + " " + thrown(h::join));
		});
		c("all", () -> {
			CompletableFuture<String> a = new CompletableFuture<>();
			CompletableFuture<String> b = new CompletableFuture<>();
			CompletableFuture<String> d = CompletableFuture.completedFuture("d");
			CompletableFuture<Void> all = CompletableFuture.allOf(a, b, d);
			CompletableFuture<Object> any = CompletableFuture.anyOf(a, b);
			p("all.0", state(all) + " " + state(any));
			b.complete("b");
			p("all.1", state(all) + " " + state(any));
			a.complete("a");
			p("all.2", state(all) + " " + state(any));
			p("all.none", state(CompletableFuture.allOf()) + " " + state(CompletableFuture.anyOf()));
			p("all.anyDone", state(CompletableFuture.anyOf(new CompletableFuture<>(), d)));
			CompletableFuture<String> x = new CompletableFuture<>();
			CompletableFuture<String> y = new CompletableFuture<>();
			CompletableFuture<Void> fails = CompletableFuture.allOf(x, y);
			x.completeExceptionally(new IllegalStateException("x"));
			p("all.waits", state(fails));
			y.completeExceptionally(new IllegalStateException("y"));
			p("all.fails", thrown(fails::join));
		});
		c("executor", () -> {
			Later later = new Later();
			List<String> log = new ArrayList<>();
			CompletableFuture<String> f = CompletableFuture.supplyAsync(() -> { log.add("supply"); return "s"; }, later);
			CompletableFuture<String> g = f.thenApplyAsync(v -> { log.add("apply"); return v + "1"; }, later);
			CompletableFuture<Void> r = g.thenAcceptAsync(v -> log.add("accept " + v), later);
			p("executor.0", log + " " + later.tasks.size() + " " + state(f));
			later.tasks.poll().run();
			p("executor.1", log + " " + later.tasks.size() + " " + state(f) + " " + state(g));
			p("executor.2", later.drain() + " " + log + " " + state(r));
			CompletableFuture<Void> run = CompletableFuture.runAsync(() -> { throw new IllegalStateException("task"); }, later);
			CompletableFuture<Void> dep = run.thenRunAsync(() -> log.add("never"), later);
			p("executor.3", later.drain() + " " + thrown(run::join) + " | " + thrown(dep::join) + " | " + later.tasks.size());
			CompletableFuture<String> other = new CompletableFuture<>();
			other.completeAsync(() -> "async", later);
			p("executor.4", state(other) + " " + later.drain() + " " + state(other));
			CompletableFuture<String> refused = CompletableFuture.completedFuture("q").thenApplyAsync(v -> v, task -> { throw new IllegalStateException("refused"); });
			p("executor.refused", thrown(refused::join));
			p("executor.null", thrown(() -> CompletableFuture.supplyAsync(() -> "x", null)));
		});
		c("pool", () -> {
			p("pool.supply", CompletableFuture.supplyAsync(() -> "s").thenApplyAsync(v -> v + "t").join());
			p("pool.run", CompletableFuture.runAsync(() -> { }).thenApply(v -> v == null).get());
			p("pool.throw", thrown(() -> CompletableFuture.supplyAsync(() -> { throw new IllegalStateException("s"); }).join()));
			int[] count = {0};
			CompletableFuture<Void> f = CompletableFuture.completedFuture(null);
			for (int i = 0; i < 200; i++) f = f.thenRunAsync(() -> count[0]++);
			f.join();
			p("pool.chain", count[0]);
		});
		c("deep", () -> {
			CompletableFuture<Integer> first = new CompletableFuture<>();
			CompletableFuture<Integer> f = first;
			for (int i = 0; i < 20000; i++) f = f.thenApply(v -> v + 1);
			first.complete(0);
			p("deep.apply", f.join());
			CompletableFuture<Integer> start = new CompletableFuture<>();
			CompletableFuture<Integer> g = start;
			for (int i = 0; i < 20000; i++) g = g.thenCompose(v -> CompletableFuture.completedFuture(v + 2));
			start.complete(0);
			p("deep.compose", g.join());
		});
		c("sub", () -> {
			Named<String> f = new Named<>("n");
			CompletableFuture<String> g = f.thenApply(v -> v + "?");
			CompletableFuture<String> h = g.thenApply(v -> v + "!");
			p("sub.names", ((Named<String>) g).name + " " + ((Named<String>) h).name);
			f.complete("v");
			p("sub.value", h.join() + " " + (h instanceof Named) + " " + f.name);
		});
		c("stage", () -> {
			CompletionStage<String> s = CompletableFuture.completedStage("st");
			p("stage.value", s.thenApply(v -> v + "!").toCompletableFuture().join());
			CompletionStage<String> t = CompletableFuture.failedStage(new IllegalStateException("f"));
			p("stage.failed", thrown(() -> t.toCompletableFuture().join()));
			CompletableFuture<String> f = new CompletableFuture<>();
			CompletableFuture<String> copy = f.copy();
			p("stage.copy", (copy == f) + " " + copy.complete("own") + " " + state(f));
			CompletableFuture<String> copy2 = f.copy();
			f.complete("src");
			p("stage.copy2", copy2.join());
			p("stage.recover", CompletableFuture.<String>failedFuture(new IllegalStateException("r")).exceptionallyCompose(e -> CompletableFuture.completedFuture(chain(e))).join());
		});
		c("now", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			p("now.running", thrown(f::resultNow) + " | " + thrown(f::exceptionNow));
			f.complete("r");
			p("now.done", f.resultNow() + " | " + thrown(f::exceptionNow));
			CompletableFuture<String> g = CompletableFuture.failedFuture(new CompletionException("w", new IllegalStateException("i")));
			p("now.failed", thrown(g::resultNow) + " | " + chain(g.exceptionNow()));
			CompletableFuture<String> h = new CompletableFuture<>();
			h.cancel(false);
			p("now.cancelled", thrown(h::resultNow) + " | " + thrown(h::exceptionNow));
		});
		c("obtrude", () -> {
			CompletableFuture<String> f = CompletableFuture.completedFuture("a");
			f.obtrudeValue("b");
			p("obtrude.value", f.join());
			f.obtrudeException(new IllegalStateException("o"));
			p("obtrude.error", thrown(f::join));
		});
		c("text", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			p("text.new", f.toString().replaceAll("@[0-9a-f]+", "@"));
			f.thenRun(() -> { });
			f.thenRun(() -> { });
			p("text.deps", f.toString().replaceAll("@[0-9a-f]+", "@"));
			f.complete("x");
			p("text.done", f.toString().replaceAll("@[0-9a-f]+", "@"));
			p("text.failed", CompletableFuture.failedFuture(new IllegalStateException("z")).toString().replaceAll("@[0-9a-f]+", "@"));
		});
		c("nulls", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			p("nulls.apply", thrown(() -> f.thenApply(null)));
			p("nulls.fail", thrown(() -> f.completeExceptionally(null)));
			p("nulls.all", thrown(() -> CompletableFuture.allOf(f, null)));
			p("nulls.failed", thrown(() -> CompletableFuture.failedFuture(null)));
			p("nulls.value", f.complete(null) + " " + f.join() + " " + state(f));
		});
		c("timeout", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			p("timeout.get", thrown(() -> f.get(5, TimeUnit.MILLISECONDS)));
			CompletableFuture<String> g = new CompletableFuture<String>().orTimeout(5, TimeUnit.MILLISECONDS);
			p("timeout.or", thrown(g::join));
			CompletableFuture<String> h = new CompletableFuture<String>().completeOnTimeout("fallback", 5, TimeUnit.MILLISECONDS);
			p("timeout.fallback", h.join());
			CompletableFuture<String> quick = new CompletableFuture<String>().orTimeout(1, TimeUnit.HOURS);
			quick.complete("in time");
			p("timeout.unused", quick.join() + " " + quick.getNumberOfDependents());
			p("timeout.delayed", CompletableFuture.supplyAsync(() -> "delayed", CompletableFuture.delayedExecutor(10, TimeUnit.MILLISECONDS)).join());
		});
		c("threads", () -> {
			CompletableFuture<String> f = new CompletableFuture<>();
			Thread t = new Thread(() -> {
				try {
					Thread.sleep(20);
				} catch (InterruptedException ignored) {
				}
				f.complete("from thread");
			});
			t.start();
			p("threads.join", f.join());
			CompletableFuture<String> ask = new CompletableFuture<>();
			CompletableFuture<String> reply = new CompletableFuture<>();
			Thread u = new Thread(() -> reply.complete(ask.join() + " -> answer"));
			u.start();
			ask.complete("question");
			p("threads.reply", reply.get(5, TimeUnit.SECONDS));
			Future<String> plain = reply;
			p("threads.future", plain.get() + " " + plain.isDone());
		});
	}

	public static void main(final String[] args) {
		run(System.out::println);
	}
}
