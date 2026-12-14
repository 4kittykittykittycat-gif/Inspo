// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import io.netty.channel.worker.WorkerChannel;
import io.netty.channel.worker.WorkerChannelRegistry;
import org.teavm.classlib.PlatformDetector;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;

public final class WebWorkerNet {
	private static String serverModule() {
		return PlatformDetector.isWebAssemblyGC()
			? "classes263_server_wasm.js"
			: "classes263_server.js";
	}

	private static JSObject worker;
	private static String pageModuleUrl;
	private static boolean pageEmbedded;
	private static final WebWorkerInbox INBOUND = new WebWorkerInbox();
	private static final WebWorkerBoot BOOT = new WebWorkerBoot();
	private static boolean pageReady;
	private static boolean failed;
	private static final int BOOT_TIMEOUT_MS = 180000;
	private static final TimeoutCallback BOOT_TIMEOUT_LAST_CHANCE = () -> finishBootTimeout();
	private static final TimeoutCallback BOOT_TIMEOUT = () -> {
		if (!stillWaitingForBoot()) {
			return;
		}
		drainMessages();
		if (!stillWaitingForBoot()) {
			return;
		}
		setTimeout(BOOT_TIMEOUT_LAST_CHANCE, 0);
	};
	private static int cachedInWorker = -1;
	private static final WebWorkerInbox.SliceSink ON_MESSAGE_SLICE = WebWorkerNet::onMessageSlice;
	private static final WebWorkerInbox.PacedSliceSink ON_PACED_MESSAGE_SLICE = WebWorkerNet::onPacedMessageSlice;
	private static final int HEAVY_PACKET_BYTES = 2048;
	private static final int DESKTOP_MAX_HEAVY_PACKETS_PER_FRAME = 6;
	private static final int LOW_END_MAX_HEAVY_PACKETS_PER_FRAME = 4;
	private static final int DESKTOP_MAX_PACKETS_PER_FRAME = 64;
	private static final int LOW_END_MAX_PACKETS_PER_FRAME = 48;
	private static final int DESKTOP_MAX_PACKET_BYTES_PER_FRAME = 96 * 1024;
	private static final int LOW_END_MAX_PACKET_BYTES_PER_FRAME = 64 * 1024;
	private static boolean pageInWorldPacing;
	private static boolean pageFrameQuotaHit;
	private static int pageFramePackets;
	private static int pageFrameHeavyPackets;
	private static int pageFramePacketBytes;
	private static int pageMaxHeavyPackets = DESKTOP_MAX_HEAVY_PACKETS_PER_FRAME;
	private static int pageMaxPackets = DESKTOP_MAX_PACKETS_PER_FRAME;
	private static int pageMaxPacketBytes = DESKTOP_MAX_PACKET_BYTES_PER_FRAME;
	private static boolean pageDrainScheduled;
	private static final long PAGE_MICROTASK_DRAIN_BUDGET_NANOS = 2_000_000L;
	private static final TimeoutCallback PAGE_DRAIN = () -> {
		pageDrainScheduled = false;
		if (INBOUND.size() == 0 || (pageInWorldPacing && pageFrameQuotaHit)) {
			return;
		}
		drainPageBackground();
		continuePageDrain();
	};
	private static boolean pageContinuationQueued;
	private static final TimeoutCallback PAGE_CONTINUE = () -> {
		pageContinuationQueued = false;
		if (INBOUND.size() == 0 || (pageInWorldPacing && pageFrameQuotaHit)) {
			return;
		}
		drainPageBackground();
		continuePageDrain();
	};

	private static boolean isInWorker() {
		int v = cachedInWorker;
		if (v < 0) {
			v = WebWorkerTransport.inWorker() ? 1 : 0;
			cachedInWorker = v;
		}
		return v == 1;
	}

	private static void drainPageBackground() {
		if (pageInWorldPacing) {
			INBOUND.drainSlicesPaced(ON_PACED_MESSAGE_SLICE, PAGE_MICROTASK_DRAIN_BUDGET_NANOS);
		} else {
			INBOUND.drainSlices(ON_MESSAGE_SLICE, PAGE_MICROTASK_DRAIN_BUDGET_NANOS);
		}
	}

	private static void continuePageDrain() {
		if (!pageContinuationQueued && INBOUND.size() > 0 && !(pageInWorldPacing && pageFrameQuotaHit)) {
			pageContinuationQueued = true;
			postContinuation(PAGE_CONTINUE);
		}
	}

	@JSBody(params = {"callback"}, script = "var c = window.__minecraftNetContinue;"
		+ " if (!c) { var ch = new MessageChannel(); c = window.__minecraftNetContinue = {port: ch.port2, cb: callback};"
		+ "  ch.port1.onmessage = function() { var f = c.cb; if (f) { f(); } }; }"
		+ " else if (c.cb !== callback) { c.cb = callback; }"
		+ " c.port.postMessage(0);")
	private static native void postContinuation(TimeoutCallback callback);

	private static boolean stillWaitingForBoot() {
		return BOOT.waiting() && !pageReady && !failed;
	}

	private static void finishBootTimeout() {
		if (!stillWaitingForBoot()) {
			return;
		}
		drainMessages();
		if (!stillWaitingForBoot()) {
			return;
		}
		INBOUND.offer(WebWorkerBoot.CHANNEL, WebWorkerBoot.timeout());
	}

	private WebWorkerNet() {
	}

	public static boolean savesOwnedByWorker() {
		return WebWorkerTransport.supported() && !failed;
	}

	public static void startPage() {
		final String offline = offlineModuleUrl();
		final boolean embedded = offline != null && !offline.isEmpty();
		startPage(embedded ? offline : absoluteUrl(serverModule()), embedded);
	}

	public static void startPage(final String moduleUrl) {
		startPage(moduleUrl, WebWorkerTransport.embeddedAssetsAvailable());
	}

	private static void resetPagePacing() {
		pageInWorldPacing = false;
		pageFrameQuotaHit = false;
		pageFramePackets = 0;
		pageFrameHeavyPackets = 0;
		pageFramePacketBytes = 0;
	}

	private static void startPage(final String moduleUrl, final boolean embedded) {
		cachedInWorker = 0;
		resetPagePacing();
		INBOUND.clear();
		pageDrainScheduled = false;
		pageContinuationQueued = false;
		INBOUND.wakeOnOffer(WebWorkerNet::schedulePageDrain);
		BOOT.begin();
		pageReady = false;
		failed = false;
		pageModuleUrl = moduleUrl;
		pageEmbedded = embedded;
		try {
			final JSObject spawned = WebWorkerTransport.startServer(moduleUrl, embedded);
			worker = spawned;
			bootInbound = WebWorkerNet::onPageBoot;
			WebWorkerTransport.receive(spawned, INBOUND);
			WebWorkerTransport.onError(spawned,
				() -> INBOUND.offer(WebWorkerBoot.CHANNEL, WebWorkerBoot.failed()));
			setTimeout(BOOT_TIMEOUT, BOOT_TIMEOUT_MS);
		} catch (Throwable e) {
			System.out.println("[26.3-web] worker could not start: " + e);
			disableWorker();
		}
	}

	private static void exposePageTransport() {
		final JSObject spawned = worker;
		if (spawned == null) {
			disableWorker();
			return;
		}
		WorkerChannelRegistry.enableClient(new WorkerChannel.Transport() {
			@Override
			public void send(final byte[] packet) {
				WebWorkerTransport.send(spawned, WebWorkerTransport.CH_PACKET, packet);
			}

			@Override
			public void send(final byte[] packet, final int offset, final int length) {
				WebWorkerTransport.send(spawned, WebWorkerTransport.CH_PACKET, packet, offset, length);
			}

			@Override
			public void sendBatch(final byte[] frame) {
				WebWorkerTransport.send(spawned, WebWorkerTransport.CH_PACKET_BATCH, frame);
			}

			@Override
			public void sendBatch(final byte[] frame, final int offset, final int length) {
				WebWorkerTransport.send(spawned, WebWorkerTransport.CH_PACKET_BATCH, frame, offset, length);
			}

			@Override
			public void close() {
			}
		});
		WebSavesIpc.attach(message -> WebWorkerTransport.send(spawned, WebSavesIpc.CHANNEL, message));
		WebWorkerLifecycle.attach(message -> WebWorkerTransport.send(spawned, WebLifecycleMsg.CHANNEL, message));
		WebWorkerLodBridge.attachClient(message -> WebWorkerTransport.send(spawned, WebWorkerTransport.CH_LOD, message));
		savesInbound = WebSavesIpc::receive;
		lifecycleInbound = WebWorkerLifecycle::receive;
		lodInbound = WebWorkerLodBridge::receiveOnClient;
		pageReady = true;
		System.out.println("[26.3-web] worker READY: server realm owns integrated-server worlds");
		System.out.println("[26.3-web] worker diagnostics currently unavailable:"
			+ " F3's TPS graph is flat; the chunk debug grid is empty.");
	}

	public static boolean pageStarted() {
		return pageReady;
	}

	private static boolean clientTitleNotified;
	private static boolean clientTitleSent;

	public static void notifyClientTitle() {
		clientTitleNotified = true;
		sendClientTitleIfReady();
	}

	private static void sendClientTitleIfReady() {
		if (!clientTitleNotified || clientTitleSent || !pageReady || worker == null) {
			return;
		}
		clientTitleSent = true;
		try {
			WebWorkerTransport.send(worker, WebWorkerBoot.CHANNEL, WebWorkerBoot.clientTitle());
		} catch (Throwable ignored) {
		}
	}

	@JSBody(params = {"cb"}, script =
		"if (typeof window === 'undefined') { return; }"
		+ "window.__minecraftNotifyWorkerTitle = cb;"
		+ "if (window.MinecraftWeb && window.MinecraftWeb.titleSeen) { cb(); }")
	private static native void installTitleBridge(TimeoutCallback cb);

	private static void onPageBoot(final byte[] message) {
		int result = BOOT.receive(message);
		if (result == WebWorkerBoot.ACCEPT_READY) {
			try {
				exposePageTransport();
				installTitleBridge(WebWorkerNet::notifyClientTitle);
				sendClientTitleIfReady();
			} catch (Throwable e) {
				System.out.println("[26.3-web] worker READY activation failed: " + e);
				disableWorker();
			}
		} else if (result == WebWorkerBoot.ACCEPT_FAILED) {
			String detail = WebWorkerBoot.failureDetail(message);
			System.out.println("[26.3-web] worker did not reach READY"
				+ (detail.isEmpty() ? "" : ": " + detail) + "; singleplayer is unavailable");
			disableWorker();
		} else if (pageReady && WebWorkerBoot.isFailed(message)) {
			onWorkerError();
		}
	}

	private static void onWorkerError() {
		if (WebWorkerLifecycle.active()) {
			System.out.println("[26.3-web] worker crashed with a world open; cannot recover on the page thread");
			return;
		}
		disableWorker();
	}

	private static void disableWorker() {
		failed = true;
		resetPagePacing();
		pageDrainScheduled = false;
		pageContinuationQueued = false;
		INBOUND.wakeOnOffer(null);
		INBOUND.clear();
		BOOT.reset();
		pageReady = false;
		clientTitleSent = false;
		bootInbound = null;
		savesInbound = null;
		lifecycleInbound = null;
		lodInbound = null;
		WorkerChannelRegistry.reset();
		WebSavesIpc.attach(null);
		WebWorkerLifecycle.attach(null);
		WebWorkerLodBridge.attachClient(null);
		if (worker != null) {
			WebWorkerTransport.terminate(worker);
			worker = null;
		}
		System.out.println("[26.3-web] worker unavailable; singleplayer remains worker-only");
	}

	public static void startWorker() {
		cachedInWorker = 1;
		INBOUND.clear();
		INBOUND.wakeOnOffer(WebServerMain::wake);
		WorkerChannelRegistry.enableServer(new WorkerChannel.Transport() {
			@Override
			public void send(final byte[] packet) {
				WebWorkerTransport.selfSend(WebWorkerTransport.CH_PACKET, packet);
			}

			@Override
			public void send(final byte[] packet, final int offset, final int length) {
				WebWorkerTransport.selfSend(WebWorkerTransport.CH_PACKET, packet, offset, length);
			}

			@Override
			public void sendBatch(final byte[] frame) {
				WebWorkerTransport.selfSend(WebWorkerTransport.CH_PACKET_BATCH, frame);
			}

			@Override
			public void sendBatch(final byte[] frame, final int offset, final int length) {
				WebWorkerTransport.selfSend(WebWorkerTransport.CH_PACKET_BATCH, frame, offset, length);
			}

			@Override
			public void close() {
			}
		});
		WebSavesIpc.attach(message -> WebWorkerTransport.selfSend(WebSavesIpc.CHANNEL, message));
		WebWorkerServer.attach(message -> WebWorkerTransport.selfSend(WebLifecycleMsg.CHANNEL, message));
		WebWorkerLodSampler.attachServer(new WebLifecycleMsg.Pipe() {
			@Override
			public void post(final byte[] message) {
				WebWorkerTransport.selfSend(WebWorkerTransport.CH_LOD, message);
			}

			@Override
			public void post(final byte[] message, final int offset, final int length) {
				WebWorkerTransport.selfSend(WebWorkerTransport.CH_LOD, message, offset, length);
			}
		});
		savesInbound = WebSavesIpc::respond;
		lifecycleInbound = WebWorkerServer::serve;
		lodInbound = WebWorkerLodSampler::receiveOnServer;
		bootInbound = message -> {
			if (WebWorkerBoot.isClientTitle(message)) {
				WebWorkerServer.onClientTitle();
			}
		};
		WebWorkerTransport.selfReceive(INBOUND);
	}

	static void announceWorkerReady() {
		WebWorkerTransport.selfSend(WebWorkerBoot.CHANNEL, WebWorkerBoot.ready());
	}

	static void announceWorkerFailed(final Throwable error) {
		System.out.println("[26.3-server] worker boot failed: " + error);
		for (Throwable cause = error.getCause(); cause != null && cause != cause.getCause(); cause = cause.getCause()) {
			System.out.println("[26.3-server]   caused by: " + cause);
		}
		WebWorkerTransport.selfSend(WebWorkerBoot.CHANNEL, WebWorkerBoot.failed(String.valueOf(error)));
	}

	private static final long PAGE_DRAIN_BUDGET_NANOS = 4_000_000L;

	static int drainMessages() {
		if (INBOUND.size() == 0) {
			return 0;
		}
		return drainMessagesWithBudget(isInWorker() ? 0L : PAGE_DRAIN_BUDGET_NANOS);
	}

	static int drainMessagesForFrame(final boolean throughput, final boolean lowEnd) {
		if (lowEnd) {
			pageMaxHeavyPackets = LOW_END_MAX_HEAVY_PACKETS_PER_FRAME;
			pageMaxPackets = LOW_END_MAX_PACKETS_PER_FRAME;
			pageMaxPacketBytes = LOW_END_MAX_PACKET_BYTES_PER_FRAME;
		} else {
			pageMaxHeavyPackets = DESKTOP_MAX_HEAVY_PACKETS_PER_FRAME;
			pageMaxPackets = DESKTOP_MAX_PACKETS_PER_FRAME;
			pageMaxPacketBytes = DESKTOP_MAX_PACKET_BYTES_PER_FRAME;
		}
		if (throughput) {
			pageInWorldPacing = false;
			pageFrameQuotaHit = false;
			if (INBOUND.size() == 0) {
				return 0;
			}
			return INBOUND.drainSlices(ON_MESSAGE_SLICE, PAGE_DRAIN_BUDGET_NANOS);
		}
		pageInWorldPacing = true;
		if (INBOUND.size() == 0 || pageFrameQuotaHit) {
			return 0;
		}
		return INBOUND.drainSlicesPaced(ON_PACED_MESSAGE_SLICE, PAGE_DRAIN_BUDGET_NANOS);
	}

	static void onFramePacketsProcessed() {
		pageFrameQuotaHit = false;
		pageFramePackets = 0;
		pageFrameHeavyPackets = 0;
		pageFramePacketBytes = 0;
	}

	private static int drainMessagesWithBudget(final long budgetNanos) {
		if (INBOUND.size() == 0) {
			return 0;
		}
		return INBOUND.drainSlices(ON_MESSAGE_SLICE, budgetNanos);
	}

	private static boolean onPacedMessageSlice(final String channel, final byte[] data, final int offset, final int length) {
		onMessageSlice(channel, data, offset, length);
		if (!pageInWorldPacing) {
			return true;
		}
		if (channel == WebWorkerTransport.CH_PACKET || WebWorkerTransport.CH_PACKET.equals(channel)) {
			pageFramePackets++;
			pageFramePacketBytes += length;
			if (length >= HEAVY_PACKET_BYTES) {
				pageFrameHeavyPackets++;
			}
			if (pageFrameHeavyPackets >= pageMaxHeavyPackets
				|| pageFramePacketBytes >= pageMaxPacketBytes
				|| pageFramePackets >= pageMaxPackets) {
				pageFrameQuotaHit = true;
				return false;
			}
		}
		return true;
	}

	private static void onMessageSlice(final String channel, final byte[] data, final int offset, final int length) {
		if (channel == WebWorkerTransport.CH_PACKET || WebWorkerTransport.CH_PACKET.equals(channel)) {
			WorkerChannelRegistry.deliver(data, offset, length);
			return;
		}
		byte[] exact = data;
		if (offset != 0 || length != data.length) {
			exact = new byte[length];
			System.arraycopy(data, offset, exact, 0, length);
		}
		if (channel == WebWorkerTransport.CH_LOD || WebWorkerTransport.CH_LOD.equals(channel)) {
			if (lodInbound != null) {
				lodInbound.post(exact);
			}
		} else if (channel == WebLifecycleMsg.CHANNEL || WebLifecycleMsg.CHANNEL.equals(channel)) {
			if (lifecycleInbound != null) {
				lifecycleInbound.post(exact);
			}
		} else if (channel == WebSavesIpc.CHANNEL || WebSavesIpc.CHANNEL.equals(channel)) {
			if (savesInbound != null) {
				savesInbound.post(exact);
			}
		} else if (channel == WebWorkerBoot.CHANNEL || WebWorkerBoot.CHANNEL.equals(channel)) {
			if (bootInbound != null) {
				bootInbound.post(exact);
			}
		}
	}

	private static WebLifecycleMsg.Pipe savesInbound;
	private static WebLifecycleMsg.Pipe lifecycleInbound;
	private static WebLifecycleMsg.Pipe bootInbound;
	private static WebLifecycleMsg.Pipe lodInbound;

	@JSFunctor
	private interface TimeoutCallback extends JSObject {
		void run();
	}

	@JSBody(params = {"callback", "millis"}, script = "window.setTimeout(callback, millis);")
	private static native void setTimeout(TimeoutCallback callback, int millis);

	private static void schedulePageDrain() {
		if (!pageDrainScheduled && !pageContinuationQueued && !(pageInWorldPacing && pageFrameQuotaHit)) {
			pageDrainScheduled = true;
			queueMicrotask(PAGE_DRAIN);
		}
	}

	@JSBody(params = {"callback"}, script = "queueMicrotask(callback);")
	private static native void queueMicrotask(TimeoutCallback callback);

	@JSBody(params = {"path"}, script = "return new URL(path, location.href).href;")
	private static native String absoluteUrl(String path);

	@JSBody(script = "return window.__minecraftServerModuleUrl ? window.__minecraftServerModuleUrl : '';")
	private static native String offlineModuleUrl();
}
