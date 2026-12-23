package eaglercraftonline;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.ChatComponent;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Player;

/** What the hooks in Webcraft's own code call (see apply.py). */
public final class EaglercraftOnline {

    private static long lastTick;
    private static boolean asked;
    private static boolean hooked;
    private static int noButtons;

    private EaglercraftOnline() {}

    /** Every frame; the work is done 20 times a second. */
    public static void frame(Minecraft minecraft) {
        long now = System.nanoTime();
        if (now - lastTick < 50_000_000L) {
            // a guest's bytes don't wait for the next tick
            WorldRealm.pump();
            return;
        }
        lastTick = now;
        EoAccounts.tick(minecraft);
        WorldRealm.tick(minecraft);
        WorldGuard.tick(minecraft);
        if (!hooked) {
            hooked = true;
            ChatComponent.eoTag = ChromiumTag::chat;
            Player.eoTag = ChromiumTag::before;
        }
        ChromiumTag.tick(minecraft);
        // a mod that breaks the main menu would leave nothing to click, on every start
        noButtons = minecraft.gui.screen() instanceof TitleScreen menu && minecraft.gui.overlay() == null && menu.children().isEmpty() ? noButtons + 1 : 0;
        if (noButtons == 40) {
            broken();
        }
        if (!asked && minecraft.gui.screen() instanceof TitleScreen title && minecraft.gui.overlay() == null) {
            asked = true;
            String realm = EoPage.get().call("eoJoinNow");
            if (!realm.isEmpty()) {
                RealmsScreen.join(title, realm);
            }
        }
    }

    /** A mod stopped the menu or the picture: true when the page starts again without it. */
    public static boolean broken() {
        return EoPage.get().call("eoMenuBroken").equals("1");
    }

    /** The title screen's bottom left. */
    public static void titleLines(GuiGraphicsExtractor graphics, Font font, int height, int color) {
        graphics.text(font, "Made by maz_35", 2, height - 20, color);
        graphics.text(font, "Eaglercraft Live Mods 26.3 V2", 2, height - 10, color);
    }

    /** The Multiplayer screen's Regions chip. */
    public static AbstractWidget regionsChip(Screen screen) {
        return new Chip(screen);
    }

    private static final class Chip extends AbstractWidget {
        private final Screen screen;

        Chip(Screen screen) {
            super(4, 3, 142, 28, Component.literal("Regions"));
            this.screen = screen;
        }

        @Override
        protected void extractWidgetRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
            Regions.chip(graphics, Minecraft.getInstance().font, isHovered());
        }

        @Override
        public void onClick(MouseButtonEvent event, boolean doubleClick) {
            Minecraft.getInstance().gui.setScreen(new RegionsScreen(screen));
        }

        @Override
        protected void updateWidgetNarration(NarrationElementOutput output) {
            defaultButtonNarrationText(output);
        }
    }
}
