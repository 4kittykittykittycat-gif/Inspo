// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import java.util.concurrent.Executor;

public final class WebOcclusionProbe implements Executor {
	private static final WebOcclusionProbe INSTANCE = new WebOcclusionProbe();

	private static int churnMicros;
	private static int churnRuns;
	private static int churnWorstMicros;

	public static int budgetMicros = 2000;

	private static final int DESKTOP_BASE_BUDGET_MICROS = 2000;
	private static final int DESKTOP_MIN_BUDGET_MICROS = 1200;
	private static final int LOW_END_BASE_BUDGET_MICROS = 1200;
	private static final int LOW_END_MIN_BUDGET_MICROS = 750;

	private static boolean lowEndConfigured;
	private static boolean lowEndDevice;
	private static int baseBudgetMicros = DESKTOP_BASE_BUDGET_MICROS;
	private static int minBudgetMicros = DESKTOP_MIN_BUDGET_MICROS;
	private static int lastManagedBudgetMicros = DESKTOP_BASE_BUDGET_MICROS;
	private static boolean userOverride;
	private static int consecutivePartials;

	private static int budgetTotalMicros;
	private static int budgetSlices;
	private static int budgetWorstMicros;
	private static int budgetBuilds;

	private WebOcclusionProbe() {
	}

	public static WebOcclusionProbe instance() {
		return INSTANCE;
	}

	public static void setLowEnd(final boolean lowEnd) {
		lowEndConfigured = true;
		lowEndDevice = lowEnd;
		baseBudgetMicros = lowEnd ? LOW_END_BASE_BUDGET_MICROS : DESKTOP_BASE_BUDGET_MICROS;
		minBudgetMicros = lowEnd ? LOW_END_MIN_BUDGET_MICROS : DESKTOP_MIN_BUDGET_MICROS;
		if (!userOverride && budgetMicros == lastManagedBudgetMicros) {
			budgetMicros = baseBudgetMicros;
			lastManagedBudgetMicros = budgetMicros;
		}
	}

	@Override
	public void execute(final Runnable command) {
		long start = System.nanoTime();
		try {
			command.run();
		} finally {
			int micros = (int)((System.nanoTime() - start) / 1000L);
			churnMicros += micros;
			churnRuns++;
			if (micros > churnWorstMicros) {
				churnWorstMicros = micros;
			}
		}
	}

	public static void recordSlice(final int micros, final boolean finished) {
		budgetTotalMicros += micros;
		budgetSlices++;
		if (micros > budgetWorstMicros) {
			budgetWorstMicros = micros;
		}
		if (finished) {
			budgetBuilds++;
		}
		if (!lowEndConfigured && WebChunkBuildQueue.isLowEnd() != lowEndDevice) {
			setLowEnd(WebChunkBuildQueue.isLowEnd());
		}
		if (budgetMicros != lastManagedBudgetMicros) {
			userOverride = true;
			return;
		}
		if (userOverride || budgetMicros <= 0) {
			return;
		}
		int cur = budgetMicros;
		if (micros > cur + 400) {
			// Spike clamping: tighten next slice budget after an overrun so camera sweeps stay smooth
			int drop = Math.min(400, (micros - cur) >>> 1);
			cur = Math.max(minBudgetMicros, cur - drop);
			if (!finished) {
				consecutivePartials++;
			} else {
				consecutivePartials = 0;
			}
		} else if (!finished) {
			consecutivePartials++;
			if (consecutivePartials >= 3) {
				cur = Math.max(minBudgetMicros, cur - 150);
			}
		} else {
			consecutivePartials = 0;
			if (cur < baseBudgetMicros && micros <= cur) {
				cur = Math.min(baseBudgetMicros, cur + 150);
			}
		}
		budgetMicros = cur;
		lastManagedBudgetMicros = cur;
	}

	public static int[] budgetCounters() {
		return new int[] {budgetTotalMicros, budgetSlices, budgetWorstMicros, budgetBuilds};
	}

	public static int[] churnCounters() {
		return new int[] {churnMicros, churnRuns, churnWorstMicros};
	}

}
