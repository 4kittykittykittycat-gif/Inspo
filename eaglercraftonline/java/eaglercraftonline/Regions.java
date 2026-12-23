package eaglercraftonline;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;

/** Which of our Wisp servers Java servers are joined through: the page keeps the list and the choice, shared with every version. */
public final class Regions {

    record Region(String name, String url, String players) {}

    private Regions() {}

    static List<Region> list() {
        List<Region> regions = new ArrayList<>();
        for (String line : EoPage.get().call("eoRegionList").split("\n", -1)) {
            String[] part = line.split("\t", -1);
            if (part.length >= 4) {
                regions.add(new Region(part[1], part[2], part[3]));
            }
        }
        return regions;
    }

    /** The region in use. */
    public static String current() {
        return EoPage.get().call("eoWispGet");
    }

    /** Uses the Wisp server at {@code url}; why not, or "". */
    static String choose(String url) {
        return EoPage.get().call("eoWispSet", url);
    }

    static String norm(String url) {
        String text = url.strip().toLowerCase(Locale.ROOT);
        while (text.endsWith("/")) {
            text = text.substring(0, text.length() - 1);
        }
        return text;
    }

    static String currentName() {
        String current = norm(current());
        for (Region region : list()) {
            if (norm(region.url()).equals(current)) {
                return region.name();
            }
        }
        return "New York (NAE)";
    }

    static void flag(GuiGraphicsExtractor graphics, int x, int y) {
        for (int i = 0; i < 8; i++) {
            graphics.fill(x, y + i, x + 14, y + i + 1, (i & 1) == 0 ? 0xFFD03030 : 0xFFFFFFFF);
        }
        graphics.fill(x, y, x + 6, y + 4, 0xFF3C3B6E);
    }

    static void globe(GuiGraphicsExtractor graphics, int x, int y) {
        graphics.fill(x + 2, y, x + 8, y + 10, 0xFF3D8BE0);
        graphics.fill(x, y + 2, x + 10, y + 8, 0xFF3D8BE0);
        graphics.fill(x + 1, y + 1, x + 9, y + 9, 0xFF3D8BE0);
        graphics.fill(x + 2, y + 2, x + 5, y + 5, 0xFF4CC36A);
        graphics.fill(x + 5, y + 5, x + 8, y + 8, 0xFF4CC36A);
    }

    /** The Multiplayer screen's chip in the top left corner: the region in use. */
    static void chip(GuiGraphicsExtractor graphics, Font font, boolean hovered) {
        graphics.fill(4, 3, 146, 31, hovered ? 0xFFC8C8D8 : 0xFF6A6A7A);
        graphics.fill(5, 4, 145, 30, 0xFF202028);
        graphics.fill(4, 3, 6, 31, 0xFF7B4DFF);
        globe(graphics, 11, 12);
        graphics.text(font, "Regions", 27, 6, 0xFFA0A0A0);
        flag(graphics, 27, 18);
        graphics.text(font, currentName(), 44, 18, 0xFFFFFFFF);
    }
}
