// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.teavm.classlib.impl;

import java.util.ArrayDeque;
import java.util.List;

public final class Trampoline {
	private static final ArrayDeque<Runnable> PENDING = new ArrayDeque<>();
	private static final ArrayDeque<Runnable> DEFERRED = new ArrayDeque<>();
	private static final ArrayDeque<Runnable> LOW_PRIORITY = new ArrayDeque<>();
	private static boolean draining;
	private static int collapses;
	private static boolean preferDeferred = true;

	// A completion can go through Wasm, a JavaScript continuation and back
	// into Wasm. Even a few hundred stages can exhaust the browser stack.
	// Keep short chains inline, then use a separate, synchronous work list.
	// Never drain unrelated executor tasks just to finish a dependency.
	private static final int INLINE_COMPLETIONS = 8;
	private static int completionDepth;
	private static final ArrayDeque<Runnable> CONTINUATIONS = new ArrayDeque<>();

	private Trampoline() {
	}

	private static void enqueueCompletions(Runnable first, List<Runnable> rest) {
		// Run a child's callbacks before its parent's remaining siblings.
		if (rest != null) {
			for (int i = rest.size() - 1; i >= 0; i--) {
				CONTINUATIONS.addFirst(rest.get(i));
			}
		}
		CONTINUATIONS.addFirst(first);
	}

	public static void runCompletions(Runnable first, List<Runnable> rest) {
		if (completionDepth == INLINE_COMPLETIONS) {
			enqueueCompletions(first, rest);
			return;
		}
		completionDepth++;
		try {
			if (completionDepth == INLINE_COMPLETIONS) {
				enqueueCompletions(first, rest);
				drainCompletions();
				return;
			}
			first.run();
			if (rest != null) {
				for (int i = 0, n = rest.size(); i < n; i++) {
					rest.get(i).run();
				}
			}
		} finally {
			completionDepth--;
		}
	}

	private static void drainCompletions() {
		// User functions complete their stages exceptionally. A failure
		// outside a function (for example executor rejection) must not strand
		// already queued callbacks or make them fire in an unrelated chain.
		Throwable failure = null;
		Runnable task;
		while ((task = CONTINUATIONS.poll()) != null) {
			try {
				task.run();
			} catch (RuntimeException | Error ex) {
				if (failure == null) failure = ex;
				else if (failure != ex) failure.addSuppressed(ex);
			}
		}
		if (failure instanceof RuntimeException ex) throw ex;
		if (failure instanceof Error err) throw err;
	}

	public static void drainInline() {
		runQueue(PENDING);
	}

	public static void drainPending() {
		boolean collapsed = false;
		while (!PENDING.isEmpty() || !DEFERRED.isEmpty() || !LOW_PRIORITY.isEmpty()) {
			runQueue(PENDING);
			if (!DEFERRED.isEmpty()) {
				collapsed = true;
				runQueue(DEFERRED);
				continue;
			}
			if (!LOW_PRIORITY.isEmpty()) {
				collapsed = true;
				runQueue(LOW_PRIORITY);
			}
		}
		if (collapsed) {
			collapses++;
		}
	}

	public static void drainUntilDone(final java.util.function.BooleanSupplier done) {
		boolean collapsed = false;
		while (!done.getAsBoolean()) {
			// A callback itself can join a dependent through either JVM.
			if (completionDepth == INLINE_COMPLETIONS && !CONTINUATIONS.isEmpty()) {
				CONTINUATIONS.removeFirst().run();
				continue;
			}
			Runnable task = PENDING.poll();
			if (task == null) {
				task = pollDeferred();
				if (task == null) {
					break;
				}
				collapsed = true;
			}
			runOne(task);
		}
		if (collapsed) {
			collapses++;
		}
	}

	public static void drainUntil(final long deadlineNanos) {
		while (runOneFair()) {
			if (System.nanoTime() >= deadlineNanos) {
				return;
			}
		}
	}

	public static void yield() {
		runOneFair();
	}

	public static boolean waitStep(final String site) {
		if (runOneFair()) {
			return true;
		}
		if (WOULD_BLOCK_LOGGED.add(site)) {
			System.out.println("[26.3-web] would block in " + site + " on thread \"" + Thread.currentThread().getName()
					+ "\": nothing queued can satisfy it, and a browser fiber cannot wait");
		}
		return false;
	}

	private static final java.util.HashSet<String> WOULD_BLOCK_LOGGED = new java.util.HashSet<>();

	public static IllegalStateException wouldBlockForever(final String site) {
		return new IllegalStateException(site + " would block forever: nothing queued can satisfy it and browser fibers cannot wait");
	}

	public static void execute(Runnable command) {
		PENDING.add(command);
		if (draining) {
			return;
		}
		draining = true;
		try {
			runQueueUntil(PENDING, inlineDeadlineNanos);
		} finally {
			draining = false;
		}
	}

	public static void setInlineDeadline(long deadlineNanos) {
		inlineDeadlineNanos = deadlineNanos;
	}

	private static long inlineDeadlineNanos;

	private static void runQueueUntil(ArrayDeque<Runnable> queue, long deadlineNanos) {
		Runnable r;
		while ((r = queue.poll()) != null) {
			r.run();
			if (deadlineNanos != 0L && System.nanoTime() >= deadlineNanos) {
				return;
			}
		}
	}

	public static void defer(Runnable command) {
		DEFERRED.add(command);
	}

	public static void deferLowPriority(Runnable command) {
		LOW_PRIORITY.add(command);
	}

	public static boolean hasDeferred() {
		return !DEFERRED.isEmpty() || !LOW_PRIORITY.isEmpty();
	}

	public static boolean hasWork() {
		return !PENDING.isEmpty() || hasDeferred();
	}

	public static boolean drainDeferred(long budgetMs) {
		if (draining) {
			return DEFERRED.isEmpty() && LOW_PRIORITY.isEmpty();
		}
		long deadline = System.currentTimeMillis() + budgetMs;
		Runnable r;
		while ((r = pollDeferred()) != null) {
			try {
				execute(r);
			} catch (Throwable e) {
				reportTaskFailure(r, e);
			}
			if (System.currentTimeMillis() >= deadline) {
				break;
			}
		}
		return DEFERRED.isEmpty() && LOW_PRIORITY.isEmpty();
	}

	private static Runnable pollDeferred() {
		Runnable task = DEFERRED.poll();
		return task != null ? task : LOW_PRIORITY.poll();
	}

	private static int taskFailures;

	private static void reportTaskFailure(Runnable task, Throwable e) {
		String name;
		try {
			name = task.getClass().getSimpleName() + " (" + task.getClass().getName() + ")";
		} catch (Throwable ignored) {
			name = "<unnameable task>";
		}
		if (taskFailures < 20) {
			System.out.println("[teavm] deferred task failed: " + name + " -> " + e);
			for (Throwable c = e.getCause(); c != null && c != e; c = c.getCause()) {
				System.out.println("[teavm]   caused by: " + c);
			}
		} else if (taskFailures == 20) {
			System.out.println("[teavm] deferred task failures past 20, silencing");
		}
		taskFailures++;
	}

	public static int collapseCount() {
		return collapses;
	}

	private static void runQueue(ArrayDeque<Runnable> queue) {
		Runnable r;
		while ((r = queue.poll()) != null) {
			r.run();
		}
	}

	private static boolean runOneFair() {
		Runnable task;
		if (preferDeferred) {
			task = DEFERRED.poll();
			if (task != null) {
				preferDeferred = false;
				collapses++;
				runOne(task);
				return true;
			}
		}
		task = PENDING.poll();
		if (task != null) {
			preferDeferred = true;
			runOne(task);
			return true;
		}
		task = DEFERRED.poll();
		if (task != null) {
			preferDeferred = false;
			collapses++;
			runOne(task);
			return true;
		}
		task = LOW_PRIORITY.poll();
		if (task != null) {
			collapses++;
			runOne(task);
			return true;
		}
		return false;
	}

	private static void runOne(Runnable task) {
		if (draining) {
			task.run();
			return;
		}
		draining = true;
		try {
			task.run();
		} finally {
			draining = false;
		}
	}
}
