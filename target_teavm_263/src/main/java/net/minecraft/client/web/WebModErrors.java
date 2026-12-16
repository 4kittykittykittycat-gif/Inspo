// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.GenericMessageScreen;
import net.minecraft.client.gui.screens.LevelLoadingScreen;
import net.minecraft.client.gui.screens.ProgressScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import org.teavm.jso.JSBody;

/**
 * TeaVM bridge to {@code window.MinecraftWeb.modFailures} (minecraft-web-shell.js).
 * Queued mod diagnostics never render over the loading splash screen; once the game
 * reaches the title screen or another safe UI screen, they open as a native Minecraft
 * popup ({@link WebModErrorsScreen}).
 */
public final class WebModErrors {
	private static int frameSkip;

	private WebModErrors() {
	}

	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  return !!(mf && typeof mf.hasPending === 'function' && mf.hasPending());"
		+ "} catch (e) { return false; }")
	public static native boolean hasPending();

	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  return mf && typeof mf.count === 'function' ? (mf.count() | 0) : 0;"
		+ "} catch (e) { return 0; }")
	public static native int count();

	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  return !!(mf && typeof mf.overflowed === 'function' && mf.overflowed());"
		+ "} catch (e) { return false; }")
	public static native boolean overflowed();

	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  return mf && typeof mf.revision === 'function' ? (mf.revision() | 0) : 0;"
		+ "} catch (e) { return 0; }")
	public static native int revision();

	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  if (mf && typeof mf.markShown === 'function') { mf.markShown(); }"
		+ "} catch (e) {}")
	public static native void markShown();

	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  if (mf && typeof mf.clear === 'function') { mf.clear(); }"
		+ "} catch (e) {}")
	public static native void clear();

	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  return mf && typeof mf.report === 'function' ? String(mf.report() || '') : '';"
		+ "} catch (e) { return ''; }")
	public static native String reportText();

	/**
	 * Encodes queued errors as records separated by {@code \u001e}, with fields
	 * {@code mod\u001fside\u001fstage\u001fdetail}. Control characters are already stripped by shell.js.
	 */
	@JSBody(script = ""
		+ "try {"
		+ "  var mf = window.MinecraftWeb && window.MinecraftWeb.modFailures;"
		+ "  var list = mf && typeof mf.items === 'function' ? mf.items() : null;"
		+ "  if (!list || !list.length) { return ''; }"
		+ "  var out = [];"
		+ "  for (var i = 0; i < list.length; i++) {"
		+ "    var it = list[i];"
		+ "    if (!it) { continue; }"
		+ "    out.push("
		+ "      String(it.mod || '') + '\\u001f'"
		+ "      + String(it.side || '') + '\\u001f'"
		+ "      + String(it.stage || '') + '\\u001f'"
		+ "      + String(it.detail || '')"
		+ "    );"
		+ "  }"
		+ "  return out.join('\\u001e');"
		+ "} catch (e) { return ''; }")
	public static native String encodedItems();

	@JSBody(params = { "text" }, script = ""
		+ "try {"
		+ "  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {"
		+ "    navigator.clipboard.writeText(text).catch(function () {});"
		+ "    return true;"
		+ "  }"
		+ "} catch (e) {}"
		+ "return false;")
	private static native boolean jsWriteClipboard(String text);

	public static String copyReport(final Minecraft minecraft) {
		String report = reportText();
		if (report == null || report.isEmpty()) {
			return "No mod error report to copy.";
		}
		if (minecraft != null && minecraft.keyboardHandler != null) {
			try {
				minecraft.keyboardHandler.setClipboard(report);
			} catch (Throwable ignored) {
			}
		}
		jsWriteClipboard(report);
		return "Report copied. Review it before sharing.";
	}

	private static boolean isBlockedScreen(final Screen screen) {
		return screen instanceof WebModErrorsScreen
			|| screen instanceof WebUpdateScreen
			|| screen instanceof LevelLoadingScreen
			|| screen instanceof GenericMessageScreen
			|| screen instanceof ProgressScreen
			|| screen instanceof ConnectScreen;
	}

	/**
	 * Opens the native mod error screen once the game has finished loading and is not
	 * displaying a splash, resource reload overlay, or world-transition screen.
	 */
	public static void onFrame(final Minecraft minecraft) {
		if (minecraft == null || minecraft.gui == null || (++frameSkip & 15) != 0) {
			return;
		}
		if (!minecraft.isGameLoadFinished() || minecraft.gui.overlay() != null
				|| net.minecraft.client.web.mods.WebMods.engineStartPending()) {
			return;
		}
		Screen now = minecraft.gui.screen();
		if (isBlockedScreen(now)) {
			return;
		}
		if (now == null && minecraft.level == null) {
			return;
		}
		if (hasPending()) {
			markShown();
			minecraft.gui.setScreen(new WebModErrorsScreen(now));
		}
	}
}
