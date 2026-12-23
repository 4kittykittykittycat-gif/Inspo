package eaglercraftonline;

import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.resources.language.I18n;
import net.minecraft.network.chat.Component;

/** The main menu's buttons: Singleplayer, Multiplayer, Realms and Mods in full width, Options and Edit Profile below. */
public final class TitleLayout {
	private static final int ROW = 24, GAP = 12, TOP = 84;

	private TitleLayout() {
	}

	public static void apply(final Screen screen) {
		AbstractWidget single = find(screen, I18n.get("menu.singleplayer")), multi = find(screen, I18n.get("menu.multiplayer"));
		AbstractWidget realms = find(screen, "Realms"), mods = find(screen, "Mods...");
		AbstractWidget options = find(screen, I18n.get("menu.options")), profile = find(screen, "Edit Profile");
		if (single == null || multi == null || realms == null || mods == null || options == null || profile == null) {
			return;
		}
		// The two lines of text at the bottom stay free, and so does the logo.
		int gap = GAP, height = 4 * ROW + 20, room = screen.height - 24;
		int y = Math.min(screen.height / 4 + 48, room - height - gap);
		if (y < TOP) {
			gap = Math.max(0, gap - (TOP - y));
			y = Math.max(Math.min(TOP, room - height - gap), 0);
		}
		int x = screen.width / 2 - 100, order = 0;
		for (AbstractWidget wide : new AbstractWidget[] {single, multi, realms, mods}) {
			place(wide, x, y, 200, order++);
			y += ROW;
		}
		mods.setMessage(Component.literal("Mods"));
		place(options, x, y + gap, 98, order++);
		place(profile, x + 102, y + gap, 98, order);
	}

	private static void place(final AbstractWidget button, final int x, final int y, final int width, final int order) {
		button.setX(x);
		button.setY(y);
		button.setWidth(width);
		button.setTabOrderGroup(order);
	}

	private static AbstractWidget find(final Screen screen, final String text) {
		for (GuiEventListener child : screen.children()) {
			if (child instanceof Button button && text.equals(button.getMessage().getString())) {
				return button;
			}
		}
		return null;
	}
}
