package eaglercraftonline;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.CommonComponents;

/** Regions: New York or Los Angeles. */
public final class RegionsScreen extends EoScreen {

    private static final int CARD_WIDTH = 260;
    private static final int CARD_HEIGHT = 37;

    public RegionsScreen(Screen parent) {
        super(parent, "Regions");
    }

    @Override
    protected void init() {
        button(cx() - 100, height - 28, 200, CommonComponents.GUI_DONE, this::onClose);
    }

    private static int cardTop(int i) {
        return 56 + i * (CARD_HEIGHT + 7);
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        var regions = Regions.list();
        for (int i = 0; i < regions.size(); i++) {
            if (inside(event.x(), event.y(), cx() - CARD_WIDTH / 2, cardTop(i), CARD_WIDTH, CARD_HEIGHT)) {
                Regions.choose(regions.get(i).url());
                net.minecraft.client.gui.components.AbstractWidget.playButtonClickSound(minecraft.getSoundManager());
                return true;
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        super.extractRenderState(graphics, mouseX, mouseY, a);
        int x = cx() - (font.width("Regions") + 14) / 2;
        Regions.globe(graphics, x, 14);
        graphics.text(font, "Regions", x + 14, 15, WHITE);
        centered(
                graphics,
                fits(
                        "Java servers connect through this region. Pick the one closest to you.",
                        () -> "Pick the region closest to you."),
                31,
                GRAY);
        String current = Regions.norm(Regions.current());
        var regions = Regions.list();
        for (int i = 0; i < regions.size(); i++) {
            Regions.Region region = regions.get(i);
            int left = cx() - CARD_WIDTH / 2;
            int top = cardTop(i);
            boolean selected = Regions.norm(region.url()).equals(current);
            boolean hovered = inside(mouseX, mouseY, left, top, CARD_WIDTH, CARD_HEIGHT);
            card(graphics, left, top, selected ? 0xFF3CCB7F : hovered ? 0xFFC8C8D8 : 0xFF8A8A9A);
            if (!selected) {
                graphics.fill(left, top, left + 2, top + CARD_HEIGHT, 0xFF7B4DFF);
            }
            Regions.flag(graphics, left + 11, top + 9);
            graphics.text(font, region.name(), left + 33, top + 8, WHITE);
            graphics.text(font, "United States  ·  Wisp", left + 33, top + 22, 0xFF9A9AAA);
            String players = (region.players().equals("-") ? "–" : region.players()) + " players today";
            int right = left + CARD_WIDTH - 10;
            graphics.text(font, players, right - font.width(players), top + 22, 0xFF9A9AAA);
            graphics.fill(
                    right - font.width(players) - 8, top + 24, right - font.width(players) - 4, top + 28, 0xFF8A8AAA);
            if (selected) {
                graphics.text(font, "Selected", right - font.width("Selected"), top + 8, 0xFF3CCB7F);
            }
        }
    }

    private static void card(GuiGraphicsExtractor graphics, int x, int y, int border) {
        int right = x + CARD_WIDTH;
        int bottom = y + CARD_HEIGHT;
        graphics.fill(x, y, right, y + 1, border);
        graphics.fill(x, bottom - 1, right, bottom, border);
        graphics.fill(x, y + 1, x + 1, bottom - 1, border);
        graphics.fill(right - 1, y + 1, right, bottom - 1, border);
        graphics.fill(x + 1, y + 1, right - 1, bottom - 1, 0xC0302838);
    }
}
