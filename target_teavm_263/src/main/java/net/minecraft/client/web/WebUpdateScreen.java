// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import net.minecraft.ChatFormatting;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.FittingMultiLineTextWidget;
import net.minecraft.client.gui.components.StringWidget;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.layouts.HeaderAndFooterLayout;
import net.minecraft.client.gui.layouts.LayoutSettings;
import net.minecraft.client.gui.layouts.LinearLayout;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;

/**
 * The update prompt as a screen of the game: what changed since the running version, and the choice
 * to update, to leave it for later, or not to be asked again for this version.
 */
public class WebUpdateScreen extends Screen {
	private static final Component TITLE = Component.literal("Update Available");
	private static final Component NOTE = Component.literal("Reopen this from the main menu's corner button.");
	private static final int HEADER_HEIGHT = 44;
	private static final int FOOTER_HEIGHT = 52;
	private static final int MAX_TEXT_WIDTH = 360;
	private static final int MAX_LINES = 300;
	private static final int MAX_LINE_CHARS = 300;
	private static final int BUTTON_WIDTH = 100;
	private static final int BUTTON_GAP = 8;

	private final Screen lastScreen;
	private final HeaderAndFooterLayout layout = new HeaderAndFooterLayout(this, HEADER_HEIGHT, FOOTER_HEIGHT);
	private FittingMultiLineTextWidget changes;
	private StringWidget note;
	private Button updateButton;
	private Button laterButton;
	private Button ignoreButton;
	private String shownNote = "";

	public WebUpdateScreen(final Screen lastScreen) {
		super(TITLE);
		this.lastScreen = lastScreen;
	}

	@Override
	protected void init() {
		String latest = clean(WebUpdater.availableVersion());
		String date = clean(WebUpdater.releaseDate());
		String versions = "v" + clean(WebUpdater.currentVersion()) + " -> v" + latest + (date.isEmpty() ? "" : "  -  released " + date);

		LinearLayout header = this.layout.addToHeader(LinearLayout.vertical().spacing(4));
		header.addChild(new StringWidget(this.title, this.font), LayoutSettings::alignHorizontallyCenter);
		header.addChild(new StringWidget(Component.literal(versions).withStyle(ChatFormatting.GRAY), this.font), LayoutSettings::alignHorizontallyCenter);

		this.changes = this.layout.addToContents(
			new FittingMultiLineTextWidget(0, 0, this.textWidth(), this.textHeight(), changelog(), this.font));

		LinearLayout footer = this.layout.addToFooter(LinearLayout.vertical().spacing(5));
		this.shownNote = "";
		this.note = footer.addChild(new StringWidget(NOTE.copy().withStyle(ChatFormatting.DARK_GRAY), this.font), LayoutSettings::alignHorizontallyCenter);
		LinearLayout buttons = footer.addChild(LinearLayout.horizontal().spacing(BUTTON_GAP), LayoutSettings::alignHorizontallyCenter);
		int buttonWidth = this.buttonWidth();
		this.updateButton = buttons.addChild(
			Button.builder(Component.literal(WebUpdater.isOffline() ? "Download Update" : "Update Now"), button -> this.update()).width(buttonWidth).build());
		this.laterButton = buttons.addChild(Button.builder(Component.literal("Later"), button -> this.onClose()).width(buttonWidth).build());
		this.ignoreButton = buttons.addChild(
			Button.builder(Component.literal("Ignore"), button -> this.ignore())
				.width(buttonWidth)
				.tooltip(Tooltip.create(Component.literal("Do not ask again for v" + latest)))
				.build());

		this.layout.visitWidgets(this::addRenderableWidget);
		this.repositionElements();
	}

	private int textWidth() {
		return Math.max(120, Math.min(MAX_TEXT_WIDTH, this.width - 40));
	}

	private int textHeight() {
		return Math.max(40, this.height - HEADER_HEIGHT - FOOTER_HEIGHT - 8);
	}

	/** Three buttons side by side, narrower on a narrow screen so that none is cut off. */
	private int buttonWidth() {
		return Math.max(50, Math.min(BUTTON_WIDTH, (this.width - 16 - 2 * BUTTON_GAP) / 3));
	}

	@Override
	protected void repositionElements() {
		if (this.changes != null) {
			this.changes.setWidth(this.textWidth());
			this.changes.setHeight(this.textHeight());
			// A short list gets a box of its own height, in the middle of the screen.
			this.changes.minimizeHeight();
		}
		if (this.note != null) {
			this.note.setMaxWidth(Math.max(60, this.width - 20));
		}
		int buttonWidth = this.buttonWidth();
		if (this.updateButton != null) {
			this.updateButton.setWidth(buttonWidth);
		}
		if (this.laterButton != null) {
			this.laterButton.setWidth(buttonWidth);
		}
		if (this.ignoreButton != null) {
			this.ignoreButton.setWidth(buttonWidth);
		}
		this.layout.arrangeElements();
	}

	@Override
	public void tick() {
		super.tick();
		// What the update is doing, once it was started.
		String now = clean(WebUpdater.statusNote());
		if (this.note != null && !now.equals(this.shownNote)) {
			this.shownNote = now;
			this.note.setMessage(now.isEmpty()
				? NOTE.copy().withStyle(ChatFormatting.DARK_GRAY)
				: Component.literal(now).withStyle(ChatFormatting.YELLOW));
			this.repositionElements();
		}
	}

	private void update() {
		if (this.updateButton != null && !WebUpdater.isOffline()) {
			// The page reloads in a moment.
			this.updateButton.active = false;
		}
		WebUpdater.applyUpdate();
	}

	private void ignore() {
		WebUpdater.ignoreUpdate();
		this.onClose();
	}

	@Override
	public void onClose() {
		this.minecraft.gui.setScreen(this.lastScreen);
	}

	/** Text that came from the update feed, made plain: no formatting codes, no control characters, not endless. */
	private static String clean(final String raw) {
		if (raw == null || raw.isEmpty()) {
			return "";
		}
		StringBuilder out = new StringBuilder(Math.min(raw.length(), MAX_LINE_CHARS));
		boolean cut = false;
		for (int i = 0; i < raw.length(); i++) {
			char c = raw.charAt(i);
			if (c == '\u00a7') {
				// A formatting code is the sign and the character after it.
				i++;
				continue;
			}
			if (c == '\t') {
				c = ' ';
			}
			if (c < ' ' || c == 0x7F) {
				continue;
			}
			if (out.length() >= MAX_LINE_CHARS) {
				cut = true;
				break;
			}
			out.append(c);
		}
		String text = out.toString().trim();
		return cut ? text + "..." : text;
	}

	private static Component changelog() {
		MutableComponent text = Component.empty();
		String raw = WebUpdater.changelog();
		int lines = 0;
		for (String line : (raw == null ? "" : raw).split("\n")) {
			if (line.length() < 2 || lines >= MAX_LINES) {
				continue;
			}
			String rest = clean(line.substring(1));
			if (rest.isEmpty()) {
				continue;
			}
			if (line.charAt(0) == '#') {
				if (lines > 0) {
					text.append("\n\n");
				}
				text.append(Component.literal(rest).withStyle(ChatFormatting.WHITE));
			} else {
				if (lines > 0) {
					text.append("\n");
				}
				text.append(Component.literal("- " + rest).withStyle(ChatFormatting.GRAY));
			}
			lines++;
		}
		if (lines == 0) {
			text.append(Component.literal("Includes bug fixes and performance updates.").withStyle(ChatFormatting.GRAY));
		}
		return text;
	}
}
