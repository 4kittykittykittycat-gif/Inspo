package eaglercraftonline;

import com.mojang.blaze3d.platform.NativeImage;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.network.chat.CommonComponents;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import org.jspecify.annotations.Nullable;

/** The title screen's Realms: the public realms of every version, and Join with Code. */
public final class RealmsScreen extends EoScreen {

    static final String DOMAIN = "eaglerhost.xyz";
    private static final int ROW = 36;
    private static final int ROW_WIDTH = 305;
    private static final int TOP = 48;

    private record Realm(
            String code, String version, String mode, String players, String max, boolean secure, String icon) {}

    private static final Map<String, Identifier> PICTURES = new HashMap<>();

    private @Nullable String selected;
    private double scroll;
    private String answer = "";
    private List<Realm> realms = List.of();
    private @Nullable Button join;

    public RealmsScreen(Screen parent) {
        super(parent, "Realms");
    }

    @Override
    protected void init() {
        join = button(cx() - 154, height - 52, 150, "Join Realm", this::joinSelected);
        button(cx() + 4, height - 52, 150, "Join with Code", () -> minecraft.gui.setScreen(new Code(this)));
        button(
                cx() - 154,
                height - 28,
                150,
                Component.translatable("selectServer.refresh"),
                () -> EoPage.get().call("eoRealmsList", "1"));
        button(cx() + 4, height - 28, 150, CommonComponents.GUI_BACK, this::onClose);
        refresh();
    }

    @Override
    public void tick() {
        refresh();
    }

    private void refresh() {
        String text = EoPage.get().call("eoRealmsList", "");
        if (!text.equals(answer)) {
            answer = text;
            List<Realm> read = new ArrayList<>();
            for (String line : text.split("\n", -1)) {
                String[] p = line.split("\t", -1);
                if (p.length >= 7 && address(p[0]) != null) {
                    read.add(new Realm(p[0].toLowerCase(Locale.ROOT), p[1], p[2], p[3], p[4], p[5].equals("1"), p[6]));
                }
            }
            realms = read;
        }
        Button button = join;
        if (button != null) {
            button.active = realms.stream().anyMatch(realm -> realm.code().equals(selected));
        }
    }

    /** The address players join the realm {@code code} at, or null if it isn't a code. */
    static @Nullable String address(String code) {
        String clean = code.strip().toLowerCase(Locale.ROOT);
        if (clean.endsWith("." + DOMAIN)) {
            clean = clean.substring(0, clean.length() - DOMAIN.length() - 1);
        }
        return clean.matches("[a-z0-9]{3,8}") ? clean + "." + DOMAIN : null;
    }

    /** Asks for the realm's mods first; goes on to {@link #connect} when nothing is missing. */
    static void join(Screen parent, String code) {
        String address = address(code);
        if (address != null) {
            Minecraft.getInstance().gui.setScreen(new RealmModsScreen(parent, address.substring(0, address.indexOf('.'))));
        }
    }

    static void connect(Screen parent, String code) {
        String address = address(code);
        if (address != null) {
            ConnectScreen.startConnecting(
                    parent,
                    Minecraft.getInstance(),
                    ServerAddress.parseString(address),
                    new ServerData("Realm " + address.substring(0, address.indexOf('.')), address, ServerData.Type.OTHER),
                    false,
                    null);
        }
    }

    private void joinSelected() {
        if (selected != null) {
            join(this, selected);
        }
    }

    private int bottom() {
        return height - 62;
    }

    private int left() {
        return cx() - ROW_WIDTH / 2;
    }

    private double maxScroll() {
        return Math.max(0, realms.size() * ROW + 4 - (bottom() - TOP));
    }

    @Override
    public boolean mouseScrolled(double x, double y, double scrollX, double scrollY) {
        scroll = Math.clamp(scroll - scrollY * ROW / 2, 0, maxScroll());
        return true;
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (inside(event.x(), event.y(), left(), TOP, ROW_WIDTH, bottom() - TOP)) {
            int row = (int) Math.floor((event.y() - TOP - 2 + scroll) / ROW);
            if (row >= 0 && row < realms.size()) {
                String code = realms.get(row).code();
                boolean again = code.equals(selected);
                selected = code;
                refresh();
                if (again) {
                    joinSelected();
                }
                return true;
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        scroll = Math.clamp(scroll, 0, maxScroll());
        graphics.fill(0, TOP, width, bottom(), 0x70000000);
        graphics.fill(0, TOP - 1, width, TOP, 0x33FFFFFF);
        graphics.fill(0, bottom(), width, bottom() + 1, 0x33FFFFFF);
        graphics.enableScissor(0, TOP, width, bottom());
        for (int i = 0; i < realms.size(); i++) {
            int y = TOP + 2 + i * ROW - (int) scroll;
            if (y + ROW > TOP && y < bottom()) {
                row(graphics, realms.get(i), left(), y);
            }
        }
        graphics.disableScissor();
        if (maxScroll() > 0) {
            int track = bottom() - TOP;
            int bar = Math.max(32, track * track / (realms.size() * ROW + 4));
            int y = TOP + (int) (scroll * (track - bar) / maxScroll());
            int x = left() + ROW_WIDTH + 12;
            graphics.fill(x, TOP, x + 6, bottom(), 0xFF000000);
            graphics.fill(x, y, x + 6, y + bar, 0xFFC0C0C0);
        }
        super.extractRenderState(graphics, mouseX, mouseY, a);
        centered(graphics, "Realms", 14, WHITE);
        centered(
                graphics,
                fits(
                        "Public realms from every version. Open your own from a world's pause menu.",
                        () -> "Open your own from a world's pause menu."),
                28,
                GRAY);
        if (realms.isEmpty()) {
            centered(graphics, "No public realms right now", cy() - 16, WHITE);
            centered(graphics, "Got a code? Use Join with Code.", cy(), GRAY);
        }
    }

    private void row(GuiGraphicsExtractor graphics, Realm realm, int left, int top) {
        if (realm.code().equals(selected)) {
            graphics.fill(left, top, left + ROW_WIDTH, top + ROW, WHITE);
            graphics.fill(left + 1, top + 1, left + ROW_WIDTH - 1, top + ROW - 1, 0xFF000000);
        }
        int x = left + 2;
        int y = top + 2;
        picture(graphics, realm, x, y);
        if (realm.secure()) {
            graphics.fill(x + 22, y + 15, x + 30, y + 21, 0xFF3A3A3A);
            graphics.fill(x + 24, y + 17, x + 28, y + 21, 0xFF6AC0E0);
            graphics.fill(x + 20, y + 20, x + 32, y + 31, 0xFF5A3A08);
            graphics.fill(x + 21, y + 21, x + 31, y + 30, 0xFFF2B632);
            graphics.fill(x + 25, y + 24, x + 27, y + 28, 0xFF3A2A08);
        }
        graphics.text(font, "Realm " + realm.code(), x + 35, y + 1, WHITE);
        String mode = realm.mode().isEmpty()
                ? ""
                : "  ·  " + realm.mode().substring(0, 1).toUpperCase(Locale.ROOT)
                        + realm.mode().substring(1);
        graphics.text(font, "§7" + realm.version() + mode, x + 35, y + 12, WHITE);
        graphics.text(
                font,
                (realm.secure() ? "§aSecure" : "§6Not secure") + " §8· " + realm.code() + "." + DOMAIN,
                x + 35,
                y + 23,
                WHITE);
        int right = x + ROW_WIDTH - 4;
        String players = "§7" + realm.players() + "§8/§7" + realm.max();
        graphics.text(font, players, right - 15 - font.width(players), y + 1, WHITE);
        for (int bar = 0; bar < 3; bar++) {
            int height = 5 + 2 * bar;
            graphics.fill(right - 12 + 3 * bar, y + 8 - height, right - 10 + 3 * bar, y + 8, 0xFF55FF55);
        }
    }

    /** The realm's own picture, or a small landscape in colors made from its code. */
    private static void picture(GuiGraphicsExtractor graphics, Realm realm, int x, int y) {
        Identifier texture = texture(realm);
        if (texture != null) {
            graphics.blit(RenderPipelines.GUI_TEXTURED, texture, x, y, 0, 0, 32, 32, 32, 32);
            return;
        }
        int sky = (realm.code().hashCode() & 1) == 0 ? 0xFF58C8E8 : 0xFF8C8CF0;
        graphics.fill(x, y, x + 32, y + 32, 0xFF000000);
        graphics.fill(x + 1, y + 1, x + 31, y + 20, sky);
        graphics.fill(x + 6, y + 5, x + 12, y + 11, 0xFFFFF08A);
        graphics.fill(x + 1, y + 18, x + 31, y + 24, 0xFF6AB04A);
        graphics.fill(x + 1, y + 24, x + 31, y + 31, 0xFF7A5230);
    }

    private static @Nullable Identifier texture(Realm realm) {
        if (realm.icon().isEmpty()) {
            return null;
        }
        return PICTURES.computeIfAbsent(realm.icon(), icon -> {
            byte[] rgb = Base64.getDecoder().decode(icon);
            NativeImage image = new NativeImage(32, 32, false);
            for (int i = 0; i < 1024; i++) {
                image.setPixel(
                        i % 32,
                        i / 32,
                        0xFF000000 | (rgb[i * 3] & 255) << 16 | (rgb[i * 3 + 1] & 255) << 8 | rgb[i * 3 + 2] & 255);
            }
            Identifier id = Identifier.fromNamespaceAndPath("eaglercraftonline", "realm/" + PICTURES.size());
            Minecraft.getInstance().getTextureManager().register(id, new DynamicTexture(id::toString, image));
            return id;
        });
    }

    /** Join with Code. */
    private static final class Code extends EoScreen {
        private String code = "";
        private @Nullable Button join;

        Code(Screen parent) {
            super(parent, "Join with Code");
        }

        @Override
        protected void init() {
            EditBox field = new EditBox(font, cx() - 100, cy() - 16, 200, 20, Component.literal("Realm code"));
            field.setMaxLength(32);
            field.setValue(code);
            field.setResponder(value -> {
                code = value;
                update();
            });
            addRenderableWidget(field);
            setInitialFocus(field);
            join = button(cx() - 100, cy() + 22, 98, "Join", () -> join(this, code));
            button(cx() + 2, cy() + 22, 98, CommonComponents.GUI_CANCEL, this::onClose);
            update();
        }

        private void update() {
            Button button = join;
            if (button != null) {
                button.active = address(code) != null;
            }
        }

        @Override
        public boolean keyPressed(KeyEvent event) {
            if (event.isConfirmation() && address(code) != null) {
                RealmsScreen.join(this, code);
                return true;
            }
            return super.keyPressed(event);
        }

        @Override
        public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
            super.extractRenderState(graphics, mouseX, mouseY, a);
            centered(graphics, "Join with Code", cy() - 50, WHITE);
            centered(graphics, "Type the code the host shared with you, like foxmap", cy() - 34, GRAY);
        }
    }
}
