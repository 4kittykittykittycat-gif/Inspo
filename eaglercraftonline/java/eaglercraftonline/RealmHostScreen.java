package eaglercraftonline;

import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.CommonComponents;

/** The pause menu's Realms: opens the world to players of every version, private or public, with Secure Mode. */
public final class RealmHostScreen extends EoScreen {

    /** The realm as the page has it. */
    record Realm(boolean hosting, String code, String players, boolean open, boolean secure, String error) {
        static Realm now() {
            String[] state = EoPage.fields("eoRealmState", 6);
            return new Realm(!state[0].equals("off") && !state[0].isEmpty(), state[1], state[2], state[3].equals("1"),
                    state[4].equals("1"), state[5]);
        }

        String address() {
            return code.isEmpty() ? "" : code + "." + RealmsScreen.DOMAIN;
        }
    }

    /** On unless the host turns it off. */
    private static boolean secure = true;

    private boolean hosting;

    public RealmHostScreen(Screen parent) {
        super(parent, "Realms");
    }

    @Override
    protected void init() {
        hosting = Realm.now().hosting();
        int left = cx() - 100;
        if (hosting) {
            button(left, cy() + 24, 98, "Copy Code", () -> EoPage.get().call("eoCopy", Realm.now().address()));
            button(left + 102, cy() + 24, 98, "Close Realm", () -> EoPage.get().call("eoRealmHostClose"));
            button(left, cy() + 48, 200, "Players & Bans", () -> minecraft.gui.setScreen(new Players(this)));
        } else {
            button(left, cy() - 30, 200, "Secure Mode: " + (secure ? "§aON" : "§cOFF"), () -> {
                secure = !secure;
                rebuildWidgets();
            });
            button(left, cy() + 14, 98, "Private", () -> start(false));
            button(left + 102, cy() + 14, 98, "Public", () -> start(true));
        }
        button(left, Math.min(Math.max(height / 4 + 144, cy() + (hosting ? 72 : 38)), height - 26), 200, CommonComponents.GUI_DONE, this::onClose);
    }

    private static void start(boolean open) {
        RealmModsScreen.offer();
        EoPage.get().call("eoRealmStart", open ? "1" : "", secure ? "1" : "",
                String.valueOf(net.minecraft.SharedConstants.getProtocolVersion()),
                net.minecraft.SharedConstants.getCurrentVersion().name());
    }

    @Override
    public void tick() {
        if (Realm.now().hosting() != hosting) {
            rebuildWidgets();
        }
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        super.extractRenderState(graphics, mouseX, mouseY, a);
        centered(graphics, "Realms", 20, WHITE);
        Realm realm = Realm.now();
        if (!realm.hosting()) {
            centered(graphics, "Let friends join this world", cy() - 70, WHITE);
            centered(
                    graphics,
                    fits(
                            "Private: share a code.   Public: listed in everyone's Realms.",
                            () -> "Private: by code.  Public: listed."),
                    cy() - 56,
                    GRAY);
            centered(
                    graphics,
                    secure
                            ? fits(
                                    "§7Players /register once, then /login each time. Accounts stay with this world.",
                                    () -> "§7Players /register once, then /login.")
                            : fits(
                                    "§eAnyone can join as any name. Turn Secure Mode on for public realms.",
                                    () -> "§eAnyone can join as any name."),
                    cy() - 6,
                    WHITE);
            centered(graphics, realm.error(), cy() + 42, 0xFFFF5555);
            return;
        }
        centered(
                graphics,
                realm.secure() ? "§aSecure Mode on §7– players must /register or /login" : "§eSecure Mode off",
                cy() - 66,
                WHITE);
        centered(
                graphics,
                realm.open()
                        ? "§aPublic realm §7– anyone can find it in Realms"
                        : "§ePrivate realm §7– only people with the code can join",
                cy() - 52,
                WHITE);
        if (realm.code().isEmpty()) {
            centered(graphics, "Opening...", cy() - 22, GRAY);
        } else {
            graphics.pose().pushMatrix();
            graphics.pose().translate(cx(), cy() - 30);
            graphics.pose().scale(3.0F);
            graphics.text(font, realm.code(), -font.width(realm.code()) / 2, 0, WHITE);
            graphics.pose().popMatrix();
        }
        String address = realm.code().isEmpty() ? "..." : realm.address();
        centered(
                graphics,
                fits(
                        "§7Players: §f" + realm.players() + (RealmModsScreen.needed > 0
                                ? "§7   They need your " + RealmModsScreen.needed + (RealmModsScreen.needed == 1 ? " mod" : " mods") + " §f"
                                : "§7   Any version can join, Java too: §f") + address,
                        () -> "§7Players: §f" + realm.players() + "§7   §f" + address),
                cy() + 4,
                WHITE);
    }

    /** Players &amp; Bans. */
    private static final class Players extends EoScreen {
        private static final int TOP = 52;
        private static final int ROW = 22;
        private List<String> guests = List.of();
        private List<String> bans = List.of();
        private int guestRows;
        private int banRows;

        Players(Screen parent) {
            super(parent, "Players & Bans");
        }

        private int bansTop() {
            return TOP + Math.max(1, Math.min(guests.size(), guestRows)) * ROW + 26;
        }

        @Override
        protected void init() {
            guests = WorldRealm.guests();
            bans = WorldRealm.banned();
            int space = Math.max(2, (height - 32 - TOP - 26) / ROW);
            guestRows = Math.max(1, Math.min(5, space - 1));
            banRows = Math.min(4, space - Math.max(1, Math.min(guests.size(), guestRows)));
            for (int i = 0; i < Math.min(guestRows, guests.size()); i++) {
                String name = guests.get(i);
                int y = TOP + i * ROW;
                button(cx() + 2, y, 44, "Kick", () -> WorldRealm.command("kick " + name));
                button(cx() + 48, y, 44, "§cBan", () -> WorldRealm.command("ban " + name));
                button(cx() + 94, y, 64, "Reset login", () -> WorldRealm.command("reset " + name));
            }
            for (int i = 0; i < Math.min(banRows, bans.size()); i++) {
                String name = bans.get(i);
                button(cx() + 48, bansTop() + i * ROW, 110, "Unban", () -> WorldRealm.command("unban " + name));
            }
            button(cx() - 100, height - 28, 200, CommonComponents.GUI_DONE, this::onClose);
        }

        @Override
        public void tick() {
            if (!WorldRealm.guests().equals(guests) || !WorldRealm.banned().equals(bans)) {
                rebuildWidgets();
            }
        }

        @Override
        public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
            super.extractRenderState(graphics, mouseX, mouseY, a);
            int left = cx() - 158;
            centered(graphics, "Players & Bans", 16, WHITE);
            centered(
                    graphics,
                    fits(
                            "Reset login lets a guest who forgot their password /register again.",
                            () -> "Reset login: they /register again."),
                    28,
                    GRAY);
            graphics.text(font, "§lIn your realm", left, TOP - 12, WHITE);
            if (guests.isEmpty()) {
                graphics.text(font, "Nobody has joined yet.", left, TOP + 6, GRAY);
            }
            for (int i = 0; i < Math.min(guestRows, guests.size()); i++) {
                graphics.text(font, guests.get(i), left, TOP + i * ROW + 6, WHITE);
            }
            graphics.text(font, "§lBanned", left, bansTop() - 12, WHITE);
            if (bans.isEmpty()) {
                graphics.text(font, "Nobody is banned.", left, bansTop() + 6, GRAY);
            }
            for (int i = 0; i < Math.min(banRows, bans.size()); i++) {
                graphics.text(font, bans.get(i), left, bansTop() + i * ROW + 6, 0xFFFF5555);
            }
            if (bans.size() > banRows) {
                graphics.text(
                        font,
                        "+" + (bans.size() - banRows) + " more: /realm unban <name>",
                        left + 50,
                        bansTop() - 12,
                        0xFF555555);
            }
        }
    }
}
