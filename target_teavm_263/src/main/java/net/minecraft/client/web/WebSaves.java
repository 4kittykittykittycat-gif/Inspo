// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.teavm.classlib.java.nio.file.TVfs;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;
import org.teavm.jso.typedarrays.Int8Array;
import org.teavm.runtime.fs.VirtualFile;
import org.teavm.runtime.fs.VirtualFileAccessor;
import org.teavm.runtime.fs.VirtualFileSystem;
import org.teavm.runtime.fs.VirtualFileSystemProvider;

public final class WebSaves {
	private static final String DB = "minecraft_web263";

	private static final int SCHEMA = Credits.n(572475321);

	static final String SAVES = "/saves";
	static final String PACKS = "/resourcepacks";
	static final String DOWNLOADS = "/downloads";
	static final String CONFIG = "/config";

	private static final String[] ROOTS = {SAVES, PACKS, DOWNLOADS, CONFIG};

	private static String[] roots = ROOTS;

	private static boolean split;
	private static boolean serverRoot;

	private static final long FLUSH_INTERVAL_CLIENT_MS = 2000L;
	private static final long FLUSH_INTERVAL_SERVER_MS = 3000L;
	private static final long SAFETY_FULL_WALK_MS = 45_000L;

	private static final Map<String, long[]> snapshot = new HashMap<>();

	static final int PIECE = 262144;

	private static final Map<String, int[]> pieceHashes = new HashMap<>();

	private static final Map<String, Integer> mirroredSizes = new HashMap<>();

	private static final Map<String, BitSet> dirtyPieces = new HashMap<>();

	private static final Set<String> fullDirtyPaths = new HashSet<>();

	private static final Map<String, Integer> restoredPieces = new HashMap<>();

	private static boolean enabled;
	private static long lastFlushMs;
	private static long lastFullWalkMs;
	private static boolean needsFullWalk;
	private static int restoreState; // 0 = idle, 1 = in-progress, 2 = done
	private static Runnable pendingRestoreNext;
	private static int mutationCounter;
	private static int lastFlushedMutation = -1;

	private static int activeTxCount;
	private static int txFailCount;
	private static final List<Runnable> txIdleListeners = new ArrayList<>();

	private static boolean lazyRegionRestore;
	private static boolean restoringFromStore;
	private static boolean evictingFromVfs;
	private static final Set<String> evictedRegionWorlds = new HashSet<>();
	private static final Map<String, Integer> worldEvictEpoch = new HashMap<>();
	private static final Map<String, List<Runnable>> restoringWorlds = new HashMap<>();

	interface PieceSink {
		void put(String key, byte[] data, int len);

		void remove(String key);
	}

	private static final PieceSink IDB_SINK = new PieceSink() {
		@Override
		public void put(final String key, final byte[] data, final int len) {
			WebSaves.put(key, WebWorkerTransport.copySliceToInt8(data, 0, len));
		}

		@Override
		public void remove(final String key) {
			WebSaves.remove(key);
		}
	};

	private WebSaves() {
	}

	public static void setLazyRegionRestore(final boolean lazy) {
		lazyRegionRestore = lazy;
	}

	public static boolean isLazyRegionRestore() {
		return lazyRegionRestore;
	}

	public static boolean isWorldEvicted(final String worldId) {
		return worldId != null && evictedRegionWorlds.contains(worldId);
	}

	public static void prefetchRestore() {
		if (restoreState != 0) {
			return;
		}
		restore(null, true);
	}

	public static void restore(final Runnable next) {
		if (restoreState == 2) {
			if (next != null) {
				next.run();
			}
			return;
		}
		if (restoreState == 1) {
			if (next != null) {
				final Runnable prev = pendingRestoreNext;
				pendingRestoreNext = prev == null ? next : () -> {
					prev.run();
					next.run();
				};
			}
			return;
		}
		restore(next, true);
	}

	private static String joinRoots() {
		StringBuilder sb = new StringBuilder();
		for (int i = 0; i < roots.length; i++) {
			if (i > 0) {
				sb.append('\n');
			}
			sb.append(roots[i]);
		}
		return sb.toString();
	}

	private static void restore(final Runnable next, final boolean allowWipe) {
		restoreState = 1;
		pendingRestoreNext = next;
		splitRoots();
		for (String root : ROOTS) {
			mkdirs(root);
		}
		final long start = System.currentTimeMillis();
		final boolean[] booted = {false};
		final boolean wipe = allowWipe && wipeRequested() && !split;
		if (wipe) {
			System.out.println("[26.3-web] ?wipe=1: clearing persisted worlds");
		} else if (split && wipeRequested()) {
			System.out.println("[26.3-web] ?wipe=1 ignored: worker mode owns /saves in the other realm");
		}
		final RestoreSession session = new RestoreSession(false, false, null);
		final boolean lazyRegions = lazyRegionRestore && ownsSavesRoot();
		openAndRestore(DB, SCHEMA, wipe, joinRoots(), lazyRegions, session::accept, ok -> {
			enabled = ok;
			if (ok) {
				session.finishActive();
				System.out.println("[26.3-web] restored " + session.entriesRestored + " persisted entries in "
					+ (System.currentTimeMillis() - start) + "ms"
					+ (evictedRegionWorlds.isEmpty() ? "" : " (lazy regions deferred for " + evictedRegionWorlds.size() + " world(s))"));
				takeSnapshot();
			} else {
				session.abort();
				System.out.println("[26.3-web] IndexedDB unavailable; worlds will not survive a reload");
			}
			installFsTracker();
			restoreState = 2;
			if (!booted[0]) {
				booted[0] = true;
				Runnable cont = pendingRestoreNext;
				pendingRestoreNext = null;
				if (cont != null) {
					cont.run();
				}
			}
		});
	}

	private static boolean ownsSavesRoot() {
		for (String root : roots) {
			if (SAVES.equals(root)) {
				return true;
			}
		}
		return false;
	}

	private static void splitRoots() {
		boolean inWorker = WebWorkerTransport.inWorker();
		splitRoots(inWorker, !inWorker && WebWorkerNet.savesOwnedByWorker());
	}

	static void splitRoots(boolean inWorker, boolean savesOwnedByWorker) {
		serverRoot = inWorker;
		if (inWorker) {
			roots = new String[]{SAVES};
			TVfs.disown(PACKS);
			TVfs.disown(DOWNLOADS);
			split = true;
		} else if (savesOwnedByWorker) {
			roots = new String[]{PACKS, DOWNLOADS, CONFIG};
			TVfs.disown(SAVES);
			split = true;
		}
	}

	static boolean handSavesToWorker(final boolean workerRequested, final boolean workerSupported,
			final boolean fellBack) {
		return workerRequested && workerSupported && !fellBack;
	}

	public static void reclaimSavesForInProcess() {
		TVfs.reown(SAVES);
		roots = ROOTS;
		split = false;
		serverRoot = false;
		installFsTracker();
		markAllFullDirty();
		mutationCounter++;
	}

	public static void restoreReclaimedSaves(final Runnable next) {
		reclaimSavesForInProcess();
		restoreState = 0;
		pendingRestoreNext = null;
		restore(next, false);
	}

	public static boolean isSplit() {
		return split;
	}

	static boolean mirrored(final String path) {
		for (String root : roots) {
			if (path.startsWith(root + "/")) {
				return true;
			}
		}
		return false;
	}

	public static void tick() {
		if (!enabled) {
			return;
		}
		long now = System.currentTimeMillis();
		long interval = serverRoot ? FLUSH_INTERVAL_SERVER_MS : FLUSH_INTERVAL_CLIENT_MS;
		if (lastFlushMs != 0L && now >= lastFlushMs && now - lastFlushMs < interval) {
			return;
		}
		lastFlushMs = now;
		boolean safetyDue = lastFullWalkMs == 0L || now < lastFullWalkMs
				|| (now - lastFullWalkMs >= SAFETY_FULL_WALK_MS);
		if (fs() instanceof TrackingVirtualFileSystem
				&& !needsFullWalk
				&& !safetyDue
				&& mutationCounter == lastFlushedMutation
				&& dirtyPieces.isEmpty()
				&& fullDirtyPaths.isEmpty()) {
			return;
		}
		flushInternal(safetyDue);
	}

	public static void flush() {
		flushInternal(false);
	}

	public static void flushNow() {
		flushInternal(true);
	}

	private static void flushInternal(final boolean forceFullWalk) {
		if (!enabled) {
			return;
		}
		installFsTracker();
		final long now = System.currentTimeMillis();
		lastFlushMs = now;
		final int seenMutation = mutationCounter;
		final boolean safetyDue = lastFullWalkMs == 0L || now < lastFullWalkMs
				|| (now - lastFullWalkMs >= SAFETY_FULL_WALK_MS);
		final boolean doFullWalk = forceFullWalk || needsFullWalk || safetyDue
				|| !(fs() instanceof TrackingVirtualFileSystem);

		List<String> changed = new ArrayList<>();
		List<String> gone = new ArrayList<>();
		Map<String, long[]> current = null;
		Map<String, long[]> fastMeta = null;

		if (doFullWalk) {
			current = new HashMap<>();
			for (String root : roots) {
				walk(root, current);
			}
			diff(snapshot, current, changed, gone);
			addTrackedDirtyChanges(current, changed);
			if (!evictedRegionWorlds.isEmpty() && !gone.isEmpty()) {
				gone.removeIf(WebSaves::isEvictedRegionPath);
			}
			lastFullWalkMs = now;
			needsFullWalk = false;
		} else {
			if (dirtyPieces.isEmpty() && fullDirtyPaths.isEmpty()) {
				lastFlushedMutation = seenMutation;
				return;
			}
			fastMeta = new HashMap<>();
			collectDirtyFastChanges(changed, gone, fastMeta);
		}

		if (changed.isEmpty() && gone.isEmpty()) {
			if (doFullWalk) {
				snapshot.clear();
				snapshot.putAll(current);
			}
			lastFlushedMutation = seenMutation;
			return;
		}
		final List<String> batchChanged = new ArrayList<>(changed);
		final List<String> batchGone = new ArrayList<>(gone);
		final Map<String, long[]> prevGoneSnapshot = new HashMap<>();
		final Map<String, Integer> prevGonePieces = new HashMap<>();
		for (String path : gone) {
			long[] prevMeta = snapshot.get(path);
			if (prevMeta != null) {
				prevGoneSnapshot.put(path, prevMeta);
			}
			int[] was = pieceHashes.get(path);
			Integer restored = restoredPieces.get(path);
			int count = Math.max(was == null ? 0 : was.length / 2, restored == null ? 0 : restored);
			if (count > 0) {
				prevGonePieces.put(path, count);
			}
		}
		if (!beginTx(
				WebSaves::onTxComplete,
				() -> onTxFailed(batchChanged, batchGone, prevGoneSnapshot, prevGonePieces))) {
			return;
		}
		activeTxCount++;
		List<String> unread = null;
		try {
			for (String path : changed) {
				if (!mirror(path)) {
					if (unread == null) {
						unread = new ArrayList<>();
					}
					unread.add(path);
				}
			}
			for (String path : gone) {
				forget(path);
			}
		} finally {
			endTx();
		}
		if (doFullWalk) {
			if (unread != null) {
				for (String path : unread) {
					current.remove(path);
				}
			}
			snapshot.clear();
			snapshot.putAll(current);
		} else {
			for (String path : changed) {
				long[] meta = fastMeta.get(path);
				if (meta != null) {
					snapshot.put(path, meta);
				}
			}
			for (String path : gone) {
				snapshot.remove(path);
			}
			if (unread != null) {
				for (String path : unread) {
					snapshot.remove(path);
				}
			}
		}
		if (unread != null) {
			for (String path : unread) {
				pieceHashes.remove(path);
				mirroredSizes.remove(path);
				fullDirtyPaths.add(path);
				dirtyPieces.remove(path);
			}
			mutationCounter++;
		} else {
			lastFlushedMutation = seenMutation;
		}
	}

	private static void collectDirtyFastChanges(
			final List<String> changed,
			final List<String> gone,
			final Map<String, long[]> fastMeta) {
		Set<String> candidates = new HashSet<>(dirtyPieces.size() + fullDirtyPaths.size());
		candidates.addAll(dirtyPieces.keySet());
		candidates.addAll(fullDirtyPaths);
		VirtualFileSystem vfs = fs();
		for (String path : candidates) {
			if (!mirrored(path)) {
				dirtyPieces.remove(path);
				fullDirtyPaths.remove(path);
				continue;
			}
			VirtualFile f = vfs.getFile(path);
			if (f != null && f.isFile()) {
				changed.add(path);
				fastMeta.put(path, new long[]{f.length(), f.lastModified()});
			} else if (!isEvictedRegionPath(path)
					&& (snapshot.containsKey(path) || pieceHashes.containsKey(path) || restoredPieces.containsKey(path))) {
				gone.add(path);
			} else {
				dirtyPieces.remove(path);
				fullDirtyPaths.remove(path);
			}
		}
	}

	private static void onTxComplete() {
		if (activeTxCount > 0) {
			activeTxCount--;
		}
		if (activeTxCount == 0) {
			notifyTxIdle();
		}
	}

	private static void onTxFailed(
			final List<String> batchChanged,
			final List<String> batchGone,
			final Map<String, long[]> prevGoneSnapshot,
			final Map<String, Integer> prevGonePieces) {
		if (activeTxCount > 0) {
			activeTxCount--;
		}
		txFailCount++;
		needsFullWalk = true;
		mutationCounter++;
		for (String path : batchChanged) {
			snapshot.remove(path);
			pieceHashes.remove(path);
			mirroredSizes.remove(path);
			fullDirtyPaths.add(path);
			dirtyPieces.remove(path);
		}
		for (String path : batchGone) {
			if (!snapshot.containsKey(path)) {
				long[] prevMeta = prevGoneSnapshot.get(path);
				snapshot.put(path, prevMeta != null ? prevMeta : new long[]{-1L, -1L});
			}
			Integer count = prevGonePieces.get(path);
			if (count != null && count > 0) {
				Integer existing = restoredPieces.get(path);
				if (existing == null || existing < count) {
					restoredPieces.put(path, count);
				}
			}
		}
		if (activeTxCount == 0) {
			notifyTxIdle();
		}
	}

	private static void notifyTxIdle() {
		if (txIdleListeners.isEmpty()) {
			return;
		}
		List<Runnable> copy = new ArrayList<>(txIdleListeners);
		txIdleListeners.clear();
		for (Runnable r : copy) {
			try {
				r.run();
			} catch (Throwable e) {
				System.out.println("[26.3-web] tx idle listener failed: " + e);
			}
		}
	}

	public static boolean hasPendingWrites() {
		return activeTxCount > 0 || !dirtyPieces.isEmpty() || !fullDirtyPaths.isEmpty();
	}

	/**
	 * Safely evicts region/entities/poi files of {@code worldId} from in-memory VFS ONLY when IndexedDB is enabled,
	 * no write transaction is in flight, and all region files for that world are cleanly persisted.
	 * Metadata files ({@code level.dat}, {@code icon.png}, {@code webcraft-world-mods.json}, {@code data/...}) stay in RAM.
	 */
	public static boolean evictWorldRegionFiles(final String worldId) {
		if (!enabled || !isPlainWorldId(worldId) || activeTxCount > 0) {
			return false;
		}
		if (restoringWorlds.containsKey(worldId)) {
			return false;
		}
		if (hasDirtyForWorld(worldId)) {
			return false;
		}
		String worldDir = SAVES + "/" + worldId;
		Map<String, long[]> regionFiles = new HashMap<>();
		walkWorldRegions(worldDir, worldId, regionFiles);
		for (Map.Entry<String, long[]> entry : regionFiles.entrySet()) {
			long[] snap = snapshot.get(entry.getKey());
			long[] cur = entry.getValue();
			if (snap == null || snap[0] != cur[0] || snap[1] != cur[1]) {
				return false;
			}
		}
		if (regionFiles.isEmpty()) {
			return true;
		}
		evictedRegionWorlds.add(worldId);
		boolean prevEvicting = evictingFromVfs;
		evictingFromVfs = true;
		long freedBytes = 0L;
		try {
			VirtualFileSystem vfs = fs();
			for (Map.Entry<String, long[]> entry : regionFiles.entrySet()) {
				String path = entry.getKey();
				VirtualFile file = vfs.getFile(path);
				if (file != null && file.isFile() && file.delete()) {
					freedBytes += entry.getValue()[0];
					snapshot.remove(path);
					pieceHashes.remove(path);
					mirroredSizes.remove(path);
					restoredPieces.remove(path);
					dirtyPieces.remove(path);
					fullDirtyPaths.remove(path);
				}
			}
		} finally {
			evictingFromVfs = prevEvicting;
		}
		if (freedBytes > 0L) {
			System.out.println("[26.3-web] evicted " + regionFiles.size() + " region file(s) for " + worldId
				+ " (" + (freedBytes / 1024L) + " KiB freed from VFS RAM)");
		}
		return true;
	}

	/**
	 * Flushes all pending changes to IndexedDB, waits for the IndexedDB transaction to commit cleanly, and then evicts
	 * {@code worldId}'s region/entities/poi files from VFS RAM. Cancels automatically if the world is reopened or if
	 * the IndexedDB transaction fails.
	 */
	public static void flushAndEvictWorldRegionFiles(final String worldId, final Runnable onDone) {
		if (!enabled || !isPlainWorldId(worldId)) {
			if (onDone != null) {
				onDone.run();
			}
			return;
		}
		final int expectedEpoch = bumpWorldEpoch(worldId);
		final int failBefore = txFailCount;
		flushNow();
		Runnable tryEvict = () -> {
			if (txFailCount == failBefore && epochOf(worldId) == expectedEpoch && activeTxCount == 0) {
				evictWorldRegionFiles(worldId);
			}
			if (onDone != null) {
				onDone.run();
			}
		};
		if (activeTxCount == 0) {
			tryEvict.run();
		} else {
			txIdleListeners.add(tryEvict);
		}
	}

	/**
	 * Ensures {@code worldId}'s region/entities/poi files are present in VFS RAM before opening or exporting the world.
	 * Runs {@code onReady} immediately and synchronously if the world is already resident.
	 */
	public static void ensureWorldRestored(final String worldId, final Runnable onReady) {
		if (isPlainWorldId(worldId)) {
			bumpWorldEpoch(worldId);
		}
		if (!isPlainWorldId(worldId) || !evictedRegionWorlds.contains(worldId)) {
			if (onReady != null) {
				onReady.run();
			}
			return;
		}
		if (!enabled) {
			evictedRegionWorlds.remove(worldId);
			if (onReady != null) {
				onReady.run();
			}
			return;
		}
		List<Runnable> existing = restoringWorlds.get(worldId);
		if (existing != null) {
			if (onReady != null) {
				existing.add(onReady);
			}
			return;
		}
		List<Runnable> waiters = new ArrayList<>();
		if (onReady != null) {
			waiters.add(onReady);
		}
		restoringWorlds.put(worldId, waiters);
		final long start = System.currentTimeMillis();
		final RestoreSession session = new RestoreSession(true, true, worldId);
		restoreWorldPrefix(SAVES + "/" + worldId, session::accept, ok -> {
			if (ok) {
				session.finishActive();
				evictedRegionWorlds.remove(worldId);
				System.out.println("[26.3-web] restored " + session.entriesRestored + " region entries for "
					+ worldId + " in " + (System.currentTimeMillis() - start) + "ms");
			} else {
				session.abort();
				System.out.println("[26.3-web] could not restore region entries for " + worldId);
			}
			List<Runnable> callbacks = restoringWorlds.remove(worldId);
			if (callbacks != null) {
				for (Runnable cb : callbacks) {
					cb.run();
				}
			}
		});
	}

	/**
	 * Clears eviction state for {@code worldId} and deletes any evicted region keys for that world from IndexedDB.
	 * Call when permanently deleting a world or creating a fresh world in a previously used folder.
	 */
	public static void purgeEvictedWorld(final String worldId) {
		if (!isPlainWorldId(worldId)) {
			return;
		}
		bumpWorldEpoch(worldId);
		if (evictedRegionWorlds.remove(worldId) && enabled) {
			deleteWorldRegionsFromDb(SAVES + "/" + worldId);
		}
	}

	private static boolean isPlainWorldId(final String worldId) {
		return worldId != null && !worldId.isEmpty() && !worldId.equals(".") && !worldId.equals("..")
				&& worldId.indexOf('/') < 0 && worldId.indexOf('\\') < 0;
	}

	private static int epochOf(final String worldId) {
		Integer e = worldEvictEpoch.get(worldId);
		return e == null ? 0 : e;
	}

	private static int bumpWorldEpoch(final String worldId) {
		int next = epochOf(worldId) + 1;
		worldEvictEpoch.put(worldId, next);
		return next;
	}

	private static boolean hasDirtyForWorld(final String worldId) {
		String prefix = SAVES + "/" + worldId + "/";
		for (String p : dirtyPieces.keySet()) {
			if (p.startsWith(prefix)) {
				return true;
			}
		}
		for (String p : fullDirtyPaths) {
			if (p.startsWith(prefix)) {
				return true;
			}
		}
		return false;
	}

	private static void walkWorldRegions(final String path, final String worldId, final Map<String, long[]> out) {
		VirtualFile file = fs().getFile(path);
		if (file == null) {
			return;
		}
		if (file.isFile()) {
			if (isWorldRegionPath(path, worldId)) {
				out.put(path, new long[]{file.length(), file.lastModified()});
			}
			return;
		}
		if (!file.isDirectory()) {
			return;
		}
		String[] names = file.listFiles();
		if (names == null) {
			return;
		}
		for (String name : names) {
			walkWorldRegions(path + "/" + name, worldId, out);
		}
	}

	static String worldIdOf(final String path) {
		if (path == null || !path.startsWith(SAVES + "/")) {
			return null;
		}
		int start = SAVES.length() + 1;
		int slash = path.indexOf('/', start);
		if (slash <= start) {
			return null;
		}
		return path.substring(start, slash);
	}

	static boolean isWorldRegionPath(final String path, final String worldId) {
		if (path == null || worldId == null || worldId.isEmpty()) {
			return false;
		}
		String prefix = SAVES + "/" + worldId + "/";
		if (!path.startsWith(prefix)) {
			return false;
		}
		return isRegionRelativePath(path.substring(prefix.length()));
	}

	static boolean isAnyWorldRegionPath(final String path) {
		if (path == null || !path.startsWith(SAVES + "/")) {
			return false;
		}
		int start = SAVES.length() + 1;
		int slash = path.indexOf('/', start);
		if (slash <= start || slash + 1 >= path.length()) {
			return false;
		}
		return isRegionRelativePath(path.substring(slash + 1));
	}

	private static boolean isEvictedRegionPath(final String path) {
		if (evictedRegionWorlds.isEmpty() || path == null || !path.startsWith(SAVES + "/")) {
			return false;
		}
		String worldId = worldIdOf(path);
		return worldId != null && evictedRegionWorlds.contains(worldId) && isWorldRegionPath(path, worldId);
	}

	private static boolean isRegionRelativePath(final String rel) {
		if (rel.startsWith("region/") || rel.startsWith("entities/") || rel.startsWith("poi/")) {
			return true;
		}
		if (rel.startsWith("DIM-1/") || rel.startsWith("DIM1/")) {
			int slash = rel.indexOf('/');
			String sub = rel.substring(slash + 1);
			return sub.startsWith("region/") || sub.startsWith("entities/") || sub.startsWith("poi/");
		}
		if (rel.startsWith("dimensions/")) {
			return rel.indexOf("/region/") >= 0 || rel.indexOf("/entities/") >= 0 || rel.indexOf("/poi/") >= 0;
		}
		return false;
	}

	private static final class RestoreSession {
		private final boolean recordSnapshot;
		private final boolean onlyWorldRegions;
		private final String targetWorldId;
		private final Set<String> finishedPaths = new HashSet<>();
		private String activePath;
		private VirtualFileAccessor activeAccessor;
		private int activeSize;
		private int[] activeHashes;
		private BitSet activeSeen;
		private int activeSeenCount;
		private int activeMaxIndex;
		private int activeMaxEnd;
		private int activeShortCount;
		private int activeShortIndex;
		private boolean activeInvalid;
		private String lastDirPath;
		private VirtualFile lastDirFile;
		int entriesRestored;

		RestoreSession(final boolean recordSnapshot, final boolean onlyWorldRegions, final String targetWorldId) {
			this.recordSnapshot = recordSnapshot;
			this.onlyWorldRegions = onlyWorldRegions;
			this.targetWorldId = targetWorldId;
		}

		void accept(final String key, final Int8Array data, final int hintMaxPiece) {
			try {
				int index = pieceIndex(key);
				String path = index < 0 ? key : piecePath(key);
				if (path == null || !mirrored(path)) {
					return;
				}
				if (data == null) {
					if (!onlyWorldRegions && lazyRegionRestore && isAnyWorldRegionPath(path)) {
						String wid = worldIdOf(path);
						if (wid != null) {
							evictedRegionWorlds.add(wid);
						}
					}
					return;
				}
				if (onlyWorldRegions) {
					if (!isWorldRegionPath(path, targetWorldId)) {
						return;
					}
				} else if (lazyRegionRestore && isAnyWorldRegionPath(path)) {
					String wid = worldIdOf(path);
					if (wid != null) {
						evictedRegionWorlds.add(wid);
					}
					return;
				}
				byte[] bytes = data.copyToJavaArray();
				boolean prevRestoring = restoringFromStore;
				restoringFromStore = true;
				try {
					if (index < 0) {
						finishActive();
						writeFileFast(path, bytes);
						// Legacy un-pieced key: keep pieceHashes absent so first write migrates and removes legacy key.
						pieceHashes.remove(path);
						mirroredSizes.remove(path);
						if (recordSnapshot) {
							recordFileSnapshot(path);
						}
					} else {
						acceptPiece(path, index, bytes, hintMaxPiece);
					}
				} finally {
					restoringFromStore = prevRestoring;
				}
				entriesRestored++;
			} catch (Throwable e) {
				System.out.println("[26.3-web] could not restore " + key + ": " + e);
			}
		}

		private void acceptPiece(final String path, final int index, final byte[] bytes, final int hintMaxPiece)
				throws IOException {
			if (!path.equals(activePath)) {
				finishActive();
				openActive(path, index, hintMaxPiece);
			}
			int offset = index * PIECE;
			int need = offset + bytes.length;
			if (need > activeSize) {
				activeAccessor.resize(need);
				activeSize = need;
			}
			activeAccessor.seek(offset);
			activeAccessor.write(bytes, 0, bytes.length);
			if (need > activeMaxEnd) {
				activeMaxEnd = need;
			}
			if (bytes.length > PIECE) {
				activeInvalid = true;
			} else if (!activeInvalid) {
				ensureHashCapacity(index);
				if (activeSeen.get(index)) {
					activeInvalid = true;
				} else {
					activeSeen.set(index);
					activeSeenCount++;
					if (index > activeMaxIndex) {
						activeMaxIndex = index;
					}
					if (bytes.length < PIECE) {
						activeShortCount++;
						activeShortIndex = index;
					}
					hashPiece(bytes, bytes.length, activeHashes, index);
				}
			} else if (index > activeMaxIndex) {
				activeMaxIndex = index;
			}
		}

		private void openActive(final String path, final int firstIndex, final int hintMaxPiece) throws IOException {
			VirtualFileAccessor accessor = openForWriteFast(path);
			if (accessor.size() > 0) {
				accessor.resize(0);
			}
			activePath = path;
			activeAccessor = accessor;
			activeSize = 0;
			activeMaxIndex = -1;
			activeMaxEnd = 0;
			activeSeenCount = 0;
			activeShortCount = 0;
			activeShortIndex = -1;
			activeInvalid = finishedPaths.contains(path);
			pieceHashes.remove(path);
			mirroredSizes.remove(path);
			int capPieces = Math.max(firstIndex + 1, hintMaxPiece >= 0 ? hintMaxPiece + 1 : 1);
			activeHashes = new int[capPieces * 2];
			activeSeen = new BitSet(capPieces);
			// Pre-size once when >= 3 pieces (hintMaxPiece >= 2): InMemoryVirtualFile grows by 3/2,
			// so resize(hintMaxPiece * PIECE) allocates >= (hintMaxPiece + 1) * PIECE in one shot.
			if (hintMaxPiece >= 2 && hintMaxPiece <= (Integer.MAX_VALUE / PIECE) - 1) {
				int preSize = hintMaxPiece * PIECE;
				activeAccessor.resize(preSize);
				activeSize = preSize;
			}
		}

		private void ensureHashCapacity(final int index) {
			int need = (index + 1) * 2;
			if (activeHashes.length < need) {
				int cap = Math.max(need, activeHashes.length * 2);
				activeHashes = Arrays.copyOf(activeHashes, cap);
			}
		}

		void finishActive() {
			if (activeAccessor == null) {
				return;
			}
			boolean prevRestoring = restoringFromStore;
			restoringFromStore = true;
			try {
				if (activeSize > activeMaxEnd) {
					try {
						activeAccessor.resize(activeMaxEnd);
					} catch (IOException ignored) {
					}
				}
				close(activeAccessor);
				if (activeMaxIndex >= 0) {
					int expectedPieces = pieceCount(activeMaxEnd);
					boolean valid = !activeInvalid
							&& activeSeenCount == expectedPieces
							&& activeMaxIndex == expectedPieces - 1
							&& (activeShortCount == 0
								|| (activeShortCount == 1 && activeShortIndex == expectedPieces - 1));
					if (valid) {
						int needInts = expectedPieces * 2;
						int[] finalHashes = activeHashes.length == needInts
								? activeHashes : Arrays.copyOf(activeHashes, needInts);
						pieceHashes.put(activePath, finalHashes);
						mirroredSizes.put(activePath, activeMaxEnd);
					} else {
						pieceHashes.remove(activePath);
						mirroredSizes.remove(activePath);
					}
					Integer seen = restoredPieces.get(activePath);
					if (seen == null || seen <= activeMaxIndex) {
						restoredPieces.put(activePath, activeMaxIndex + 1);
					}
					finishedPaths.add(activePath);
				}
				if (recordSnapshot) {
					recordFileSnapshot(activePath);
				}
			} finally {
				restoringFromStore = prevRestoring;
				activePath = null;
				activeAccessor = null;
				activeSize = 0;
				activeHashes = null;
				activeSeen = null;
			}
		}

		void abort() {
			if (activeAccessor != null) {
				close(activeAccessor);
				activeAccessor = null;
			}
			activePath = null;
			activeSize = 0;
			activeHashes = null;
			activeSeen = null;
		}

		private void writeFileFast(final String path, final byte[] bytes) throws IOException {
			VirtualFileAccessor accessor = openForWriteFast(path);
			try {
				if (accessor.size() > 0) {
					accessor.resize(0);
				}
				accessor.seek(0);
				accessor.write(bytes, 0, bytes.length);
			} finally {
				close(accessor);
			}
		}

		private VirtualFileAccessor openForWriteFast(final String path) throws IOException {
			int slash = path.lastIndexOf('/');
			String dirPath = slash <= 0 ? "/" : path.substring(0, slash);
			VirtualFile dir;
			if (dirPath.equals(lastDirPath) && lastDirFile != null) {
				dir = lastDirFile;
			} else {
				dir = mkdirs(dirPath);
				lastDirPath = dirPath;
				lastDirFile = dir;
			}
			VirtualFile file = fs().getFile(path);
			if (!file.isFile()) {
				dir.createFile(path.substring(slash + 1));
				file = fs().getFile(path);
			}
			VirtualFileAccessor accessor = file.createAccessor(false, true, true);
			if (accessor == null) {
				throw new IOException("cannot open " + path);
			}
			return accessor;
		}

		private void recordFileSnapshot(final String path) {
			VirtualFile f = fs().getFile(path);
			if (f != null && f.isFile()) {
				snapshot.put(path, new long[]{f.length(), f.lastModified()});
			}
		}
	}

	private static final byte[] pieceBuffer = new byte[PIECE];

	private static boolean mirror(final String path) {
		return mirror(path, IDB_SINK);
	}

	static boolean mirror(final String path, final PieceSink sink) {
		VirtualFileAccessor accessor = fs().getFile(path).createAccessor(true, false, false);
		if (accessor == null) {
			return false;
		}
		try {
			int size;
			try {
				size = accessor.size();
			} catch (IOException e) {
				return false;
			}
			int pieces = pieceCount(size);
			int[] was = pieceHashes.get(path);
			if (was == null) {
				sink.remove(path);
			}
			int prevPieces = was == null ? 0 : was.length / 2;
			Integer prevSize = mirroredSizes.get(path);
			boolean shrank = prevSize != null && size < prevSize;
			BitSet dirty = dirtyPieces.get(path);
			boolean incremental = (fs() instanceof TrackingVirtualFileSystem)
					&& !shrank
					&& !fullDirtyPaths.contains(path)
					&& was != null
					&& prevPieces > 0
					&& pieces >= prevPieces
					&& dirty != null
					&& !dirty.isEmpty();

			int[] now = new int[pieces * 2];
			if (incremental) {
				System.arraycopy(was, 0, now, 0, prevPieces * 2);
				for (int i = dirty.nextSetBit(0); i >= 0 && i < pieces; i = dirty.nextSetBit(i + 1)) {
					if (!mirrorPiece(accessor, path, size, i, was, now, sink)) {
						return false;
					}
				}
				for (int i = prevPieces; i < pieces; i++) {
					if (!dirty.get(i)) {
						if (!mirrorPiece(accessor, path, size, i, was, now, sink)) {
							return false;
						}
					}
				}
			} else {
				for (int i = 0; i < pieces; i++) {
					if (!mirrorPiece(accessor, path, size, i, was, now, sink)) {
						return false;
					}
				}
			}
			Integer restored = restoredPieces.remove(path);
			int had = Math.max(prevPieces, restored == null ? 0 : restored);
			for (int i = pieces; i < had; i++) {
				sink.remove(pieceKey(path, i));
			}
			pieceHashes.put(path, now);
			mirroredSizes.put(path, size);
			dirtyPieces.remove(path);
			fullDirtyPaths.remove(path);
			return true;
		} finally {
			close(accessor);
		}
	}

	private static boolean mirrorPiece(
			final VirtualFileAccessor accessor,
			final String path,
			final int size,
			final int i,
			final int[] was,
			final int[] now,
			final PieceSink sink) {
		int len = Math.min(PIECE, Math.max(0, size - i * PIECE));
		if (!readInto(accessor, i * PIECE, len)) {
			return false;
		}
		hashPiece(pieceBuffer, len, now, i);
		if (pieceChanged(was, now, i)) {
			sink.put(pieceKey(path, i), pieceBuffer, len);
		}
		return true;
	}

	private static boolean readInto(final VirtualFileAccessor accessor, final int offset, final int len) {
		try {
			accessor.seek(offset);
			int at = 0;
			while (at < len) {
				int n = accessor.read(pieceBuffer, at, len - at);
				if (n <= 0) {
					return false;
				}
				at += n;
			}
			return true;
		} catch (IOException e) {
			return false;
		}
	}

	private static void forget(final String path) {
		forget(path, IDB_SINK);
	}

	static void forget(final String path, final PieceSink sink) {
		sink.remove(path);
		int[] was = pieceHashes.remove(path);
		mirroredSizes.remove(path);
		dirtyPieces.remove(path);
		fullDirtyPaths.remove(path);
		Integer restored = restoredPieces.remove(path);
		int pieces = Math.max(was == null ? 0 : was.length / 2, restored == null ? 0 : restored);
		for (int i = 0; i < pieces; i++) {
			sink.remove(pieceKey(path, i));
		}
	}

	static String pieceKey(final String path, final int index) {
		return new StringBuilder().append('\u0001').append(path).append('\u0001')
				.append(index).toString();
	}

	static String piecePath(final String key) {
		if (key.isEmpty() || key.charAt(0) != '\u0001') {
			return null;
		}
		int split = key.lastIndexOf('\u0001');
		return split <= 1 ? null : key.substring(1, split);
	}

	static int pieceIndex(final String key) {
		if (key.isEmpty() || key.charAt(0) != '\u0001') {
			return -1;
		}
		int split = key.lastIndexOf('\u0001');
		if (split <= 1 || split + 1 >= key.length()) {
			return -1;
		}
		int out = 0;
		for (int i = split + 1; i < key.length(); i++) {
			char c = key.charAt(i);
			if (c < '0' || c > '9') {
				return -1;
			}
			out = out * 10 + (c - '0');
		}
		return out;
	}

	static int pieceCount(final int size) {
		return Math.max(1, (size + PIECE - 1) / PIECE);
	}

	static void hashPiece(final byte[] buf, final int len, final int[] out, final int index) {
		int h1 = 0x811c9dc5 ^ len;
		int h2 = 0x01000193 + len * 0x9e3779b1;
		int at = 0;
		int limit8 = len & ~7;
		while (at < limit8) {
			int w0 = (buf[at] & 0xFF)
				| ((buf[at + 1] & 0xFF) << 8)
				| ((buf[at + 2] & 0xFF) << 16)
				| ((buf[at + 3] & 0xFF) << 24);
			int w1 = (buf[at + 4] & 0xFF)
				| ((buf[at + 5] & 0xFF) << 8)
				| ((buf[at + 6] & 0xFF) << 16)
				| ((buf[at + 7] & 0xFF) << 24);
			h1 = Integer.rotateLeft(h1 ^ (w0 * 0x85ebca6b), 13) * 0xc2b2ae35 + 0xe6546b64;
			h2 = Integer.rotateLeft(h2 ^ (w1 * 0xc2b2ae35), 15) * 0x85ebca6b + 0x27d4eb2f;
			h1 += h2;
			h2 ^= h1 >>> 11;
			at += 8;
		}
		if (at + 4 <= len) {
			int w = (buf[at] & 0xFF)
				| ((buf[at + 1] & 0xFF) << 8)
				| ((buf[at + 2] & 0xFF) << 16)
				| ((buf[at + 3] & 0xFF) << 24);
			h1 = Integer.rotateLeft(h1 ^ (w * 0x85ebca6b), 13) * 0xc2b2ae35;
			h2 = Integer.rotateLeft(h2 ^ (w * 0xc2b2ae35), 15) * 0x85ebca6b;
			at += 4;
		}
		while (at < len) {
			int b = buf[at++] & 0xFF;
			h1 = (h1 ^ b) * 0x01000193;
			h2 = (h2 + b) * 0x85ebca6b ^ (h2 >>> 15);
		}
		h1 ^= h1 >>> 16;
		h1 *= 0x85ebca6b;
		h1 ^= h1 >>> 13;
		h1 *= 0xc2b2ae35;
		h1 ^= h1 >>> 16;
		h2 ^= h2 >>> 16;
		h2 *= 0xc2b2ae35;
		h2 ^= h2 >>> 13;
		h2 *= 0x85ebca6b;
		h2 ^= h2 >>> 16;
		out[index * 2] = h1 ^ (h2 >>> 1);
		out[index * 2 + 1] = h2 ^ (h1 >>> 1);
	}

	static void installFsTracker() {
		VirtualFileSystem current = VirtualFileSystemProvider.getInstance();
		if (current != null && !(current instanceof TrackingVirtualFileSystem)) {
			VirtualFileSystemProvider.setInstance(new TrackingVirtualFileSystem(current));
		}
	}

	public static void markDirtyRange(final String path, final int offset, final int length) {
		if (path == null || length <= 0) {
			return;
		}
		int start = Math.max(0, offset);
		markDirtyBounds(path, start, (long) start + (long) length);
	}

	private static void markDirtyBounds(final String path, final int startOffset, final long endOffsetExclusive) {
		if (path == null || endOffsetExclusive <= startOffset) {
			return;
		}
		String norm = normalizePath(path);
		if (!mirrored(norm)) {
			return;
		}
		mutationCounter++;
		if (fullDirtyPaths.contains(norm)) {
			return;
		}
		int firstPiece = startOffset / PIECE;
		int lastPiece = (int) ((endOffsetExclusive - 1L) / PIECE);
		BitSet bits = dirtyPieces.get(norm);
		if (bits == null) {
			bits = new BitSet(lastPiece + 1);
			dirtyPieces.put(norm, bits);
		}
		bits.set(firstPiece, lastPiece + 1);
	}

	public static void markFullDirty(final String path) {
		if (path == null) {
			return;
		}
		String norm = normalizePath(path);
		if (!mirrored(norm)) {
			return;
		}
		mutationCounter++;
		fullDirtyPaths.add(norm);
		dirtyPieces.remove(norm);
	}

	static void markAllFullDirty() {
		mutationCounter++;
		needsFullWalk = true;
		fullDirtyPaths.addAll(dirtyPieces.keySet());
		dirtyPieces.clear();
		fullDirtyPaths.addAll(pieceHashes.keySet());
	}

	static void resetTrackingForTest() {
		snapshot.clear();
		pieceHashes.clear();
		mirroredSizes.clear();
		dirtyPieces.clear();
		fullDirtyPaths.clear();
		restoredPieces.clear();
		mutationCounter = 0;
		lastFlushedMutation = -1;
		lastFlushMs = 0L;
		lastFullWalkMs = 0L;
		needsFullWalk = false;
		serverRoot = false;
		activeTxCount = 0;
		txFailCount = 0;
		txIdleListeners.clear();
		lazyRegionRestore = false;
		restoringFromStore = false;
		evictingFromVfs = false;
		evictedRegionWorlds.clear();
		worldEvictEpoch.clear();
		restoringWorlds.clear();
		restoreState = 0;
		pendingRestoreNext = null;
	}

	private static void addTrackedDirtyChanges(final Map<String, long[]> current, final List<String> changed) {
		if (dirtyPieces.isEmpty() && fullDirtyPaths.isEmpty()) {
			return;
		}
		Set<String> already = changed.size() > 8 ? new HashSet<>(changed) : null;
		List<String> stale = null;
		for (String path : dirtyPieces.keySet()) {
			if (current.containsKey(path)) {
				if (already != null ? already.add(path) : !changed.contains(path)) {
					changed.add(path);
				}
			} else if (mirrored(path) && !snapshot.containsKey(path)) {
				if (stale == null) {
					stale = new ArrayList<>();
				}
				stale.add(path);
			}
		}
		if (stale != null) {
			for (String path : stale) {
				dirtyPieces.remove(path);
			}
			stale.clear();
		}
		for (String path : fullDirtyPaths) {
			if (current.containsKey(path)) {
				if (already != null ? already.add(path) : !changed.contains(path)) {
					changed.add(path);
				}
			} else if (mirrored(path) && !snapshot.containsKey(path)) {
				if (stale == null) {
					stale = new ArrayList<>();
				}
				stale.add(path);
			}
		}
		if (stale != null) {
			for (String path : stale) {
				fullDirtyPaths.remove(path);
			}
		}
	}

	static boolean isCandidateRoot(final String path) {
		for (String root : ROOTS) {
			if (path.startsWith(root + "/")) {
				return true;
			}
		}
		return false;
	}

	static String normalizePath(final String path) {
		if (path == null || path.isEmpty()) {
			return "/";
		}
		int len = path.length();
		if (path.charAt(0) == '/' && (len == 1 || path.charAt(len - 1) != '/') && path.indexOf("//") < 0) {
			return path;
		}
		StringBuilder sb = new StringBuilder(len + 1);
		sb.append('/');
		boolean prevSlash = true;
		for (int i = 0; i < len; i++) {
			char c = path.charAt(i);
			if (c == '/') {
				if (!prevSlash) {
					sb.append('/');
					prevSlash = true;
				}
			} else {
				sb.append(c);
				prevSlash = false;
			}
		}
		int outLen = sb.length();
		if (outLen > 1 && sb.charAt(outLen - 1) == '/') {
			sb.setLength(outLen - 1);
		}
		return sb.toString();
	}

	private static String childPath(final String dir, final String name) {
		if (name == null || name.isEmpty()) {
			return dir;
		}
		return dir.equals("/") ? "/" + name : dir + "/" + name;
	}

	private static final class TrackingVirtualFileSystem implements VirtualFileSystem {
		private final VirtualFileSystem delegate;

		TrackingVirtualFileSystem(final VirtualFileSystem delegate) {
			this.delegate = delegate;
		}

		@Override
		public String getUserDir() {
			return this.delegate.getUserDir();
		}

		@Override
		public VirtualFile getFile(final String path) {
			VirtualFile inner = this.delegate.getFile(path);
			return inner == null ? null : new TrackingVirtualFile(inner, normalizePath(path));
		}

		@Override
		public boolean isWindows() {
			return this.delegate.isWindows();
		}

		@Override
		public String canonicalize(final String path) {
			return this.delegate.canonicalize(path);
		}
	}

	private static final class TrackingVirtualFile implements VirtualFile {
		final VirtualFile delegate;
		final String path;

		TrackingVirtualFile(final VirtualFile delegate, final String path) {
			this.delegate = delegate;
			this.path = path;
		}

		@Override
		public String getName() {
			return this.delegate.getName();
		}

		@Override
		public boolean isDirectory() {
			return this.delegate.isDirectory();
		}

		@Override
		public boolean isFile() {
			return this.delegate.isFile();
		}

		@Override
		public String[] listFiles() {
			return this.delegate.listFiles();
		}

		@Override
		public VirtualFileAccessor createAccessor(final boolean readable, final boolean writable, final boolean append) {
			boolean track = writable && !restoringFromStore && isCandidateRoot(this.path);
			int prevLen = track ? this.delegate.length() : -1;
			VirtualFileAccessor inner = this.delegate.createAccessor(readable, writable, append);
			if (inner == null || !writable || !isCandidateRoot(this.path)) {
				return inner;
			}
			// Only mark dirty on open when the underlying VFS actually truncated the file
			// (e.g. FileOutputStream(file, false) via InMemoryVirtualFile). Random-access opens
			// rely on TrackingVirtualFileAccessor.write()/resize() for piece-level dirty tracking.
			if (prevLen >= 0) {
				int afterLen = this.delegate.length();
				if (afterLen < prevLen) {
					if (afterLen <= 0) {
						markFullDirty(this.path);
					} else {
						markDirtyBounds(this.path, Math.max(0, afterLen - 1), (long) prevLen);
					}
				}
			}
			return new TrackingVirtualFileAccessor(inner, this.path);
		}

		@Override
		public boolean createFile(final String name) throws IOException {
			boolean created = this.delegate.createFile(name);
			if (created && !restoringFromStore) {
				markFullDirty(childPath(this.path, name));
			}
			return created;
		}

		@Override
		public boolean createDirectory(final String name) {
			return this.delegate.createDirectory(name);
		}

		@Override
		public boolean delete() {
			boolean wasDir = !evictingFromVfs && !restoringFromStore && this.delegate.isDirectory();
			boolean deleted = this.delegate.delete();
			if (deleted && !evictingFromVfs && !restoringFromStore) {
				if (wasDir) {
					markAllFullDirty();
				} else {
					markFullDirty(this.path);
				}
			}
			return deleted;
		}

		@Override
		public boolean adopt(final VirtualFile file, final String newName) {
			VirtualFile raw = file instanceof TrackingVirtualFile ? ((TrackingVirtualFile) file).delegate : file;
			boolean isDir = raw != null && raw.isDirectory();
			boolean adopted = this.delegate.adopt(raw, newName);
			if (adopted) {
				if (isDir) {
					markAllFullDirty();
				} else {
					markFullDirty(childPath(this.path, newName));
					if (file instanceof TrackingVirtualFile) {
						markFullDirty(((TrackingVirtualFile) file).path);
					} else {
						needsFullWalk = true;
					}
				}
			}
			return adopted;
		}

		@Override
		public boolean canRead() {
			return this.delegate.canRead();
		}

		@Override
		public boolean canWrite() {
			return this.delegate.canWrite();
		}

		@Override
		public long lastModified() {
			return this.delegate.lastModified();
		}

		@Override
		public boolean setLastModified(final long time) {
			return this.delegate.setLastModified(time);
		}

		@Override
		public boolean setReadOnly(final boolean readOnly) {
			return this.delegate.setReadOnly(readOnly);
		}

		@Override
		public int length() {
			return this.delegate.length();
		}
	}

	private static final class TrackingVirtualFileAccessor implements VirtualFileAccessor {
		private final VirtualFileAccessor delegate;
		private final String path;

		TrackingVirtualFileAccessor(final VirtualFileAccessor delegate, final String path) {
			this.delegate = delegate;
			this.path = path;
		}

		@Override
		public int read(final byte[] buffer, final int offset, final int length) throws IOException {
			return this.delegate.read(buffer, offset, length);
		}

		@Override
		public void write(final byte[] buffer, final int offset, final int length) throws IOException {
			int start = this.delegate.tell();
			int prevSize = this.delegate.size();
			this.delegate.write(buffer, offset, length);
			if (restoringFromStore) {
				return;
			}
			if (length > 0) {
				int rangeStart = Math.max(0, Math.min(start, prevSize));
				long rangeEnd = (long) start + (long) length;
				markDirtyBounds(this.path, rangeStart, rangeEnd);
			} else if (start > prevSize) {
				markDirtyBounds(this.path, Math.max(0, prevSize), (long) start);
			}
		}

		@Override
		public int tell() throws IOException {
			return this.delegate.tell();
		}

		@Override
		public void seek(final int pos) throws IOException {
			this.delegate.seek(pos);
		}

		@Override
		public void skip(final int amount) throws IOException {
			this.delegate.skip(amount);
		}

		@Override
		public int size() throws IOException {
			return this.delegate.size();
		}

		@Override
		public void resize(final int size) throws IOException {
			int prevSize = this.delegate.size();
			this.delegate.resize(size);
			if (restoringFromStore) {
				return;
			}
			if (size < prevSize) {
				if (size <= 0) {
					markFullDirty(this.path);
				} else {
					markDirtyBounds(this.path, Math.max(0, size - 1), (long) prevSize);
				}
			} else if (size > prevSize) {
				markDirtyBounds(this.path, Math.max(0, prevSize), (long) size);
			}
		}

		@Override
		public void close() throws IOException {
			this.delegate.close();
		}

		@Override
		public void flush() throws IOException {
			this.delegate.flush();
		}
	}

	static boolean pieceChanged(final int[] was, final int[] now, final int i) {
		if (was == null || i * 2 + 1 >= was.length) {
			return true;
		}
		return was[i * 2] != now[i * 2] || was[i * 2 + 1] != now[i * 2 + 1];
	}

	static void diff(final Map<String, long[]> was, final Map<String, long[]> now,
			final List<String> changed, final List<String> gone) {
		for (Map.Entry<String, long[]> entry : now.entrySet()) {
			long[] before = was.get(entry.getKey());
			long[] after = entry.getValue();
			if (before == null || before[0] != after[0] || before[1] != after[1]) {
				changed.add(entry.getKey());
			}
		}
		for (String path : was.keySet()) {
			if (!now.containsKey(path)) {
				gone.add(path);
			}
		}
	}

	private static void takeSnapshot() {
		snapshot.clear();
		dirtyPieces.clear();
		fullDirtyPaths.clear();
		for (String root : roots) {
			walk(root, snapshot);
		}
		long now = System.currentTimeMillis();
		lastFlushMs = now;
		lastFullWalkMs = now;
		needsFullWalk = false;
		lastFlushedMutation = mutationCounter;
	}

	static void walk(final String path, final Map<String, long[]> out) {
		VirtualFile file = fs().getFile(path);
		if (file.isFile()) {
			out.put(path, new long[]{file.length(), file.lastModified()});
			return;
		}
		if (!file.isDirectory()) {
			return;
		}
		String[] names = file.listFiles();
		if (names == null) {
			return;
		}
		for (String name : names) {
			walk(path + "/" + name, out);
		}
	}

	private static VirtualFileSystem fs() {
		return VirtualFileSystemProvider.getInstance();
	}

	public static byte[] readFile(final String path) {
		VirtualFile file = fs().getFile(path);
		VirtualFileAccessor accessor = file.createAccessor(true, false, false);
		if (accessor == null) {
			return null;
		}
		try {
			byte[] out = new byte[accessor.size()];
			int off = 0;
			while (off < out.length) {
				int n = accessor.read(out, off, out.length - off);
				if (n <= 0) {
					break;
				}
				off += n;
			}
			return out;
		} catch (IOException e) {
			return null;
		} finally {
			close(accessor);
		}
	}

	public static void writeFile(final String path, final byte[] bytes) throws IOException {
		VirtualFileAccessor accessor = openForWrite(path);
		try {
			accessor.resize(0);
			accessor.seek(0);
			accessor.write(bytes, 0, bytes.length);
		} finally {
			close(accessor);
		}
	}

	public static void trimFiles(final String path, final int maxFiles) {
		VirtualFile directory = fs().getFile(path);
		String[] names = directory.listFiles();
		if (names == null) {
			return;
		}
		List<VirtualFile> files = new ArrayList<>();
		for (String name : names) {
			VirtualFile file = fs().getFile(path + "/" + name);
			if (file.isFile()) {
				files.add(file);
			}
		}
		files.sort((a, b) -> Long.compare(b.lastModified(), a.lastModified()));
		for (int i = Math.max(0, maxFiles); i < files.size(); i++) {
			files.get(i).delete();
		}
	}

	static void writePiece(final String path, final int index, final byte[] bytes) throws IOException {
		VirtualFileAccessor accessor = openForWrite(path);
		try {
			int offset = index * PIECE;
			int need = offset + bytes.length;
			if (accessor.size() < need) {
				accessor.resize(need);
			}
			accessor.seek(offset);
			accessor.write(bytes, 0, bytes.length);
		} finally {
			close(accessor);
		}
	}

	private static VirtualFileAccessor openForWrite(final String path) throws IOException {
		int slash = path.lastIndexOf('/');
		VirtualFile dir = mkdirs(slash <= 0 ? "/" : path.substring(0, slash));
		String name = path.substring(slash + 1);
		if (!fs().getFile(path).isFile()) {
			dir.createFile(name);
		}
		VirtualFileAccessor accessor = fs().getFile(path).createAccessor(false, true, true);
		if (accessor == null) {
			throw new IOException("cannot open " + path);
		}
		return accessor;
	}

	public static VirtualFile mkdirs(final String path) {
		VirtualFile file = fs().getFile(path);
		if (file.isDirectory()) {
			return file;
		}
		List<String> missing = new ArrayList<>();
		String at = path;
		while (!at.equals("/") && !fs().getFile(at).isDirectory()) {
			int slash = at.lastIndexOf('/');
			missing.add(at.substring(slash + 1));
			at = slash <= 0 ? "/" : at.substring(0, slash);
		}
		VirtualFile dir = fs().getFile(at);
		for (int i = missing.size() - 1; i >= 0; i--) {
			dir.createDirectory(missing.get(i));
			at = at.equals("/") ? "/" + missing.get(i) : at + "/" + missing.get(i);
			dir = fs().getFile(at);
		}
		return dir;
	}

	private static void close(final VirtualFileAccessor accessor) {
		try {
			accessor.close();
		} catch (IOException e) {
		}
	}

	@JSFunctor
	private interface EntryHandler extends JSObject {
		void entry(String path, Int8Array data, int hintMaxPiece);
	}

	@JSFunctor
	private interface DoneHandler extends JSObject {
		void done(boolean ok);
	}

	@JSFunctor
	private interface TxHandler extends JSObject {
		void run();
	}

	@JSBody(params = {"name", "schema", "wipe", "rootsSpec", "lazyRegions", "onEntry", "onDone"}, script = ""
		+ "var settled = false;"
		+ "var timerId = 0;"
		+ "var finish = function(ok) { if (settled) { return; }"
		+ " settled = true; if (timerId) { clearTimeout(timerId); timerId = 0; }"
		+ " try { onDone(ok); } catch (e) {} };"
		+ "var fail = function() { finish(false); };"
		+ "var rq = null;"
		+ "var isFileOrigin = false;"
		+ "try { isFileOrigin = !!(globalThis.location && globalThis.location.protocol === 'file:'); } catch (e) {}"
		+ "var openTimeoutMs = isFileOrigin ? 1200 : 5000;"
		+ "var stallTimeoutMs = isFileOrigin ? 4000 : 15000;"
		+ "var startedAt = Date.now();"
		+ "var opened = false;"
		+ "var lastProgressAt = startedAt;"
		+ "var touch = function() { lastProgressAt = Date.now(); };"
		+ "var deadline = function() {"
		+ "  if (settled) { return; }"
		+ "  var now = Date.now();"
		+ "  if (opened) {"
		+ "    var idle = now - lastProgressAt;"
		+ "    if (idle < stallTimeoutMs) {"
		+ "      var wait = stallTimeoutMs - idle;"
		+ "      timerId = setTimeout(deadline, wait < 250 ? 250 : (wait > 2000 ? 2000 : wait));"
		+ "      return;"
		+ "    }"
		+ "    console.error('[26.3-web] IndexedDB stalled for ' + idle + 'ms during restore'"
		+ "      + (isFileOrigin ? ' (file:// origin)' : '') + '; continuing without persistence');"
		+ "    finish(false); return;"
		+ "  }"
		+ "  var elapsed = now - startedAt;"
		+ "  console.error('[26.3-web] IndexedDB open timed out after ' + elapsed + 'ms'"
		+ "    + (isFileOrigin ? ' (file:// origin)' : '') + '; continuing without persistence');"
		+ "  finish(false);"
		+ "};"
		+ "timerId = setTimeout(deadline, openTimeoutMs);"
		+ "var isRegionRel = function(rel) {"
		+ "  if (rel.indexOf('region/') === 0 || rel.indexOf('entities/') === 0 || rel.indexOf('poi/') === 0) { return true; }"
		+ "  if (rel.indexOf('DIM-1/') === 0 || rel.indexOf('DIM1/') === 0) {"
		+ "    var sub = rel.substring(rel.indexOf('/') + 1);"
		+ "    return sub.indexOf('region/') === 0 || sub.indexOf('entities/') === 0 || sub.indexOf('poi/') === 0;"
		+ "  }"
		+ "  if (rel.indexOf('dimensions/') === 0) {"
		+ "    return rel.indexOf('/region/') >= 0 || rel.indexOf('/entities/') >= 0 || rel.indexOf('/poi/') >= 0;"
		+ "  }"
		+ "  return false;"
		+ "};"
		+ "var regionWorldOf = function(p) {"
		+ "  if (!p || p.indexOf('/saves/') !== 0) { return null; }"
		+ "  var sl = p.indexOf('/', 7);"
		+ "  if (sl <= 7 || sl + 1 >= p.length) { return null; }"
		+ "  return isRegionRel(p.substring(sl + 1)) ? p.substring(7, sl) : null;"
		+ "};"
		+ "try {"
		+ "  if (!globalThis.indexedDB) { fail(); return; }"
		+ "  if (wipe) { globalThis.indexedDB.deleteDatabase(name); }"
		+ "  rq = globalThis.indexedDB.open(name, schema);"
		+ "  rq.onerror = fail;"
		+ "  rq.onblocked = fail;"
		+ "  rq.onupgradeneeded = function() {"
		+ "    opened = true; touch();"
		+ "    var db = rq.result;"
		+ "    if (db.objectStoreNames.contains('files')) { db.deleteObjectStore('files'); }"
		+ "    db.createObjectStore('files');"
		+ "  };"
		+ "  rq.onsuccess = function() {"
		+ "    opened = true; touch();"
		+ "    var db = rq.result;"
		+ "    if (settled) { try { db.close(); } catch (e) {} return; }"
		+ "    db.onversionchange = function() {"
		+ "      if (globalThis.__minecraftDb === db) { globalThis.__minecraftDb = null; }"
		+ "      try { db.close(); } catch (e) {}"
		+ "    };"
		+ "    globalThis.__minecraftDb = db;"
		+ "    try {"
		+ "      var os = db.transaction('files', 'readonly').objectStore('files');"
		+ "      var ranges = [];"
		+ "      if (rootsSpec && typeof IDBKeyRange !== 'undefined' && typeof IDBKeyRange.bound === 'function') {"
		+ "        var list = rootsSpec.split('\\n');"
		+ "        for (var i = 0; i < list.length; i++) {"
		+ "          var r = list[i]; if (!r) { continue; }"
		+ "          var p1 = r + '/';"
		+ "          var p2 = '\\u0001' + p1;"
		+ "          ranges.push({range: IDBKeyRange.bound(p1, r + '0', false, true), pieced: false});"
		+ "          ranges.push({range: IDBKeyRange.bound(p2, '\\u0001' + r + '0', false, true), pieced: true});"
		+ "        }"
		+ "      }"
		+ "      var skippedWorlds = Object.create(null);"
		+ "      var scanIndex = 0;"
		+ "      var runCursor = function(rangeObj, maxByPath) {"
		+ "        if (settled) { return; }"
		+ "        touch();"
		+ "        var cur = rangeObj ? os.openCursor(rangeObj) : os.openCursor();"
		+ "        cur.onerror = function() { touch(); if (ranges.length && scanIndex < ranges.length) { scanNext(); } else { finish(true); } };"
		+ "        cur.onsuccess = function() {"
		+ "          if (settled) { return; }"
		+ "          touch();"
		+ "          var c = cur.result;"
		+ "          if (!c) { if (ranges.length && scanIndex < ranges.length) { scanNext(); } else { finish(true); } return; }"
		+ "          var k = c.key;"
		+ "          var p = k;"
		+ "          var hm = -1;"
		+ "          if (typeof k === 'string' && k.charCodeAt(0) === 1) {"
		+ "            var sp = k.lastIndexOf('\\u0001');"
		+ "            if (sp > 1) {"
		+ "              p = k.substring(1, sp);"
		+ "              if (maxByPath) {"
		+ "                var mv = maxByPath[p];"
		+ "                if (typeof mv === 'number') { hm = mv; }"
		+ "              }"
		+ "            }"
		+ "          }"
		+ "          if (lazyRegions) {"
		+ "            var rw = regionWorldOf(p);"
		+ "            if (rw !== null) {"
		+ "              if (!skippedWorlds[rw]) {"
		+ "                skippedWorlds[rw] = 1;"
		+ "                try { onEntry(k, null, -1); } catch (e) { console.error(e); }"
		+ "              }"
		+ "              touch();"
		+ "              c.continue();"
		+ "              return;"
		+ "            }"
		+ "          }"
		+ "          try { onEntry(k, new Int8Array(c.value), hm); } catch (e) { console.error(e); }"
		+ "          touch();"
		+ "          c.continue();"
		+ "        };"
		+ "      };"
		+ "      var scanNext = function() {"
		+ "        if (settled) { return; }"
		+ "        touch();"
		+ "        if (!ranges.length) { runCursor(null, null); return; }"
		+ "        if (scanIndex >= ranges.length) { finish(true); return; }"
		+ "        var item = ranges[scanIndex++];"
		+ "        if (item.pieced && typeof os.getAllKeys === 'function') {"
		+ "          var kr = os.getAllKeys(item.range);"
		+ "          kr.onerror = function() { touch(); runCursor(item.range, null); };"
		+ "          kr.onsuccess = function() {"
		+ "            if (settled) { return; }"
		+ "            touch();"
		+ "            var keys = kr.result;"
		+ "            var maxByPath = Object.create(null);"
		+ "            if (keys && keys.length) {"
		+ "              for (var ki = 0; ki < keys.length; ki++) {"
		+ "                var kk = keys[ki];"
		+ "                if (typeof kk !== 'string' || kk.charCodeAt(0) !== 1) { continue; }"
		+ "                var sp2 = kk.lastIndexOf('\\u0001');"
		+ "                if (sp2 <= 1) { continue; }"
		+ "                var pp = kk.substring(1, sp2);"
		+ "                if (lazyRegions && regionWorldOf(pp) !== null) { continue; }"
		+ "                var idx = parseInt(kk.substring(sp2 + 1), 10);"
		+ "                if (!(idx >= 0)) { continue; }"
		+ "                var prev = maxByPath[pp];"
		+ "                if (prev === undefined || idx > prev) { maxByPath[pp] = idx; }"
		+ "              }"
		+ "            }"
		+ "            runCursor(item.range, maxByPath);"
		+ "          };"
		+ "        } else {"
		+ "          runCursor(item.range, null);"
		+ "        }"
		+ "      };"
		+ "      scanNext();"
		+ "    } catch (e) { finish(true); }"
		+ "  };"
		+ "} catch (e) { fail(); }")
	private static native void openAndRestore(
		String name, int schema, boolean wipe, String rootsSpec, boolean lazyRegions,
		EntryHandler onEntry, DoneHandler onDone);

	@JSBody(params = {"worldPrefix", "onEntry", "onDone"}, script = ""
		+ "var settled = false;"
		+ "var timerId = 0;"
		+ "var finish = function(ok) { if (settled) { return; }"
		+ " settled = true; if (timerId) { clearTimeout(timerId); timerId = 0; }"
		+ " try { onDone(ok); } catch (e) {} };"
		+ "var isFileOrigin = false;"
		+ "try { isFileOrigin = !!(globalThis.location && globalThis.location.protocol === 'file:'); } catch (e) {}"
		+ "var stallTimeoutMs = isFileOrigin ? 4000 : 15000;"
		+ "var lastProgressAt = Date.now();"
		+ "var touch = function() { lastProgressAt = Date.now(); };"
		+ "var deadline = function() {"
		+ "  if (settled) { return; }"
		+ "  var idle = Date.now() - lastProgressAt;"
		+ "  if (idle < stallTimeoutMs) {"
		+ "    var wait = stallTimeoutMs - idle;"
		+ "    timerId = setTimeout(deadline, wait < 250 ? 250 : (wait > 2000 ? 2000 : wait));"
		+ "    return;"
		+ "  }"
		+ "  console.error('[26.3-web] IndexedDB stalled for ' + idle + 'ms during world region restore');"
		+ "  finish(false);"
		+ "};"
		+ "timerId = setTimeout(deadline, 2000);"
		+ "var isRegionRel = function(rel) {"
		+ "  if (rel.indexOf('region/') === 0 || rel.indexOf('entities/') === 0 || rel.indexOf('poi/') === 0) { return true; }"
		+ "  if (rel.indexOf('DIM-1/') === 0 || rel.indexOf('DIM1/') === 0) {"
		+ "    var sub = rel.substring(rel.indexOf('/') + 1);"
		+ "    return sub.indexOf('region/') === 0 || sub.indexOf('entities/') === 0 || sub.indexOf('poi/') === 0;"
		+ "  }"
		+ "  if (rel.indexOf('dimensions/') === 0) {"
		+ "    return rel.indexOf('/region/') >= 0 || rel.indexOf('/entities/') >= 0 || rel.indexOf('/poi/') >= 0;"
		+ "  }"
		+ "  return false;"
		+ "};"
		+ "try {"
		+ "  var db = globalThis.__minecraftDb;"
		+ "  if (!db || typeof IDBKeyRange === 'undefined' || typeof IDBKeyRange.bound !== 'function') { finish(false); return; }"
		+ "  var os = db.transaction('files', 'readonly').objectStore('files');"
		+ "  var p1 = worldPrefix + '/';"
		+ "  var p2 = '\\u0001' + p1;"
		+ "  var ranges = ["
		+ "    {range: IDBKeyRange.bound(p1, worldPrefix + '0', false, true), pieced: false},"
		+ "    {range: IDBKeyRange.bound(p2, '\\u0001' + worldPrefix + '0', false, true), pieced: true}"
		+ "  ];"
		+ "  var scanIndex = 0;"
		+ "  var runCursor = function(rangeObj, maxByPath) {"
		+ "    if (settled) { return; }"
		+ "    touch();"
		+ "    var cur = os.openCursor(rangeObj);"
		+ "    cur.onerror = function() { touch(); if (scanIndex < ranges.length) { scanNext(); } else { finish(true); } };"
		+ "    cur.onsuccess = function() {"
		+ "      if (settled) { return; }"
		+ "      touch();"
		+ "      var c = cur.result;"
		+ "      if (!c) { if (scanIndex < ranges.length) { scanNext(); } else { finish(true); } return; }"
		+ "      var k = c.key;"
		+ "      var p = k;"
		+ "      var hm = -1;"
		+ "      if (typeof k === 'string' && k.charCodeAt(0) === 1) {"
		+ "        var sp = k.lastIndexOf('\\u0001');"
		+ "        if (sp > 1) {"
		+ "          p = k.substring(1, sp);"
		+ "          if (maxByPath) {"
		+ "            var mv = maxByPath[p];"
		+ "            if (typeof mv === 'number') { hm = mv; }"
		+ "          }"
		+ "        }"
		+ "      }"
		+ "      if (p.indexOf(p1) === 0 && isRegionRel(p.substring(p1.length))) {"
		+ "        try { onEntry(k, new Int8Array(c.value), hm); } catch (e) { console.error(e); }"
		+ "      }"
		+ "      touch();"
		+ "      c.continue();"
		+ "    };"
		+ "  };"
		+ "  var scanNext = function() {"
		+ "    if (settled) { return; }"
		+ "    touch();"
		+ "    if (scanIndex >= ranges.length) { finish(true); return; }"
		+ "    var item = ranges[scanIndex++];"
		+ "    if (item.pieced && typeof os.getAllKeys === 'function') {"
		+ "      var kr = os.getAllKeys(item.range);"
		+ "      kr.onerror = function() { touch(); runCursor(item.range, null); };"
		+ "      kr.onsuccess = function() {"
		+ "        if (settled) { return; }"
		+ "        touch();"
		+ "        var keys = kr.result;"
		+ "        var maxByPath = Object.create(null);"
		+ "        if (keys && keys.length) {"
		+ "          for (var ki = 0; ki < keys.length; ki++) {"
		+ "            var kk = keys[ki];"
		+ "            if (typeof kk !== 'string' || kk.charCodeAt(0) !== 1) { continue; }"
		+ "            var sp2 = kk.lastIndexOf('\\u0001');"
		+ "            if (sp2 <= 1) { continue; }"
		+ "            var pp = kk.substring(1, sp2);"
		+ "            if (pp.indexOf(p1) !== 0 || !isRegionRel(pp.substring(p1.length))) { continue; }"
		+ "            var idx = parseInt(kk.substring(sp2 + 1), 10);"
		+ "            if (!(idx >= 0)) { continue; }"
		+ "            var prev = maxByPath[pp];"
		+ "            if (prev === undefined || idx > prev) { maxByPath[pp] = idx; }"
		+ "          }"
		+ "        }"
		+ "        runCursor(item.range, maxByPath);"
		+ "      };"
		+ "    } else {"
		+ "      runCursor(item.range, null);"
		+ "    }"
		+ "  };"
		+ "  scanNext();"
		+ "} catch (e) { finish(false); }")
	private static native void restoreWorldPrefix(String worldPrefix, EntryHandler onEntry, DoneHandler onDone);

	@JSBody(params = {"worldPrefix"}, script = ""
		+ "var isRegionRel = function(rel) {"
		+ "  if (rel.indexOf('region/') === 0 || rel.indexOf('entities/') === 0 || rel.indexOf('poi/') === 0) { return true; }"
		+ "  if (rel.indexOf('DIM-1/') === 0 || rel.indexOf('DIM1/') === 0) {"
		+ "    var sub = rel.substring(rel.indexOf('/') + 1);"
		+ "    return sub.indexOf('region/') === 0 || sub.indexOf('entities/') === 0 || sub.indexOf('poi/') === 0;"
		+ "  }"
		+ "  if (rel.indexOf('dimensions/') === 0) {"
		+ "    return rel.indexOf('/region/') >= 0 || rel.indexOf('/entities/') >= 0 || rel.indexOf('/poi/') >= 0;"
		+ "  }"
		+ "  return false;"
		+ "};"
		+ "try {"
		+ "  var db = globalThis.__minecraftDb;"
		+ "  if (!db || typeof IDBKeyRange === 'undefined' || typeof IDBKeyRange.bound !== 'function') { return; }"
		+ "  var tx = db.transaction('files', 'readwrite');"
		+ "  tx.onerror = function(e) { if (e && e.preventDefault) { e.preventDefault(); } };"
		+ "  var os = tx.objectStore('files');"
		+ "  var p1 = worldPrefix + '/';"
		+ "  var p2 = '\\u0001' + p1;"
		+ "  var ranges = [IDBKeyRange.bound(p1, worldPrefix + '0', false, true), IDBKeyRange.bound(p2, '\\u0001' + worldPrefix + '0', false, true)];"
		+ "  var idx = 0;"
		+ "  var next = function() {"
		+ "    if (idx >= ranges.length) { return; }"
		+ "    var rng = ranges[idx++];"
		+ "    var cur = typeof os.openKeyCursor === 'function' ? os.openKeyCursor(rng) : os.openCursor(rng);"
		+ "    cur.onerror = function() { next(); };"
		+ "    cur.onsuccess = function() {"
		+ "      var c = cur.result;"
		+ "      if (!c) { next(); return; }"
		+ "      var k = c.key;"
		+ "      var p = k;"
		+ "      if (typeof k === 'string' && k.charCodeAt(0) === 1) {"
		+ "        var sp = k.lastIndexOf('\\u0001');"
		+ "        if (sp > 1) { p = k.substring(1, sp); }"
		+ "      }"
		+ "      if (p.indexOf(p1) === 0 && isRegionRel(p.substring(p1.length))) {"
		+ "        try { os.delete(k); } catch (e) {}"
		+ "      }"
		+ "      c.continue();"
		+ "    };"
		+ "  };"
		+ "  next();"
		+ "} catch (e) {}")
	private static native void deleteWorldRegionsFromDb(String worldPrefix);

	@JSBody(params = {"onComplete", "onFail"}, script = ""
		+ "try {"
		+ "  var db = globalThis.__minecraftDb; if (!db) { globalThis.__minecraftTx = null; return false; }"
		+ "  var tx = db.transaction('files', 'readwrite');"
		+ "  var settled = false;"
		+ "  var handleFail = function(e) {"
		+ "    if (e && e.preventDefault) { e.preventDefault(); }"
		+ "    if (settled) { return; }"
		+ "    settled = true;"
		+ "    if (globalThis.__minecraftTx === tx) { globalThis.__minecraftTx = null; }"
		+ "    if (!globalThis.__minecraftStoreWarned) {"
		+ "      globalThis.__minecraftStoreWarned = 1;"
		+ "      console.info('[26.3-web] IndexedDB write failed (quota/abort?); will retry on next flush');"
		+ "    }"
		+ "    try { if (onFail) { onFail(); } } catch (err) {}"
		+ "  };"
		+ "  tx.oncomplete = function() {"
		+ "    if (settled) { return; }"
		+ "    settled = true;"
		+ "    if (globalThis.__minecraftTx === tx) { globalThis.__minecraftTx = null; }"
		+ "    try { if (onComplete) { onComplete(); } } catch (err) {}"
		+ "  };"
		+ "  tx.onerror = handleFail;"
		+ "  tx.onabort = handleFail;"
		+ "  globalThis.__minecraftTx = tx;"
		+ "  return true;"
		+ "} catch (e) { globalThis.__minecraftTx = null; return false; }")
	private static native boolean beginTx(TxHandler onComplete, TxHandler onFail);

	@JSBody(params = {}, script = "globalThis.__minecraftTx = null;")
	private static native void endTx();

	@JSBody(params = {"path", "data"}, script = ""
		+ "try {"
		+ "  var tx = globalThis.__minecraftTx;"
		+ "  if (!tx) {"
		+ "    var db = globalThis.__minecraftDb; if (!db) { return; }"
		+ "    tx = db.transaction('files', 'readwrite');"
		+ "    tx.onerror = function(e) {"
		+ "      if (e && e.preventDefault) { e.preventDefault(); }"
		+ "      if (!globalThis.__minecraftStoreWarned) {"
		+ "        globalThis.__minecraftStoreWarned = 1;"
		+ "        console.info('[26.3-web] IndexedDB write failed (quota?); saves stay in RAM for this session');"
		+ "      }"
		+ "    };"
		+ "  }"
		+ "  var buf = (data.byteOffset === 0 && data.byteLength === data.buffer.byteLength)"
		+ "    ? data.buffer : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);"
		+ "  tx.objectStore('files').put(buf, path);"
		+ "} catch (e) {}")
	private static native void put(String path, Int8Array data);

	@JSBody(params = {"path"}, script = ""
		+ "try {"
		+ "  var tx = globalThis.__minecraftTx;"
		+ "  if (!tx) {"
		+ "    var db = globalThis.__minecraftDb; if (!db) { return; }"
		+ "    tx = db.transaction('files', 'readwrite');"
		+ "    tx.onerror = function(e) { if (e && e.preventDefault) { e.preventDefault(); } };"
		+ "  }"
		+ "  tx.objectStore('files').delete(path);"
		+ "} catch (e) {}")
	private static native void remove(String path);

	@JSBody(params = {}, script = "try { var s = globalThis.location && globalThis.location.search;"
		+ " return !!s && /[?&]wipe=1/.test(s); } catch (e) { return false; }")
	private static native boolean wipeRequested();
}
