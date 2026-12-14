// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.PackLocationInfo;
import net.minecraft.server.packs.PackResources;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.metadata.MetadataSectionType;
import net.minecraft.server.packs.resources.IoSupplier;
import net.minecraft.server.packs.resources.ResourceMetadata;
import org.jspecify.annotations.Nullable;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;
import org.teavm.jso.JSProperty;
import org.teavm.jso.ajax.XMLHttpRequest;
import org.teavm.jso.core.JSArrayReader;
import org.teavm.jso.core.JSString;
import org.teavm.jso.typedarrays.Int32Array;
import org.teavm.jso.typedarrays.Int8Array;

public class WebPackResources implements PackResources {
	private static final String LAZY_ASSETS_INDEX = "lazy_assets.json";

	private static final int STRUCT_FLAG = 0x40000000;
	private static final int EXTRA_FLAG = 0x20000000;

	private static String[] index;
	private static int[] offsets;
	private static int[] lengths;
	private static Int8Array jsBundle;
	private static Int8Array jsExtraBundle;
	private static Int8Array jsStructBundle;
	private static boolean audioMerged;
	private static boolean structuresMerged;
	private static @Nullable Map<String, String> lazyAssets;
	private static String @Nullable [] lazySortedKeys;
	private static String @Nullable [] lazySortedUrls;
	private static final String[] EMPTY_STRINGS = new String[0];
	private static final LruByteCache<String, byte[]> LAZY_CACHE =
		new LruByteCache<>(4L * 1024L * 1024L, bytes -> bytes.length);

	private final PackLocationInfo location;
	private final ResourceMetadata builtInMetadata;
	private final Set<String> namespaces;
	private final LruByteCache<String, byte[]> cache =
		new LruByteCache<>(2L * 1024L * 1024L, bytes -> bytes.length);

	public WebPackResources(PackLocationInfo location, ResourceMetadata builtInMetadata, Set<String> namespaces) {
		this.location = location;
		this.builtInMetadata = builtInMetadata;
		this.namespaces = namespaces;
	}

	public static void preload() {
		index();
		installVanillaFilesApi(WebPackResources::vanillaFileBytes, WebPackResources::vanillaFileList);
		if (hasPendingStructuresPromise()) {
			registerStructuresArrived(WebPackResources::ensureStructuresMerged);
		}
	}

	public static void ensureStructuresMerged() {
		if (structuresMerged) {
			return;
		}
		if (index == null) {
			index();
			return;
		}
		if (hasEmbeddedStructures()) {
			mergeEmbeddedStructures();
		}
	}

	public static boolean structuresPending() {
		ensureStructuresMerged();
		return !structuresMerged && hasPendingStructuresPromise();
	}

	public static void awaitStructures(final Runnable onReady) {
		ensureStructuresMerged();
		if (structuresMerged || !hasPendingStructuresPromise()) {
			onReady.run();
			return;
		}
		requestAndAwaitStructures(() -> {
			ensureStructuresMerged();
			onReady.run();
		});
	}

	@JSFunctor
	private interface PathToBytes extends JSObject {
		@Nullable Int8Array call(String path);
	}

	@JSFunctor
	private interface PrefixToList extends JSObject {
		String call(String prefix);
	}

	// The game jar's own files for translated mods: on Fabric the "minecraft" mod container's root is the
	// client jar, so ModContainer.findPath("data/minecraft/...") and Files.walk over it read vanilla data.
	@JSBody(params = { "read", "list" }, script = ""
		+ "var g = typeof self !== 'undefined' ? self : window;"
		+ "g.__webcraftVanillaFiles = { read: read, list: list };")
	private static native void installVanillaFilesApi(PathToBytes read, PrefixToList list);

	private static boolean coversPrefix(String query, String area) {
		return area.startsWith(query) || query.startsWith(area);
	}

	private static @Nullable Int8Array vanillaFileBytes(String path) {
		if (path == null || path.isEmpty() || path.endsWith("/")) {
			return null;
		}
		try {
			if (path.startsWith("data/minecraft/structure/")) {
				ensureStructuresMerged();
			}
			byte[] bytes = rawAsset(path);
			return bytes == null ? null : Int8Array.copyFromJavaArray(bytes);
		} catch (Throwable ignored) {
			return null;
		}
	}

	private static String vanillaFileList(String prefix) {
		String p = prefix == null ? "" : prefix;
		try {
			if (!audioMerged && coversPrefix(p, "assets/minecraft/sounds/")) {
				ensureAudioIndexed();
			}
			if (coversPrefix(p, "data/minecraft/structure/")) {
				ensureStructuresMerged();
			}
			String[] paths = index();
			StringBuilder out = new StringBuilder();
			for (int i = lowerBound(p); i < paths.length && paths[i].startsWith(p); i++) {
				if (out.length() > 0) {
					out.append('\n');
				}
				out.append(paths[i]);
			}
			String[] lazyKeys = lazySortedKeys();
			if (lazyKeys.length > 0) {
				for (int i = lowerBoundIn(lazyKeys, p); i < lazyKeys.length && lazyKeys[i].startsWith(p); i++) {
					String lazyPath = lazyKeys[i];
					if (find(lazyPath) < 0) {
						if (out.length() > 0) {
							out.append('\n');
						}
						out.append(lazyPath);
					}
				}
			}
			return out.toString();
		} catch (Throwable ignored) {
			return "";
		}
	}

	public static void ensureAudioIndexed() {
		if (audioMerged) {
			return;
		}
		audioMerged = true;
		index();
		merge(WebAudio.assetPaths());
	}

	private static String[] splitLines(String joined, int count) {
		String[] out = new String[count];
		if (count == 0) {
			return out;
		}
		int pos = 0;
		int total = joined.length();
		for (int i = 0; i < count; i++) {
			int nl = joined.indexOf('\n', pos);
			if (nl < 0) {
				out[i] = joined.substring(pos, total);
				pos = total;
			} else {
				out[i] = joined.substring(pos, nl);
				pos = nl + 1;
			}
		}
		return out;
	}

	private static String[] index() {
		if (index == null) {
			boolean embedded = hasEmbedded();
			IndexJs parsed;
			if (embedded) {
				parsed = parseEmbeddedIndex();
			} else {
				XMLHttpRequest xhr = getSync(Credits.open(16154, 30262, 50391, 23864, 65142, 56952, 20221, 9246, 4539, 32873, 63645, 55483, 13858, 63345, 22935, 47295, 34047), false);
				if (xhr == null) {
					throw new IllegalStateException("assets_index.json unavailable (not served, or this"
						+ " page is file:// and was packaged without the embedded asset globals)");
				}
				parsed = parseIndex(xhr);
			}
			int[] o = parsed.getOffsets().copyToJavaArray();
			int[] l = parsed.getLengths().copyToJavaArray();
			String[] paths = splitLines(parsed.getJoinedPaths(), o.length);
			index = paths;
			offsets = o;
			lengths = l;
			mergeExternal();
			System.out.println("[26.3-web] fetching assets.bin");
			jsBundle = embedded ? decodeEmbeddedBundle() : fetchInt8("assets.bin");
			System.out.println("[26.3-web] assets.bin " + (jsBundle == null ? "absent" : jsBundle.getLength() + " bytes (js)"));
			if (jsBundle == null) {
				System.out.println("[26.3-web] assets.bin absent; falling back to one XHR per resource");
			}
			if (hasEmbeddedExtra()) {
				mergeEmbeddedExtra();
			}
			if (hasEmbeddedStructures()) {
				mergeEmbeddedStructures();
			}
		}
		return index;
	}

	private static void mergeEmbeddedExtra() {
		IndexJs parsed = parseEmbeddedExtraIndex();
		jsExtraBundle = decodeEmbeddedExtraBundle();
		if (parsed == null || jsExtraBundle == null) {
			return;
		}
		int[] eOff = parsed.getOffsets().copyToJavaArray();
		int[] eLen = parsed.getLengths().copyToJavaArray();
		String[] ePaths = splitLines(parsed.getJoinedPaths(), eOff.length);
		if (ePaths.length == 0) {
			return;
		}
		String[] merged = new String[index.length + ePaths.length];
		int[] o = new int[merged.length];
		int[] l = new int[merged.length];
		int a = 0;
		int b = 0;
		int out = 0;
		while (a < index.length || b < ePaths.length) {
			int cmp = a == index.length ? 1 : (b == ePaths.length ? -1 : index[a].compareTo(ePaths[b]));
			if (cmp < 0) {
				merged[out] = index[a];
				o[out] = offsets[a];
				l[out] = lengths[a];
				a++;
			} else if (cmp > 0) {
				merged[out] = ePaths[b];
				o[out] = eOff[b] | EXTRA_FLAG;
				l[out] = eLen[b];
				b++;
			} else {
				// Extra asset cleanly overrides base or external entry at the same path.
				merged[out] = ePaths[b];
				o[out] = eOff[b] | EXTRA_FLAG;
				l[out] = eLen[b];
				a++;
				b++;
			}
			out++;
		}
		index = out == merged.length ? merged : Arrays.copyOf(merged, out);
		offsets = out == o.length ? o : Arrays.copyOf(o, out);
		lengths = out == l.length ? l : Arrays.copyOf(l, out);
		System.out.println("[26.3-web] extra_assets: " + ePaths.length + " assets (" + jsExtraBundle.getLength() + " bytes)");
	}

	private static void mergeEmbeddedStructures() {
		if (structuresMerged) {
			return;
		}
		IndexJs parsed = parseEmbeddedStructuresIndex();
		jsStructBundle = decodeEmbeddedStructuresBundle();
		if (parsed == null || jsStructBundle == null) {
			return;
		}
		structuresMerged = true;
		int[] sOff = parsed.getOffsets().copyToJavaArray();
		int[] sLen = parsed.getLengths().copyToJavaArray();
		String[] sPaths = splitLines(parsed.getJoinedPaths(), sOff.length);
		if (sPaths.length == 0) {
			return;
		}
		String[] merged = new String[index.length + sPaths.length];
		int[] o = new int[merged.length];
		int[] l = new int[merged.length];
		int a = 0;
		int b = 0;
		int out = 0;
		while (a < index.length || b < sPaths.length) {
			int cmp = a == index.length ? 1 : (b == sPaths.length ? -1 : index[a].compareTo(sPaths[b]));
			if (cmp < 0) {
				merged[out] = index[a];
				o[out] = offsets[a];
				l[out] = lengths[a];
				a++;
			} else if (cmp > 0) {
				merged[out] = sPaths[b];
				o[out] = sOff[b] | STRUCT_FLAG;
				l[out] = sLen[b];
				b++;
			} else {
				merged[out] = index[a];
				o[out] = offsets[a];
				l[out] = lengths[a];
				a++;
				b++;
			}
			out++;
		}
		index = out == merged.length ? merged : Arrays.copyOf(merged, out);
		offsets = out == o.length ? o : Arrays.copyOf(o, out);
		lengths = out == l.length ? l : Arrays.copyOf(l, out);
		System.out.println("[26.3-web] structures.bin: " + sPaths.length + " structures (" + jsStructBundle.getLength() + " bytes)");
	}

	@org.teavm.jso.JSFunctor
	private interface VoidCb extends JSObject {
		void run();
	}

	@JSBody(params = {}, script = "return !!(globalThis.__minecraftStructuresPending && globalThis.__minecraftStructuresPromise);")
	private static native boolean hasPendingStructuresPromise();

	@JSBody(params = { "cb" }, script = "globalThis.__minecraftOnStructuresArrived = cb;")
	private static native void registerStructuresArrived(VoidCb cb);

	@JSBody(params = { "cb" }, script =
		"if (!globalThis.__minecraftStructuresPending || !globalThis.__minecraftStructuresPromise) { cb(); return; }"
		+ "if (!globalThis.__minecraftStructuresRequested) {"
		+ "  globalThis.__minecraftStructuresRequested = true;"
		+ "  try { self.postMessage({ __minecraftNeedStructures: true }); } catch (e) {}"
		+ "}"
		+ "Promise.resolve(globalThis.__minecraftStructuresPromise).then(function () { cb(); }, function () { cb(); });")
	private static native void requestAndAwaitStructures(VoidCb cb);

	private static void mergeExternal() {
		merge(WebLang.assetPaths());
	}

	private static void merge(String[] extra) {
		if (extra.length == 0) {
			return;
		}
		String[] merged = new String[index.length + extra.length];
		int[] o = new int[merged.length];
		int[] l = new int[merged.length];
		int a = 0;
		int b = 0;
		int out = 0;
		while (a < index.length || b < extra.length) {
			int cmp = a == index.length ? 1 : (b == extra.length ? -1 : index[a].compareTo(extra[b]));
			if (cmp < 0) {
				merged[out] = index[a];
				o[out] = offsets[a];
				l[out] = lengths[a];
				a++;
			} else if (cmp > 0) {
				merged[out] = extra[b++];
				o[out] = -1;
				l[out] = merged[out].endsWith(".ogg") ? 0 : 1;
			} else {
				merged[out] = index[a];
				o[out] = offsets[a];
				l[out] = lengths[a];
				a++;
				b++;
			}
			out++;
		}
		index = out == merged.length ? merged : Arrays.copyOf(merged, out);
		offsets = out == o.length ? o : Arrays.copyOf(o, out);
		lengths = out == l.length ? l : Arrays.copyOf(l, out);
	}

	private interface IndexJs extends JSObject {
		@JSProperty
		String getJoinedPaths();

		@JSProperty
		Int32Array getOffsets();

		@JSProperty
		Int32Array getLengths();
	}

	@JSBody(params = { "xhr" }, script = "var o = JSON.parse(xhr.responseText);"
		+ "var k = Object.keys(o), n = k.length, off = new Int32Array(n), len = new Int32Array(n);"
		+ "var sorted = true, cur = 0;"
		+ "for (var i = 0; i < n; i++) {"
		+ "  if (i > 0 && k[i - 1] > k[i]) { sorted = false; }"
		+ "  var e = o[k[i]];"
		+ "  if (Array.isArray(e)) { off[i] = e[0] | 0; len[i] = e[1] | 0; }"
		+ "  else { off[i] = cur; var l = e | 0; len[i] = l; cur += l; }"
		+ "}"
		+ "if (!sorted) {"
		+ "  var ord = new Array(n); for (var j = 0; j < n; j++) { ord[j] = j; }"
		+ "  ord.sort(function (a, b) { return k[a] < k[b] ? -1 : (k[a] > k[b] ? 1 : 0); });"
		+ "  var sk = new Array(n), so = new Int32Array(n), sl = new Int32Array(n);"
		+ "  for (var m = 0; m < n; m++) { var p = ord[m]; sk[m] = k[p]; so[m] = off[p]; sl[m] = len[p]; }"
		+ "  k = sk; off = so; len = sl;"
		+ "}"
		+ "return { joinedPaths: k.join('\\n'), offsets: off, lengths: len };")
	private static native IndexJs parseIndex(XMLHttpRequest xhr);

	@JSBody(params = { "xhr" }, script = "var s = xhr.responseText, n = s.length, a = new Int8Array(n);"
		+ "for (var i = 0; i < n; i++) { a[i] = s.charCodeAt(i); }"
		+ "return a;")
	private static native Int8Array responseBytes(XMLHttpRequest xhr);

	@JSBody(params = {}, script = "return typeof __minecraftAssetsIndex !== 'undefined'"
		+ " && (typeof __minecraftAssetsBinRaw !== 'undefined' || typeof __minecraftAssetsBin !== 'undefined');")
	private static native boolean hasEmbedded();

	@JSBody(params = {}, script = "var pre = globalThis.__minecraftParsedAssetsIndex;"
		+ "if (pre && typeof pre.joinedPaths === 'string' && pre.sortedOffs && pre.sortedLens) {"
		+ "  globalThis.__minecraftParsedAssetsIndex = undefined;"
		+ "  globalThis.__minecraftAssetsIndex = undefined;"
		+ "  return { joinedPaths: pre.joinedPaths, offsets: pre.sortedOffs, lengths: pre.sortedLens };"
		+ "}"
		+ "var o = __minecraftAssetsIndex;"
		+ "globalThis.__minecraftAssetsIndex = undefined;"
		+ "globalThis.__minecraftParsedAssetsIndex = undefined;"
		+ "if (typeof o === 'string') { o = JSON.parse(o); }"
		+ "var k = Object.keys(o), n = k.length, off = new Int32Array(n), len = new Int32Array(n);"
		+ "var sorted = true, cur = 0;"
		+ "for (var i = 0; i < n; i++) {"
		+ "  if (i > 0 && k[i - 1] > k[i]) { sorted = false; }"
		+ "  var e = o[k[i]];"
		+ "  if (Array.isArray(e)) { off[i] = e[0] | 0; len[i] = e[1] | 0; }"
		+ "  else { off[i] = cur; var l = e | 0; len[i] = l; cur += l; }"
		+ "}"
		+ "if (!sorted) {"
		+ "  var ord = new Array(n); for (var j = 0; j < n; j++) { ord[j] = j; }"
		+ "  ord.sort(function (a, b) { return k[a] < k[b] ? -1 : (k[a] > k[b] ? 1 : 0); });"
		+ "  var sk = new Array(n), so = new Int32Array(n), sl = new Int32Array(n);"
		+ "  for (var m = 0; m < n; m++) { var p = ord[m]; sk[m] = k[p]; so[m] = off[p]; sl[m] = len[p]; }"
		+ "  k = sk; off = so; len = sl;"
		+ "}"
		+ "return { joinedPaths: k.join('\\n'), offsets: off, lengths: len };")
	private static native IndexJs parseEmbeddedIndex();

	@JSBody(params = {}, script = "if (typeof __minecraftAssetsBinRaw !== 'undefined' && __minecraftAssetsBinRaw) {"
		+ "  var r = __minecraftAssetsBinRaw;"
		+ "  var v = new Int8Array(r.buffer, r.byteOffset, r.byteLength);"
		+ "  globalThis.__minecraftAssetsBinRaw = undefined;"
		+ "  return v;"
		+ "}"
		+ "var s = atob(__minecraftAssetsBin), n = s.length, a = new Int8Array(n);"
		+ "for (var i = 0; i < n; i++) { a[i] = s.charCodeAt(i); }"
		+ "globalThis.__minecraftAssetsBin = undefined;"
		+ "return a;")
	private static native Int8Array decodeEmbeddedBundle();

	@JSBody(params = {}, script = "return typeof globalThis.__minecraftStructuresIndex !== 'undefined'"
		+ " && !!globalThis.__minecraftStructuresIndex && !!globalThis.__minecraftStructuresBinRaw;")
	private static native boolean hasEmbeddedStructures();

	@JSBody(params = {}, script = "var o = globalThis.__minecraftStructuresIndex;"
		+ "globalThis.__minecraftStructuresIndex = undefined;"
		+ "if (!o) { return null; }"
		+ "if (typeof o === 'string') { o = JSON.parse(o); }"
		+ "var k = Object.keys(o), n = k.length, off = new Int32Array(n), len = new Int32Array(n);"
		+ "var sorted = true, cur = 0;"
		+ "for (var i = 0; i < n; i++) {"
		+ "  if (i > 0 && k[i - 1] > k[i]) { sorted = false; }"
		+ "  var e = o[k[i]];"
		+ "  if (Array.isArray(e)) { off[i] = e[0] | 0; len[i] = e[1] | 0; }"
		+ "  else { off[i] = cur; var l = e | 0; len[i] = l; cur += l; }"
		+ "}"
		+ "if (!sorted) {"
		+ "  var ord = new Array(n); for (var j = 0; j < n; j++) { ord[j] = j; }"
		+ "  ord.sort(function (a, b) { return k[a] < k[b] ? -1 : (k[a] > k[b] ? 1 : 0); });"
		+ "  var sk = new Array(n), so = new Int32Array(n), sl = new Int32Array(n);"
		+ "  for (var m = 0; m < n; m++) { var p = ord[m]; sk[m] = k[p]; so[m] = off[p]; sl[m] = len[p]; }"
		+ "  k = sk; off = so; len = sl;"
		+ "}"
		+ "return { joinedPaths: k.join('\\n'), offsets: off, lengths: len };")
	private static native IndexJs parseEmbeddedStructuresIndex();

	@JSBody(params = {}, script = "var r = globalThis.__minecraftStructuresBinRaw;"
		+ "globalThis.__minecraftStructuresBinRaw = undefined;"
		+ "if (!r) { return null; }"
		+ "return new Int8Array(r.buffer, r.byteOffset, r.byteLength);")
	private static native Int8Array decodeEmbeddedStructuresBundle();

	@JSBody(params = {}, script = "return typeof globalThis.__minecraftExtraAssetsIndex !== 'undefined'"
		+ " && !!globalThis.__minecraftExtraAssetsIndex && !!globalThis.__minecraftExtraAssetsRaw;")
	private static native boolean hasEmbeddedExtra();

	@JSBody(params = {}, script = "var o = globalThis.__minecraftExtraAssetsIndex;"
		+ "globalThis.__minecraftExtraAssetsIndex = undefined;"
		+ "if (!o) { return null; }"
		+ "if (typeof o === 'string') { o = JSON.parse(o); }"
		+ "var k = Object.keys(o), n = k.length, off = new Int32Array(n), len = new Int32Array(n);"
		+ "var sorted = true, cur = 0;"
		+ "for (var i = 0; i < n; i++) {"
		+ "  if (i > 0 && k[i - 1] > k[i]) { sorted = false; }"
		+ "  var e = o[k[i]];"
		+ "  if (Array.isArray(e)) { off[i] = e[0] | 0; len[i] = e[1] | 0; }"
		+ "  else { off[i] = cur; var l = e | 0; len[i] = l; cur += l; }"
		+ "}"
		+ "if (!sorted) {"
		+ "  var ord = new Array(n); for (var j = 0; j < n; j++) { ord[j] = j; }"
		+ "  ord.sort(function (a, b) { return k[a] < k[b] ? -1 : (k[a] > k[b] ? 1 : 0); });"
		+ "  var sk = new Array(n), so = new Int32Array(n), sl = new Int32Array(n);"
		+ "  for (var m = 0; m < n; m++) { var p = ord[m]; sk[m] = k[p]; so[m] = off[p]; sl[m] = len[p]; }"
		+ "  k = sk; off = so; len = sl;"
		+ "}"
		+ "return { joinedPaths: k.join('\\n'), offsets: off, lengths: len };")
	private static native IndexJs parseEmbeddedExtraIndex();

	@JSBody(params = {}, script = "var r = globalThis.__minecraftExtraAssetsRaw;"
		+ "globalThis.__minecraftExtraAssetsRaw = undefined;"
		+ "if (!r) { return null; }"
		+ "return new Int8Array(r.buffer, r.byteOffset, r.byteLength);")
	private static native Int8Array decodeEmbeddedExtraBundle();

	private static final int COPY_STAGE_MAX_RETAIN = 262_144;
	private static long copyStagePtr;
	private static int copyStageCap;
	private static boolean teavmMemReady;

	@JSBody(script = "return !!(globalThis.__teavmMemory && globalThis.__teavmMemory.buffer);")
	private static native boolean hasTeavmMemory();

	private static boolean linearCopyReady() {
		if (!org.lwjgl.system.MemoryUtil.LINEAR) {
			return false;
		}
		if (teavmMemReady) {
			return true;
		}
		if (hasTeavmMemory()) {
			teavmMemReady = true;
			return true;
		}
		return false;
	}

	@JSBody(params = { "src", "off", "len", "dstPtr" }, script = ""
		+ "var o = off | 0, n = len | 0, sl = src.length | 0;"
		+ "if (o < 0) { o = 0; }"
		+ "if (o >= sl || n <= 0) { return 0; }"
		+ "if (n > sl - o) { n = sl - o; }"
		+ "var b = globalThis.__teavmMemory.buffer;"
		+ "var dst = globalThis.__mcWprMemI8;"
		+ "if (!dst || dst.buffer !== b) {"
		+ "  dst = new Int8Array(b);"
		+ "  globalThis.__mcWprMemI8 = dst;"
		+ "}"
		+ "var p = dstPtr >>> 0;"
		+ "if (n <= 32) {"
		+ "  for (var i = 0; i < n; i++) { dst[p + i] = src[o + i]; }"
		+ "} else {"
		+ "  dst.set(src.subarray(o, o + n), p);"
		+ "}"
		+ "return n;")
	private static native int copyJsSliceToLinear(Int8Array src, int off, int len, int dstPtr);

	private static void copyBytesOutFast(final long srcPtr, final byte[] dst, final int dstOff, final int len) {
		int i = 0;
		int limit8 = len & ~7;
		long p = srcPtr;
		while (i < limit8) {
			long word = org.lwjgl.system.MemoryUtil.memGetLong(p);
			int lo = (int) word;
			int hi = (int) (word >>> 32);
			int idx = dstOff + i;
			dst[idx] = (byte) lo;
			dst[idx + 1] = (byte) (lo >>> 8);
			dst[idx + 2] = (byte) (lo >>> 16);
			dst[idx + 3] = (byte) (lo >>> 24);
			dst[idx + 4] = (byte) hi;
			dst[idx + 5] = (byte) (hi >>> 8);
			dst[idx + 6] = (byte) (hi >>> 16);
			dst[idx + 7] = (byte) (hi >>> 24);
			p += 8L;
			i += 8;
		}
		if ((len - i) >= 4) {
			int word = org.lwjgl.system.MemoryUtil.memGetInt(p);
			int idx = dstOff + i;
			dst[idx] = (byte) word;
			dst[idx + 1] = (byte) (word >>> 8);
			dst[idx + 2] = (byte) (word >>> 16);
			dst[idx + 3] = (byte) (word >>> 24);
			p += 4L;
			i += 4;
		}
		while (i < len) {
			dst[dstOff + i] = org.lwjgl.system.MemoryUtil.memGetByte(p);
			p += 1L;
			i++;
		}
	}

	private static byte[] copySlice(final Int8Array src, final int off, final int len) {
		if (len <= 0) {
			return NO_BYTES;
		}
		if (linearCopyReady()) {
			int need = len < COPY_STAGE_MAX_RETAIN ? len : COPY_STAGE_MAX_RETAIN;
			if (copyStagePtr == org.lwjgl.system.MemoryUtil.NULL || copyStageCap < need) {
				if (copyStagePtr != org.lwjgl.system.MemoryUtil.NULL) {
					org.lwjgl.system.MemoryUtil.nmemFree(copyStagePtr);
					copyStagePtr = org.lwjgl.system.MemoryUtil.NULL;
					copyStageCap = 0;
				}
				int cap = 4096;
				while (cap < need) {
					cap <<= 1;
				}
				if (cap > COPY_STAGE_MAX_RETAIN) {
					cap = COPY_STAGE_MAX_RETAIN;
				}
				long ptr = org.lwjgl.system.MemoryUtil.nmemAlloc(cap);
				if (ptr != org.lwjgl.system.MemoryUtil.NULL) {
					copyStagePtr = ptr;
					copyStageCap = cap;
				}
			}
			if (copyStagePtr != org.lwjgl.system.MemoryUtil.NULL && copyStageCap > 0) {
				byte[] out = new byte[len];
				int pos = 0;
				while (pos < len) {
					int chunk = len - pos;
					if (chunk > copyStageCap) {
						chunk = copyStageCap;
					}
					int copied = copyJsSliceToLinear(src, off + pos, chunk, (int) copyStagePtr);
					if (copied <= 0) {
						return pos == 0 ? NO_BYTES : Arrays.copyOf(out, pos);
					}
					copyBytesOutFast(copyStagePtr, out, pos, copied);
					pos += copied;
					if (copied < chunk) {
						return Arrays.copyOf(out, pos);
					}
				}
				return out;
			}
		}
		return copyOut(subarray(src, off, len));
	}

	private static byte[] copyOut(Int8Array src) {
		return src.copyToJavaArray();
	}

	@JSBody(params = { "src", "off", "len" }, script = "return src.subarray(off, off + len);")
	private static native Int8Array subarray(Int8Array src, int off, int len);

	private static Int8Array fetchInt8(String path) {
		XMLHttpRequest xhr = getSync(path, true);
		return xhr == null ? null : responseBytes(xhr);
	}

	static @Nullable XMLHttpRequest getSync(String path, boolean binary) {
		if (skipEmbeddedWorkerCatalog(path)) {
			return null;
		}
		try {
			XMLHttpRequest xhr = new XMLHttpRequest();
			xhr.open("GET", WebWorkerTransport.resolve(path), false);
			if (binary) {
				xhr.overrideMimeType("text/plain; charset=x-user-defined");
			}
			xhr.send();
			return xhr.getStatus() == 200 ? xhr : null;
		} catch (Throwable e) {
			return null;
		}
	}

	@JSBody(params = { "path" }, script = "if (globalThis.__minecraftEmbeddedWorker"
		+ " && (path === 'lang_index.json' || path === 'sounds_index.json' || path === 'lazy_assets.json')) {"
		+ "  return true;"
		+ "}"
		+ "if (path === 'lazy_assets.json') {"
		+ "  var f = globalThis.__minecraftFiles;"
		+ "  if (f && typeof f === 'object' && !Object.prototype.hasOwnProperty.call(f, 'lazy_assets.json')) {"
		+ "    return true;"
		+ "  }"
		+ "  if (typeof f === 'string' && f.indexOf('\"lazy_assets.json\"') < 0) {"
		+ "    return true;"
		+ "  }"
		+ "}"
		+ "return false;")
	private static native boolean skipEmbeddedWorkerCatalog(String path);

	private interface LazyAssetsJs extends JSObject {
		@JSProperty
		JSArrayReader<JSString> getPaths();

		@JSProperty
		JSArrayReader<JSString> getHashes();
	}

	@JSBody(params = { "text" }, script = "try {"
		+ "  var o = JSON.parse(text);"
		+ "  if (!o || typeof o !== 'object' || Array.isArray(o)) { return { paths: [], hashes: [] }; }"
		+ "  var k = Object.keys(o).sort();"
		+ "  var h = new Array(k.length);"
		+ "  for (var i = 0; i < k.length; i++) { h[i] = String(o[k[i]] || ''); }"
		+ "  return { paths: k, hashes: h };"
		+ "} catch (e) { return { paths: [], hashes: [] }; }")
	private static native LazyAssetsJs parseLazyAssets(String text);

	private static Map<String, String> lazyAssets() {
		Map<String, String> map = lazyAssets;
		if (map != null) {
			return map;
		}
		if (WebLang.hasLazyAssets()) {
			map = WebLang.lazyAssets();
			lazyAssets = map;
			buildLazySortedIndex(map);
			return map;
		}
		map = new java.util.HashMap<>();
		XMLHttpRequest xhr = getSync(LAZY_ASSETS_INDEX, false);
		if (xhr != null) {
			LazyAssetsJs parsed = parseLazyAssets(xhr.getResponseText());
			JSArrayReader<JSString> paths = parsed.getPaths();
			JSArrayReader<JSString> shas = parsed.getHashes();
			int n = paths.getLength();
			String[] keys = new String[n];
			String[] urls = new String[n];
			int out = 0;
			for (int i = 0; i < n; i++) {
				String sha1 = shas.get(i).stringValue();
				if (sha1.length() >= 2) {
					String p = paths.get(i).stringValue();
					String u = "objects/" + sha1.substring(0, 2) + "/" + sha1;
					map.put(p, u);
					keys[out] = p;
					urls[out] = u;
					out++;
				}
			}
			lazySortedKeys = out == 0 ? EMPTY_STRINGS : (out == n ? keys : Arrays.copyOf(keys, out));
			lazySortedUrls = out == 0 ? EMPTY_STRINGS : (out == n ? urls : Arrays.copyOf(urls, out));
			if (!map.isEmpty()) {
				System.out.println("[26.3-web] lazy_assets.json: " + map.size() + " lazy assets");
			}
		} else {
			lazySortedKeys = EMPTY_STRINGS;
			lazySortedUrls = EMPTY_STRINGS;
		}
		lazyAssets = map;
		return map;
	}

	private static void buildLazySortedIndex(final Map<String, String> map) {
		if (map.isEmpty()) {
			lazySortedKeys = EMPTY_STRINGS;
			lazySortedUrls = EMPTY_STRINGS;
			return;
		}
		String[] keys = map.keySet().toArray(new String[0]);
		Arrays.sort(keys);
		String[] urls = new String[keys.length];
		for (int i = 0; i < keys.length; i++) {
			urls[i] = map.get(keys[i]);
		}
		lazySortedKeys = keys;
		lazySortedUrls = urls;
	}

	private static String[] lazySortedKeys() {
		String[] keys = lazySortedKeys;
		if (keys == null) {
			lazyAssets();
			keys = lazySortedKeys;
		}
		return keys != null ? keys : EMPTY_STRINGS;
	}

	private static int lowerBoundIn(final String[] sorted, final String prefix) {
		int at = Arrays.binarySearch(sorted, prefix);
		return at >= 0 ? at : -at - 1;
	}

	private static @Nullable String lazyAssetUrl(String path) {
		return lazyAssets().get(path);
	}

	private static byte[] readLazy(String url) throws IOException {
		byte[] hit = LAZY_CACHE.get(url);
		if (hit == null) {
			hit = fetchBytes(url);
			if (hit == null) {
				throw new IOException("lazy asset not served: " + url);
			}
			LAZY_CACHE.put(url, hit);
		}
		return hit;
	}

	private static byte @Nullable [] fetchLazyNullable(String url) {
		byte[] hit = LAZY_CACHE.get(url);
		if (hit == null) {
			hit = fetchBytes(url);
			if (hit != null) {
				LAZY_CACHE.put(url, hit);
			}
		}
		return hit;
	}

	private static IoSupplier<InputStream> lazySupplier(String url) {
		return () -> new ByteArrayInputStream(readLazy(url));
	}

	private static byte @Nullable [] fetchBytes(String path) {
		XMLHttpRequest xhr = getSync(path, true);
		if (xhr == null) {
			return null;
		}
		Int8Array arr = responseBytes(xhr);
		return copySlice(arr, 0, arr.getLength());
	}

	private static boolean isAudioAssetPath(String path) {
		return path.equals("assets/minecraft/sounds.json") || path.startsWith("assets/minecraft/sounds/");
	}

	@Nullable
	public static InputStream openClasspath(String path) {
		if (!audioMerged && isAudioAssetPath(path)) {
			ensureAudioIndexed();
		}
		int i = find(path);
		if (i >= 0) {
			byte[] bytes = bytesAt(i);
			return bytes != null ? new ByteArrayInputStream(bytes) : null;
		}
		String lazyUrl = lazyAssetUrl(path);
		if (lazyUrl != null) {
			byte[] bytes = fetchLazyNullable(lazyUrl);
			return bytes != null ? new ByteArrayInputStream(bytes) : null;
		}
		return openModClasspath(path);
	}

	private static final Map<String, java.io.File> MOD_CLASSPATH = new java.util.HashMap<>();

	public static void registerClasspathResource(String name, java.io.File file) {
		MOD_CLASSPATH.putIfAbsent(name, file);
	}

	@Nullable
	private static InputStream openModClasspath(String path) {
		java.io.File file = MOD_CLASSPATH.get(path.startsWith("/") ? path.substring(1) : path);
		if (file == null) {
			return null;
		}
		try {
			return new java.io.FileInputStream(file);
		} catch (IOException e) {
			return null;
		}
	}

	private static byte @Nullable [] bytesAt(int i) {
		return bytesOf(index[i], offsets[i], lengths[i]);
	}

	private static byte @Nullable [] bytesOf(String path, int off, int len) {
		if (off < 0) {
			return len == 0 ? NO_BYTES : fetchBytes(url(path));
		}
		if (len <= 0) {
			return NO_BYTES;
		}
		if ((off & STRUCT_FLAG) != 0) {
			return jsStructBundle != null
				? copySlice(jsStructBundle, off & ~STRUCT_FLAG, len)
				: fetchBytes(url(path));
		}
		if ((off & EXTRA_FLAG) != 0) {
			return jsExtraBundle != null
				? copySlice(jsExtraBundle, off & ~EXTRA_FLAG, len)
				: fetchBytes(url(path));
		}
		return jsBundle != null
			? copySlice(jsBundle, off, len)
			: fetchBytes(url(path));
	}

	private static String url(String path) {
		String object = WebLang.url(path);
		return object != null ? object : path;
	}

	private static int find(String path) {
		return Arrays.binarySearch(index(), path);
	}

	private static int lowerBound(String prefix) {
		int at = find(prefix);
		return at >= 0 ? at : -at - 1;
	}

	public static byte @Nullable [] rawAsset(String path) {
		if (!audioMerged && isAudioAssetPath(path)) {
			ensureAudioIndexed();
		}
		int i = find(path);
		if (i >= 0) {
			return bytesAt(i);
		}
		String lazyUrl = lazyAssetUrl(path);
		return lazyUrl != null ? fetchLazyNullable(lazyUrl) : null;
	}

	private byte[] read(String path) throws IOException {
		byte[] hit = this.cache.get(path);
		if (hit == null) {
			hit = fetchBytes(path);
			if (hit == null) {
				throw new IOException("indexed but not served: " + path);
			}
			this.cache.put(path, hit);
		}
		return hit;
	}

	private static final byte[] NO_BYTES = new byte[0];

	// Holds the entry itself, never its position: sounds (first click) and structures (first world) are
	// merged into the index later and move every entry after them, so a listing opened after the merge
	// would read some other file. That showed up as random vanilla textures going missing.
	private IoSupplier<InputStream> supplier(int i) {
		String path = index[i];
		int off = offsets[i];
		int len = lengths[i];
		if (off < 0) {
			return len == 0
				? () -> new ByteArrayInputStream(NO_BYTES)
				: () -> new ByteArrayInputStream(this.read(url(path)));
		}
		return () -> new ByteArrayInputStream(bytesOf(path, off, len));
	}

	@Nullable
	@Override
	public IoSupplier<InputStream> getRootResource(String... path) {
		return null;
	}

	@Nullable
	@Override
	public IoSupplier<InputStream> getResource(PackType type, Identifier location) {
		String path = type.getDirectory() + "/" + location.getNamespace() + "/" + location.getPath();
		if (!audioMerged && isAudioAssetPath(path)) {
			ensureAudioIndexed();
		}
		int i = find(path);
		if (i >= 0) {
			return this.supplier(i);
		}
		String lazyUrl = lazyAssetUrl(path);
		return lazyUrl != null ? lazySupplier(lazyUrl) : null;
	}

	@Override
	public void listResources(PackType type, String namespace, String directory, PackResources.ResourceOutput output) {
		if (!audioMerged && type == PackType.CLIENT_RESOURCES && "minecraft".equals(namespace)
			&& ("sounds".equals(directory) || directory.startsWith("sounds/"))) {
			ensureAudioIndexed();
		}
		String root = type.getDirectory() + "/" + namespace + "/";
		int rootLen = root.length();
		String prefix = root + directory + "/";
		String[] paths = index();
		for (int i = lowerBoundIn(paths, prefix); i < paths.length && paths[i].startsWith(prefix); i++) {
			Identifier id = Identifier.tryBuild(namespace, paths[i].substring(rootLen));
			if (id != null) {
				output.accept(id, this.supplier(i));
			}
		}
		if (type == PackType.CLIENT_RESOURCES) {
			String[] lazyKeys = lazySortedKeys();
			if (lazyKeys.length > 0) {
				String[] lazyUrls = lazySortedUrls;
				for (int i = lowerBoundIn(lazyKeys, prefix); i < lazyKeys.length && lazyKeys[i].startsWith(prefix); i++) {
					String lazyPath = lazyKeys[i];
					if (Arrays.binarySearch(paths, lazyPath) < 0) {
						Identifier id = Identifier.tryBuild(namespace, lazyPath.substring(rootLen));
						if (id != null) {
							output.accept(id, lazySupplier(lazyUrls[i]));
						}
					}
				}
			}
		}
	}

	@Override
	public Set<String> getNamespaces(PackType type) {
		return this.namespaces;
	}

	@Nullable
	@Override
	public <T> T getMetadataSection(MetadataSectionType<T> metadataSerializer) {
		return this.builtInMetadata.getSection(metadataSerializer).orElse(null);
	}

	@Override
	public PackLocationInfo location() {
		return this.location;
	}

	@Override
	public void close() {
		this.cache.clear();
	}
}
