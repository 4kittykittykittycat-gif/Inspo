// minecraft-web by chiikabu (https://github.com/chiikabu)
// Replaced by maz_35: there is no updater. The title screen still asks, and is always told there is nothing.

package net.minecraft.client.web;

public final class WebUpdater {
	private WebUpdater() {
	}

	public static String currentVersion() {
		return "26.3 V2";
	}

	public static boolean isUpdateAvailable() {
		return false;
	}

	public static String availableVersion() {
		return "";
	}

	public static void triggerCheckOnce() {
	}

	public static void openPrompt() {
	}
}
