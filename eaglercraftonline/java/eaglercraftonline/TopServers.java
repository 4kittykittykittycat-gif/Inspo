package eaglercraftonline;

import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.multiplayer.ServerSelectionList;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;

/** The servers picked on the site, below the player's own in Multiplayer. They can't be edited, moved or removed. */
public final class TopServers {

    private TopServers() {}

    /** The rows, for the list's next refresh. */
    public static void add(ServerSelectionList list, Screen screen, List<ServerSelectionList.Entry> rows) {
        String text = EoPage.get().call("eoTopServers");
        if (text.isEmpty()) {
            return;
        }
        rows.add(new Header());
        for (String line : text.split("\n", -1)) {
            String[] part = line.split("\t", -1);
            if (part.length == 2) {
                rows.add(new Row(list, screen, part[0], part[1]));
            }
        }
    }

    private static final class Header extends ServerSelectionList.Entry {
        @Override
        public void extractContent(GuiGraphicsExtractor graphics, int mouseX, int mouseY, boolean hovered, float a) {
            Font font = Minecraft.getInstance().font;
            int x = getContentX() + 2;
            int y = getContentBottom() - 12;
            graphics.text(font, "Top servers", x, y, 0xFFFFC54A);
            graphics.fill(x + font.width("Top servers") + 6, y + 4, getContentRight() - 4, y + 5, 0x40FFFFFF);
        }

        @Override
        public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
            return false;
        }

        @Override
        public Component getNarration() {
            return Component.literal("Top servers");
        }

        @Override
        protected boolean matches(ServerSelectionList.Entry other) {
            return other instanceof Header;
        }

        @Override
        public void join() {}
    }

    private static final class Row extends ServerSelectionList.Entry {
        private final ServerSelectionList list;
        private final Screen screen;
        private final String name;
        private final String address;

        Row(ServerSelectionList list, Screen screen, String name, String address) {
            this.list = list;
            this.screen = screen;
            this.name = name;
            this.address = address;
        }

        @Override
        public void extractContent(GuiGraphicsExtractor graphics, int mouseX, int mouseY, boolean hovered, float a) {
            Font font = Minecraft.getInstance().font;
            int x = getContentX();
            int y = getContentY();
            if (hovered) {
                graphics.fill(x, y, getContentRight(), getContentBottom(), 0x16FFFFFF);
            }
            graphics.text(font, name, x + 6, y + 6, 0xFFFFFFFF);
            graphics.text(font, address, x + 6, y + 18, 0xFF9A9A9A);
        }

        @Override
        public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
            list.setSelected(this);
            if (doubleClick) {
                join();
            }
            return true;
        }

        @Override
        public Component getNarration() {
            return Component.literal(name);
        }

        @Override
        protected boolean matches(ServerSelectionList.Entry other) {
            return other instanceof Row row && row.address.equals(address);
        }

        @Override
        public void join() {
            ConnectScreen.startConnecting(screen, Minecraft.getInstance(), ServerAddress.parseString(address),
                    new ServerData(name, address, ServerData.Type.OTHER), false, null);
        }
    }
}
