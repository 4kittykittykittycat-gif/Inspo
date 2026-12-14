// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import java.util.ArrayDeque;
import java.util.concurrent.Executor;

public final class WebChunkBuildQueue implements Executor {
	private static final WebChunkBuildQueue INSTANCE = new WebChunkBuildQueue();

	public static final double DEFAULT_BUDGET_MS = 8.0;
	public static final double MIN_BUDGET_MS = 2.5;
	public static final double LOW_END_MIN_BUDGET_MS = 1.25;
	public static final double MAX_BUDGET_MS = 12.0;
	public static final double LOW_END_MAX_BUDGET_MS = 6.0;
	public static final double LOADING_BUDGET_MS = 50.0;
	private static final long INITIAL_EMA_TASK_NS = 500_000L;
	private static final long MAX_SAMPLE_TASK_NS = 8_000_000L;
	private static boolean lowEndDevice;
	private static double minBudgetMs = MIN_BUDGET_MS;
	private static double maxBudgetMs = MAX_BUDGET_MS;
	private static double fixedBudgetMs;
	private static long emaOtherNanos;
	private static long emaTaskNanos = INITIAL_EMA_TASK_NS;
	private static long overrunDebtNanos;
	private static int churnBacklogFrames;
	private static int churnMaxQueueDepth;

	private final ArrayDeque<Runnable> queue = new ArrayDeque<>();

	private static int churnMicros;
	private static int churnTasks;
	private static int churnFrames;

	private WebChunkBuildQueue() {
	}

	public static WebChunkBuildQueue instance() {
		return INSTANCE;
	}

	public static boolean isLowEnd() {
		return lowEndDevice;
	}

	public static long frameBudgetNanos(final int limit, final long otherNanos) {
		long clampedOther = Math.max(0L, otherNanos);
		if (emaOtherNanos <= 0L) {
			emaOtherNanos = clampedOther;
		} else if (clampedOther > emaOtherNanos) {
			// Fast attack on frame-time spikes to avoid stacking chunk builds onto slow frames
			emaOtherNanos = (emaOtherNanos + clampedOther) >>> 1;
		} else {
			// Smooth release once frame times settle
			emaOtherNanos = (emaOtherNanos * 7L + clampedOther) >>> 3;
		}
		double targetMs = limit > 0 && limit < 260 ? 1000.0 / limit : 1000.0 / 60.0;
		double headroomScale = lowEndDevice ? 0.85 : 0.92;
		double effectiveOtherMs = Math.max(clampedOther, emaOtherNanos) / 1_000_000.0;
		double debtMs = overrunDebtNanos / 1_000_000.0;
		overrunDebtNanos >>>= 1;
		if (overrunDebtNanos < 50_000L) {
			overrunDebtNanos = 0L;
		}
		double budgetMs = targetMs * headroomScale - effectiveOtherMs - debtMs;
		return (long)(Math.max(minBudgetMs, Math.min(maxBudgetMs, budgetMs)) * 1_000_000.0);
	}

	public static void setLowEnd(final boolean lowEnd) {
		lowEndDevice = lowEnd;
		minBudgetMs = lowEnd ? LOW_END_MIN_BUDGET_MS : MIN_BUDGET_MS;
		maxBudgetMs = lowEnd ? LOW_END_MAX_BUDGET_MS : MAX_BUDGET_MS;
	}

	public static void setBudgetMs(final double ms) {
		if (ms > 0.0) {
			fixedBudgetMs = ms;
		}
	}

	@Override
	public void execute(final Runnable command) {
		this.queue.add(command);
	}

	public static void drainForFrame(final long budgetNanos, final boolean throughput) {
		ArrayDeque<Runnable> queue = INSTANCE.queue;
		if (queue.isEmpty() || (fixedBudgetMs <= 0.0 && budgetNanos <= 0L)) {
			return;
		}
		int depth = queue.size();
		if (depth > churnMaxQueueDepth) {
			churnMaxQueueDepth = depth;
		}
		if (net.minecraft.client.renderer.chunk.Web263MeshOffload.saturated()) {
			return;
		}
		long start = System.nanoTime();
		long effBudget = fixedBudgetMs > 0.0 ? (long)(fixedBudgetMs * 1_000_000.0) : budgetNanos;
		long deadline = start + effBudget;
		if (throughput) {
			churnBacklogFrames++;
		}
		int ran = 0;
		Runnable task;
		while (!net.minecraft.client.renderer.chunk.Web263MeshOffload.saturated() && (task = queue.poll()) != null) {
			long t0 = ran == 0 ? start : System.nanoTime();
			try {
				task.run();
			} catch (Throwable e) {
				System.out.println("[26.3-web] chunk build task failed: "
						+ task.getClass().getSimpleName() + " -> " + e);
			}
			long t1 = System.nanoTime();
			ran++;
			if (!throughput) {
				long taskNs = Math.max(0L, Math.min(t1 - t0, MAX_SAMPLE_TASK_NS));
				emaTaskNanos = (emaTaskNanos * 7L + taskNs) >>> 3;
				long rem = deadline - t1;
				if (rem <= 0L || rem < (emaTaskNanos >>> 1)) {
					break;
				}
			} else if (t1 >= deadline) {
				break;
			}
		}
		if (ran > 0) {
			long elapsed = System.nanoTime() - start;
			churnMicros += (int)(elapsed / 1000L);
			churnTasks += ran;
			churnFrames++;
			if (!throughput && elapsed > effBudget) {
				long maxDebt = (long)(maxBudgetMs * 1_000_000.0);
				long nextDebt = overrunDebtNanos + (elapsed - effBudget);
				overrunDebtNanos = nextDebt > maxDebt ? maxDebt : nextDebt;
			}
		}
	}

	public static void clear() {
		INSTANCE.queue.clear();
		emaOtherNanos = 0L;
		overrunDebtNanos = 0L;
	}

	public static void drainPostFrameForWorker(final long maxNanos) {
		ArrayDeque<Runnable> queue = INSTANCE.queue;
		if (queue.isEmpty() || maxNanos <= 0L) {
			return;
		}
		if (overrunDebtNanos > 500_000L || maxNanos < (emaTaskNanos >>> 1)) {
			return;
		}
		long start = System.nanoTime();
		long deadline = start + maxNanos;
		int ran = 0;
		while (!queue.isEmpty() && !net.minecraft.client.renderer.chunk.Web263MeshOffload.saturated()) {
			Runnable task = queue.poll();
			if (task == null) {
				break;
			}
			long t0 = ran == 0 ? start : System.nanoTime();
			try {
				task.run();
			} catch (Throwable e) {
				System.out.println("[26.3-web] chunk build task failed: "
						+ task.getClass().getSimpleName() + " -> " + e);
			}
			long t1 = System.nanoTime();
			ran++;
			long taskNs = Math.max(0L, Math.min(t1 - t0, MAX_SAMPLE_TASK_NS));
			emaTaskNanos = (emaTaskNanos * 7L + taskNs) >>> 3;
			long rem = deadline - t1;
			if (rem <= 0L || rem < (emaTaskNanos >>> 1)) {
				break;
			}
		}
		if (ran > 0) {
			churnMicros += (int)((System.nanoTime() - start) / 1000L);
			churnTasks += ran;
		}
	}

	public static int[] churnCounters() {
		return new int[] {
			churnMicros, churnTasks, churnFrames, INSTANCE.queue.size(), churnBacklogFrames, churnMaxQueueDepth
		};
	}

	public static void resetPeak() {
		churnMaxQueueDepth = INSTANCE.queue.size();
	}

}
