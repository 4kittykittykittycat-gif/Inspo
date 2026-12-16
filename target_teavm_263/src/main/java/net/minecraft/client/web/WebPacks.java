// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import java.io.File;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import net.minecraft.client.Minecraft;
import net.minecraft.server.packs.repository.PackRepository;
import org.jspecify.annotations.Nullable;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;
import org.teavm.jso.typedarrays.Int8Array;

public final class WebPacks {
	private static final String DIR = "/resourcepacks";
	private static final String FILE_PACK_PREFIX = "file/";
	private static final List<String> pendingInstalledPackIds = new ArrayList<>();

	private WebPacks() {
	}

	public static void install() {
		installFileInput(WebPacks::accept, net.minecraft.client.web.mods.WebMods::beginBatch, net.minecraft.client.web.mods.WebMods::endBatch);
		net.minecraft.client.gui.screens.packs.PackSelectionScreen.openPackFolderOverride = WebPacks::choosePack;
		net.minecraft.client.gui.screens.packs.PackSelectionScreen.openPackFolderTitleOverride =
			net.minecraft.network.chat.Component.literal("Add Pack...");
		net.minecraft.client.gui.screens.packs.PackSelectionScreen.canBrowseModrinthOverride = WebPacks::isResourcePackDir;
		net.minecraft.client.gui.screens.packs.PackSelectionScreen.browseModrinthOverride = WebPacks::openModrinthBrowser;
		net.minecraft.client.gui.screens.packs.PackSelectionScreen.isPackRemovableOverride = WebPacks::isRemovablePack;
		net.minecraft.client.gui.screens.packs.PackSelectionScreen.removePackOverride = WebPacks::removePack;
		net.minecraft.client.gui.screens.packs.PackSelectionScreen.drainPendingInstalledPacksOverride = WebPacks::drainPendingInstalledPacks;
		WebWorlds.install();
		CreditsScreen.install();
		net.minecraft.client.web.shaderpack.ShaderPacks.install();
		net.minecraft.client.web.mods.WebMods.install();
		net.minecraft.client.gui.screens.TitleScreen.modsScreen = net.minecraft.client.web.mods.ModsScreen::create;
		net.minecraft.client.gui.screens.PauseScreen.modsScreen = net.minecraft.client.web.mods.ModsScreen::create;
	}

	public static void choosePack() {
		clickPicker();
	}

	public static boolean isResourcePackDir(final @Nullable Path dir) {
		if (dir == null) {
			return false;
		}
		String p = dir.toString().replace('\\', '/');
		while (p.length() > 1 && p.endsWith("/")) {
			p = p.substring(0, p.length() - 1);
		}
		return DIR.equals(p);
	}

	public static void openModrinthBrowser(final net.minecraft.client.gui.screens.packs.PackSelectionScreen parent) {
		Minecraft minecraft = Minecraft.getInstance();
		if (minecraft == null || parent == null || !isResourcePackDir(parent.packDir())) {
			return;
		}
		pendingInstalledPackIds.clear();
		minecraft.gui.setScreen(new ModrinthResourcePackScreen(parent));
	}

	public static List<String> drainPendingInstalledPacks() {
		if (pendingInstalledPackIds.isEmpty()) {
			return Collections.emptyList();
		}
		List<String> copy = new ArrayList<>(pendingInstalledPackIds);
		pendingInstalledPackIds.clear();
		return copy;
	}

	/** List user-stored resource pack filenames under {@code /resourcepacks} (excluding internal mod asset packs). */
	public static List<String> listResourcePacks() {
		File dir = new File(DIR);
		String[] names = dir.list();
		if (names == null || names.length == 0) {
			return Collections.emptyList();
		}
		List<String> out = new ArrayList<>(names.length);
		for (String n : names) {
			if (n == null || n.isEmpty() || n.startsWith("__mcweb_mod_")) {
				continue;
			}
			out.add(n);
		}
		Collections.sort(out, String.CASE_INSENSITIVE_ORDER);
		return out;
	}

	/** True when {@code filename} under {@code /resourcepacks} is currently selected in the resource pack repository. */
	public static boolean isResourcePackSelected(final @Nullable String filename) {
		if (filename == null || filename.isEmpty()) {
			return false;
		}
		Minecraft minecraft = Minecraft.getInstance();
		if (minecraft == null || minecraft.getResourcePackRepository() == null) {
			return false;
		}
		String want = FILE_PACK_PREFIX + filename;
		for (String id : minecraft.getResourcePackRepository().getSelectedIds()) {
			if (want.equals(id) || want.equalsIgnoreCase(id)) {
				return true;
			}
		}
		return false;
	}

	@Nullable
	private static String removableFileName(final @Nullable String packId) {
		if (packId == null || !packId.startsWith(FILE_PACK_PREFIX)) {
			return null;
		}
		String rel = packId.substring(FILE_PACK_PREFIX.length());
		if (rel.isEmpty() || ".".equals(rel) || "..".equals(rel)
				|| rel.indexOf('/') >= 0 || rel.indexOf('\\') >= 0
				|| rel.startsWith("__mcweb_mod_")) {
			return null;
		}
		return rel;
	}

	/** True when {@code packId} refers to a user-added file or folder inside {@code packDir} that can be deleted. */
	public static boolean isRemovablePack(final @Nullable Path packDir, final @Nullable String packId) {
		if (packDir == null) {
			return false;
		}
		String rel = removableFileName(packId);
		if (rel == null) {
			return false;
		}
		File target = new File(packDir.toFile(), rel);
		return target.exists();
	}

	/** Delete a user-added resource/data pack from {@code packDir} (mirrored to IndexedDB) and forget Modrinth tracking. */
	public static boolean removePack(final @Nullable Path packDir, final @Nullable String packId) {
		if (!isRemovablePack(packDir, packId)) {
			return false;
		}
		String rel = removableFileName(packId);
		if (rel == null) {
			return false;
		}
		File target = new File(packDir.toFile(), rel);
		boolean deleted = deleteRecursive(target);
		if (!deleted && target.exists()) {
			System.out.println("[26.3-web] could not remove pack " + rel + " from " + packDir);
			toast("Could not remove pack", rel);
			return false;
		}
		pendingInstalledPackIds.remove(packId);
		if (isResourcePackDir(packDir)) {
			net.minecraft.client.web.mods.ModrinthClient.forgetInstalled("", rel);
		}
		System.out.println("[26.3-web] removed pack " + rel + " from " + packDir);
		return true;
	}

	/** Delete a user resource pack directly from {@code /resourcepacks} by filename, optionally updating active selection. */
	public static boolean removeResourcePack(final @Nullable String filename, final boolean reloadRepository) {
		if (filename == null || filename.isEmpty()
				|| filename.indexOf('/') >= 0 || filename.indexOf('\\') >= 0
				|| ".".equals(filename) || "..".equals(filename)
				|| filename.startsWith("__mcweb_mod_")) {
			return false;
		}
		File target = new File(DIR + "/" + filename);
		if (!target.exists()) {
			return false;
		}
		boolean deleted = deleteRecursive(target);
		if (!deleted && target.exists()) {
			return false;
		}
		String id = FILE_PACK_PREFIX + filename;
		pendingInstalledPackIds.remove(id);
		net.minecraft.client.web.mods.ModrinthClient.forgetInstalled("", filename);
		if (reloadRepository) {
			Minecraft minecraft = Minecraft.getInstance();
			if (minecraft != null) {
				PackRepository repository = minecraft.getResourcePackRepository();
				repository.reload();
				List<String> selected = new ArrayList<>(repository.getSelectedIds());
				if (selected.removeIf(s -> id.equalsIgnoreCase(s))) {
					repository.setSelected(selected);
					minecraft.options.updateResourcePacks(repository);
				}
			}
		}
		System.out.println("[26.3-web] removed resource pack " + filename + " from " + DIR);
		return true;
	}

	private static boolean deleteRecursive(final File file) {
		if (file == null || !file.exists()) {
			return false;
		}
		if (file.isDirectory()) {
			File[] children = file.listFiles();
			if (children != null) {
				for (File child : children) {
					deleteRecursive(child);
				}
			}
		}
		return file.delete();
	}

	/** Install and enable a resource pack zip directly from raw bytes (e.g., downloaded from Modrinth). Returns null on success or an error message. */
	public static String installResourcePack(final String filename, final byte[] bytes) {
		return installResourcePack(filename, bytes, null);
	}

	/** Install and enable a resource pack zip, optionally replacing an older superseded filename atomically after write. */
	public static String installResourcePack(final String filename, final byte[] bytes, final @Nullable String supersedeFilename) {
		String name = sanitizeFilename(filename);
		String problem = whyNotAPack(bytes);
		if (SHADER_PACK.equals(problem)) {
			String err = net.minecraft.client.web.shaderpack.ShaderPacks.accept(filename, bytes);
			if (err == null) {
				toast("Added shader pack " + filename, "Turn it on in Options > Video Settings > Shader Packs.");
			}
			return err;
		}
		if (problem != null) {
			toast("Could not add " + filename, problem);
			return problem;
		}
		try {
			WebSaves.mkdirs(DIR);
			WebSaves.writeFile(DIR + "/" + name, bytes);
		} catch (Throwable e) {
			toast("Could not add " + filename, "The browser refused to store it (out of space?)");
			return "Storage write failed";
		}
		String supersededId = null;
		if (supersedeFilename != null && !supersedeFilename.isEmpty()
				&& !supersedeFilename.equalsIgnoreCase(name)
				&& supersedeFilename.indexOf('/') < 0 && supersedeFilename.indexOf('\\') < 0
				&& !".".equals(supersedeFilename) && !"..".equals(supersedeFilename)
				&& !supersedeFilename.startsWith("__mcweb_mod_")) {
			File oldFile = new File(DIR + "/" + supersedeFilename);
			if (oldFile.exists()) {
				deleteRecursive(oldFile);
			}
			supersededId = FILE_PACK_PREFIX + supersedeFilename;
			pendingInstalledPackIds.remove(supersededId);
		}
		System.out.println("[26.3-web] added pack " + name + " to " + DIR + " (" + bytes.length + " bytes)");
		String id = FILE_PACK_PREFIX + name;
		if (!pendingInstalledPackIds.contains(id)) {
			pendingInstalledPackIds.add(id);
		}
		Minecraft minecraft = Minecraft.getInstance();
		if (minecraft != null) {
			PackRepository repository = minecraft.getResourcePackRepository();
			repository.reload();
			if (repository.getAvailableIds().contains(id)) {
				List<String> selected = new ArrayList<>(repository.getSelectedIds());
				int replaceIdx = -1;
				final String supersededToDrop = supersededId;
				if (supersededToDrop != null) {
					for (int i = 0; i < selected.size(); i++) {
						if (supersededToDrop.equalsIgnoreCase(selected.get(i))) {
							replaceIdx = i;
							break;
						}
					}
					selected.removeIf(s -> supersededToDrop.equalsIgnoreCase(s));
				}
				if (!selected.contains(id)) {
					if (replaceIdx >= 0 && replaceIdx <= selected.size()) {
						selected.add(replaceIdx, id);
					} else {
						selected.add(id);
					}
				}
				repository.setSelected(selected);
				List<String> previous = List.copyOf(minecraft.options.resourcePacks);
				minecraft.options.updateResourcePacks(repository);
				if (previous.equals(minecraft.options.resourcePacks)) {
					minecraft.reloadResourcePacks();
				}
			}
			toast("Installed resource pack", name);
		}
		net.minecraft.client.web.mods.ModrinthClient.bumpInstallRevision();
		return null;
	}

	private static void accept(final String filename, final Int8Array data) {
		String name = sanitize(filename);
		byte[] bytes = data.copyToJavaArray();
		if (net.minecraft.client.web.mods.WebMods.looksLikeMod(filename, bytes)) {
			net.minecraft.client.web.mods.WebMods.accept(filename, bytes);
			return;
		}
		String problem = whyNotAPack(bytes);
		if (SHADER_PACK.equals(problem)) {
			if (net.minecraft.client.web.shaderpack.ShaderPacks.accept(filename, bytes) == null) {
				net.minecraft.client.web.mods.ModrinthClient.bumpInstallRevision();
				toast("Added shader pack " + filename, "Turn it on in Options > Video Settings > Shader Packs.");
			}
			return;
		}
		if (problem != null) {
			System.out.println("[26.3-web] " + filename + " was not added: " + problem);
			toast("Could not add " + filename, problem);
			return;
		}
		net.minecraft.client.gui.screens.packs.PackSelectionScreen screen = openPackScreen();
		String dir = screen == null ? DIR : screen.packDir().toString();
		try {
			WebSaves.mkdirs(dir);
			WebSaves.writeFile(dir + "/" + name, bytes);
		} catch (Throwable e) {
			System.out.println("[26.3-web] could not store pack " + name + ": " + e);
			toast("Could not add " + filename, "The browser refused to store it (out of space?)");
			return;
		}
		System.out.println("[26.3-web] added pack " + name + " to " + dir + " (" + bytes.length + " bytes)");
		net.minecraft.client.web.mods.ModrinthClient.bumpInstallRevision();

		if (screen != null) {
			screen.reload();
			return;
		}

		Minecraft minecraft = Minecraft.getInstance();
		if (minecraft == null) {
			return;
		}
		PackRepository repository = minecraft.getResourcePackRepository();
		repository.reload();
		String id = "file/" + name;
		if (!repository.getAvailableIds().contains(id)) {
			System.out.println("[26.3-web] " + name + " has no valid pack.mcmeta; left disabled");
			return;
		}
		java.util.List<String> selected = new java.util.ArrayList<>(repository.getSelectedIds());
		if (!selected.contains(id)) {
			selected.add(id);
		}
		repository.setSelected(selected);
		java.util.List<String> previous = java.util.List.copyOf(minecraft.options.resourcePacks);
		minecraft.options.updateResourcePacks(repository);
		if (previous.equals(minecraft.options.resourcePacks)) {
			minecraft.reloadResourcePacks();
		}
	}

	private static void toast(final String title, final String message) {
		Minecraft minecraft = Minecraft.getInstance();
		if (minecraft == null) {
			return;
		}
		net.minecraft.client.gui.components.toasts.SystemToast.addOrUpdate(
			minecraft.gui.toastManager(),
			net.minecraft.client.gui.components.toasts.SystemToast.SystemToastId.PACK_LOAD_FAILURE,
			net.minecraft.network.chat.Component.literal(title),
			net.minecraft.network.chat.Component.literal(message));
	}

	private static final String SHADER_PACK = "This is an OptiFine/Iris shader pack. Add it in Video Settings > Shader Packs.";

	static String whyNotAPack(final byte[] zip) {
		java.util.List<String> names = zipEntryNames(zip);
		if (names == null) {
			return "Not a .zip file. Packs must be zipped.";
		}
		if (names.isEmpty()) {
			return null;
		}
		if (names.contains("pack.mcmeta")
			|| !net.minecraft.server.packs.FilePackResources.findRootPrefix(names).isEmpty()) {
			return null;
		}
		if (net.minecraft.client.web.shaderpack.ShaderPack.findRoot(names) != null) {
			return SHADER_PACK;
		}
		for (String name : names) {
			if (name.equals("fabric.mod.json") || name.equals("META-INF/mods.toml") || name.endsWith(".class")) {
				return "This is a mod, not a pack.";
			}
			if (name.equals("manifest.json")) {
				return "This is a Bedrock Edition pack. Only Java Edition packs work here.";
			}
		}
		return "No pack.mcmeta inside the .zip.";
	}

	private static java.util.List<String> zipEntryNames(final byte[] zip) {
		int end = -1;
		for (int i = zip.length - 22, stop = Math.max(0, zip.length - 22 - 65535); i >= stop; i--) {
			if (zip[i] == 0x50 && zip[i + 1] == 0x4b && zip[i + 2] == 5 && zip[i + 3] == 6) {
				end = i;
				break;
			}
		}
		if (end < 0) {
			return null;
		}
		int count = u16(zip, end + 10);
		long offset = u32(zip, end + 16);
		java.util.List<String> names = new java.util.ArrayList<>();
		if (count == 0xFFFF || offset == 0xFFFFFFFFL) {
			return names;
		}
		int at = (int) offset;
		for (int i = 0; i < count; i++) {
			if (at < 0 || at + 46 > zip.length || u32(zip, at) != 0x02014b50L) {
				return new java.util.ArrayList<>();
			}
			int nameLength = u16(zip, at + 28);
			if (at + 46 + nameLength > zip.length) {
				return new java.util.ArrayList<>();
			}
			names.add(new String(zip, at + 46, nameLength, java.nio.charset.StandardCharsets.UTF_8));
			at += 46 + nameLength + u16(zip, at + 30) + u16(zip, at + 32);
		}
		return names;
	}

	private static int u16(final byte[] b, final int at) {
		return (b[at] & 0xFF) | (b[at + 1] & 0xFF) << 8;
	}

	private static long u32(final byte[] b, final int at) {
		return (u16(b, at) | (long) u16(b, at + 2) << 16) & 0xFFFFFFFFL;
	}

	private static net.minecraft.client.gui.screens.packs.PackSelectionScreen openPackScreen() {
		Minecraft minecraft = Minecraft.getInstance();
		if (minecraft == null) {
			return null;
		}
		return minecraft.gui.screen() instanceof net.minecraft.client.gui.screens.packs.PackSelectionScreen screen
			? screen : null;
	}

	public static String sanitizeFilename(final @Nullable String filename) {
		if (filename == null || filename.isEmpty()) {
			return "pack.zip";
		}
		StringBuilder out = new StringBuilder();
		for (int i = 0; i < filename.length() && out.length() < 64; i++) {
			char c = filename.charAt(i);
			out.append(c == '/' || c == '\\' || c == ':' || c < ' ' ? '_' : c);
		}
		String name = out.toString().trim();
		if (name.isEmpty() || ".".equals(name) || "..".equals(name)) {
			name = "pack";
		}
		return name.toLowerCase(Locale.ROOT).endsWith(".zip") ? name : name + ".zip";
	}

	private static String sanitize(final String filename) {
		return sanitizeFilename(filename);
	}

	@JSFunctor
	private interface PackHandler extends JSObject {
		void pack(String filename, Int8Array data);
	}

	@JSFunctor
	private interface BatchHook extends JSObject {
		void run();
	}

	@JSBody(params = {"onPack", "onBatchStart", "onBatchEnd"}, script = ""
		+ "if (document.getElementById('minecraft-pack-file')) { return; }"
		+ "var input = document.createElement('input');"
		+ "input.type = 'file'; input.accept = '.zip,application/zip';"
		+ "input.id = 'minecraft-pack-file'; input.style.display = 'none';"
		+ "input.onchange = function() {"
		+ "  var f = input.files && input.files[0];"
		+ "  input.value = '';"
		+ "  if (!f) { return; }"
		+ "  var fr = new FileReader();"
		+ "  fr.onload = function() { onPack(f.name, new Int8Array(fr.result)); };"
		+ "  fr.readAsArrayBuffer(f);"
		+ "};"
		+ "document.body.appendChild(input);"
		+ "document.addEventListener('dragover', function(e) { e.preventDefault(); });"
		+ "document.addEventListener('drop', function(e) {"
		+ "  e.preventDefault();"
		+ "  var files = e.dataTransfer && e.dataTransfer.files;"
		+ "  if (!files || !files.length) { return; }"
		+ "  if (files.length === 1) {"
		+ "    var single = files[0];"
		+ "    var sfr = new FileReader();"
		+ "    sfr.onload = function() { onPack(single.name, new Int8Array(sfr.result)); };"
		+ "    sfr.readAsArrayBuffer(single);"
		+ "    return;"
		+ "  }"
		+ "  var loaded = new Array(files.length);"
		+ "  var remaining = files.length;"
		+ "  var finish = function() {"
		+ "    if (--remaining > 0) { return; }"
		+ "    onBatchStart();"
		+ "    try {"
		+ "      for (var j = 0; j < loaded.length; j++) {"
		+ "        if (loaded[j]) { onPack(loaded[j].name, loaded[j].data); }"
		+ "      }"
		+ "    } finally { onBatchEnd(); }"
		+ "  };"
		+ "  function readOne(idx, f) {"
		+ "    var fr = new FileReader();"
		+ "    fr.onload = function() { loaded[idx] = { name: f.name, data: new Int8Array(fr.result) }; finish(); };"
		+ "    fr.onerror = finish;"
		+ "    fr.readAsArrayBuffer(f);"
		+ "  }"
		+ "  for (var i = 0; i < files.length; i++) { readOne(i, files[i]); }"
		+ "});")
	private static native void installFileInput(PackHandler onPack, BatchHook onBatchStart, BatchHook onBatchEnd);

	@JSBody(params = {}, script = ""
		+ "var input = document.getElementById('minecraft-pack-file');"
		+ "if (!input) { console.error('[26.3-web] pack file input missing'); return; }"
		+ "if (navigator.userActivation && !navigator.userActivation.isActive) {"
		+ "  console.error('[26.3-web] the browser will not open a file dialog here: no user activation');"
		+ "}"
		+ "input.click();")
	private static native void clickPicker();
}
