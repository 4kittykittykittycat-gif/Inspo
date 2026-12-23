// minecraft-web by chiikabu (https://github.com/chiikabu)
// Replaced by maz_35: the title screen's own lines. The game's title screen calls these three.

package net.minecraft.client.web;

import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.PlainTextButton;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

public final class CreditsScreen {
	private CreditsScreen() {
	}

	public static void install() {
	}

	public static PlainTextButton authorButton(final Screen parent, final Font font, final int height) {
		PlainTextButton none = new PlainTextButton(-100, -100, 0, 0, Component.empty(), button -> {
		}, font);
		none.visible = false;
		none.active = false;
		return none;
	}

	public static Button.OnPress guard(final Screen screen, final Button.OnPress action) {
		return action;
	}

	public static void line(final GuiGraphicsExtractor graphics, final Font font, final int height, final int color) {
		eaglercraftonline.EaglercraftOnline.titleLines(graphics, font, height, color);
	}
}
