// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import java.nio.charset.StandardCharsets;

public final class WebWorkerBoot {
	public static final String CHANNEL = "BOOT";

	public static final int IGNORE = 0;
	public static final int ACCEPT_READY = 1;
	public static final int ACCEPT_FAILED = 2;

	private static final byte READY = 1;
	private static final byte FAILED = 2;
	private static final byte TIMEOUT = 3;
	private static final byte CLIENT_TITLE = 4;
	// Only the server-side mod loader sends these two ordered milestones.
	// A repeated message cannot extend the deadline.
	private static final byte MOD_PROGRESS = 5;
	private static final int MOD_PHASES = 2;
	static final int TIMEOUT_MS = 180000;

	private boolean waiting;
	private int phase;
	private long lastProgress;

	public void begin() {
		begin(System.nanoTime());
	}

	void begin(long nowNanos) {
		this.waiting = true;
		this.phase = 0;
		this.lastProgress = nowNanos;
	}

	public void reset() {
		this.waiting = false;
	}

	public boolean waiting() {
		return this.waiting;
	}

	int remainingMillis(long nowNanos) {
		if (!this.waiting) return 0;
		long elapsed = Math.max(0L, nowNanos - this.lastProgress) / 1_000_000L;
		return elapsed >= TIMEOUT_MS ? 0 : TIMEOUT_MS - (int) elapsed;
	}

	public int receive(final byte[] message) {
		return receive(message, System.nanoTime(), System.currentTimeMillis());
	}

	int receive(final byte[] message, long nowNanos, long nowMillis) {
		if (!this.waiting || message == null || message.length < 1) {
			return IGNORE;
		}
		if (message[0] == MOD_PROGRESS) {
			if (message.length != 8 || this.phase >= MOD_PHASES || message[1] != this.phase + 1) return IGNORE;
			// The page may be blocked on client registration while the worker
			// loads. Charge delivery latency against the NEXT interval. Only
			// compare wall clocks to recover the age of a queued message.
			long sent = 0;
			for (int i = 7; i >= 2; --i) sent = (sent << 8) | (message[i] & 255);
			long age = nowMillis - sent;
			if (sent == 0 || age < 0 || age >= (MOD_PHASES + 1L) * TIMEOUT_MS) return IGNORE;
			long completed = nowNanos - age * 1_000_000L;
			if (completed - this.lastProgress < 0 || remainingMillis(completed) == 0) return IGNORE;
			++this.phase;
			this.lastProgress = completed;
			return IGNORE;
		}
		if (message[0] == READY) {
			this.waiting = false;
			return ACCEPT_READY;
		}
		if (message[0] == FAILED || message[0] == TIMEOUT) {
			this.waiting = false;
			return ACCEPT_FAILED;
		}
		return IGNORE;
	}

	public static int opOf(final byte[] message) {
		return message != null && message.length >= 1 ? message[0] : -1;
	}

	public static byte[] ready() {
		return new byte[] { READY };
	}

	public static byte[] clientTitle() {
		return new byte[] { CLIENT_TITLE };
	}

	public static boolean isClientTitle(final byte[] message) {
		return opOf(message) == CLIENT_TITLE;
	}

	public static byte[] failed() {
		return new byte[] { FAILED };
	}

	public static byte[] failed(final String detail) {
		if (detail == null || detail.isEmpty()) {
			return failed();
		}
		byte[] text = detail.getBytes(StandardCharsets.UTF_8);
		int length = Math.min(text.length, 511);
		byte[] message = new byte[length + 1];
		message[0] = FAILED;
		System.arraycopy(text, 0, message, 1, length);
		return message;
	}

	public static String failureDetail(final byte[] message) {
		return isFailed(message) && message.length > 1
			? new String(message, 1, message.length - 1, StandardCharsets.UTF_8)
			: "";
	}

	public static byte[] timeout() {
		return new byte[] { TIMEOUT };
	}

	public static boolean isFailed(final byte[] message) {
		return opOf(message) == FAILED;
	}
}
