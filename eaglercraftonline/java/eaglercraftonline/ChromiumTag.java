package eaglercraftonline;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FontDescription;
import net.minecraft.network.chat.Style;
import net.minecraft.resources.Identifier;
import org.jspecify.annotations.Nullable;

/**
 * The Chromium tag: the logo before the names of people on this server who play on Chromium Client, in the tab list, in
 * chat and over heads. Red for the owner, pink for media, gray for others. The page asks the account server who is here
 * ({@code eo.ts}); a private realm's code never leaves it.
 */
public final class ChromiumTag {

    private static final Map<String, Component> LOGOS = Map.of(
            "owner", logo("\uE001"),
            "media", logo("\uE002"),
            "player", logo("\uE003"));

    private static Map<String, String> here = Map.of();
    private static String answer = "";
    private static int ticks;

    private ChromiumTag() {}

    private static Component logo(String glyph) {
        return Component.literal(glyph)
                .withStyle(Style.EMPTY
                        .withFont(new FontDescription.Resource(
                                Identifier.fromNamespaceAndPath("minecraft", "eo_chromium_tag")))
                        .withColor(0xFFFFFF)
                        .withItalic(false)
                        .withoutShadow());
    }

    static void tick(Minecraft minecraft) {
        if (ticks++ % 10 != 0) {
            return;
        }
        String address = "";
        if (minecraft.player != null) {
            ServerData server = minecraft.getCurrentServer();
            address = server != null ? server.ip : RealmHostScreen.Realm.now().address();
        }
        String text = EoPage.get().call("eoTag", address, EoAccounts.playerName());
        if (text.equals(answer)) {
            return;
        }
        answer = text;
        Map<String, String> read = new HashMap<>();
        for (String line : text.split("\n", -1)) {
            int colon = line.indexOf(':');
            if (colon > 0) {
                read.put(line.substring(0, colon), line.substring(colon + 1));
            }
        }
        here = read;
    }

    /** The logo for {@code name}, or null if they aren't known to play on Chromium Client. */
    public static @Nullable Component of(@Nullable String name) {
        if (name == null || here.isEmpty()) {
            return null;
        }
        String kind = here.get(name.toLowerCase(Locale.ROOT));
        return kind == null ? null : LOGOS.get(kind);
    }

    /** {@code shown} with {@code name}'s logo before it, or {@code shown}. */
    public static Component before(@Nullable String name, Component shown) {
        Component logo = of(name);
        return logo == null ? shown : Component.empty().append(logo).append(" ").append(shown);
    }

    /** A chat line with the logo before it when its sender has one: "&lt;name&gt; ..." or "[rank] name: ...". */
    public static Component chat(Component message) {
        return here.isEmpty() ? message : before(sender(message.getString()), message);
    }

    static @Nullable String sender(String line) {
        int start = -1;
        for (int i = 0; i < Math.min(line.length(), 80); i++) {
            char c = line.charAt(i);
            boolean part = c == '_' || Character.isLetterOrDigit(c) && c < 128;
            if (part && start < 0) {
                start = i;
            } else if (!part && start >= 0) {
                if (c == '>' || c == ':' || c == '»') {
                    return line.substring(start, i);
                }
                start = -1;
            }
        }
        return null;
    }
}
