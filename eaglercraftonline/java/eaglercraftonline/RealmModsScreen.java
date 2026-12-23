package eaglercraftonline;

import java.util.ArrayList;
import java.util.List;
import net.minecraft.SharedConstants;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.web.LanGate;
import net.minecraft.client.web.WebWorkerLifecycle;
import net.minecraft.client.web.mods.ModrinthClient;
import net.minecraft.client.web.mods.WebMods;
import net.minecraft.network.chat.CommonComponents;
import org.jspecify.annotations.Nullable;

/** Before joining a realm: which of the host's mods are missing here, and adding the ones that work. */
final class RealmModsScreen extends EoScreen {

    private record Missing(LanGate.LanModItem mod, String file, String why) {}

    private static final int TOP = 62;
    private static final int ROW = 14;

    /** How many of the host's mods a guest has to have. */
    static int needed;

    private final String code;
    private final List<Missing> missing = new ArrayList<>();
    private boolean blocked;
    private boolean known;
    private boolean busy;
    private String status = "";
    private @Nullable Button add;

    RealmModsScreen(Screen parent, String code) {
        super(parent, "Joining realm");
        this.code = code;
    }

    /** The host's list, for guests who ask. */
    static void offer() {
        LanGate.LanModManifest mods = WebWorkerLifecycle.buildCurrentLanManifest();
        needed = 0;
        for (LanGate.LanModItem mod : mods.mods) {
            needed += mods.modded && mod.clientRequired && !mod.serverOnly ? 1 : 0;
        }
        EoPage.get().call("eoRealmModsSet", mods.modded ? mods.canonicalJson : "");
    }

    private static String ask(String code, boolean again) {
        return EoPage.get().call("eoRealmMods", code, String.valueOf(SharedConstants.getProtocolVersion()),
                SharedConstants.getCurrentVersion().name(), again ? "1" : "");
    }

    @Override
    protected void init() {
        if (!known) {
            button(cx() - 100, height - 28, 200, CommonComponents.GUI_CANCEL, this::onClose);
            return;
        }
        int count = missing.size();
        add = button(cx() - 154, height - 28, 150, "Add " + count + (count == 1 ? " mod" : " mods") + " and join", this::add);
        add.active = !blocked && !busy;
        button(cx() + 4, height - 28, 150, CommonComponents.GUI_BACK, this::onClose);
    }

    @Override
    public void tick() {
        if (known || !ModStatus.ready()) {
            return;
        }
        String answer = ask(code, false);
        if (answer.isEmpty()) {
            return;
        }
        known = true;
        LanGate.LanModManifest mods = answer.equals("-") ? null : LanGate.LanModManifest.parseJson(answer);
        if (mods != null) {
            compare(mods);
        }
        if (missing.isEmpty()) {
            RealmsScreen.connect(parent, code);
            return;
        }
        rebuildWidgets();
    }

    private void compare(LanGate.LanModManifest mods) {
        for (LanGate.LanModItem mod : mods.mods) {
            if (mod.serverOnly || !mod.clientRequired || !mod.safeFilename) {
                continue;
            }
            WebMods.InstalledMod have = null;
            for (WebMods.InstalledMod here : WebMods.listMods()) {
                if (here.file.equalsIgnoreCase(mod.filename) || !mod.id.isEmpty() && mod.id.equalsIgnoreCase(here.info.id)) {
                    have = here;
                }
            }
            if (have != null && have.enabled) {
                continue;
            }
            String why = have != null ? "" : ModStatus.problem(mod.projectId, mod.versionId, mod.sha1);
            if (have == null && why.isEmpty() && !(mod.isDownloadable() && mod.validHash && mod.trustedSource)) {
                why = "Only the host has this file";
            }
            blocked |= !why.isEmpty();
            missing.add(new Missing(mod, have == null ? "" : have.file, why));
        }
    }

    private void add() {
        busy = true;
        status = "Adding...";
        rebuildWidgets();
        List<ModrinthClient.SyncModSpec> files = new ArrayList<>();
        for (Missing one : missing) {
            LanGate.LanModItem mod = one.mod();
            if (one.file().isEmpty()) {
                files.add(new ModrinthClient.SyncModSpec(mod.projectId, mod.id, mod.versionId, mod.name, mod.filename, mod.downloadUrl,
                        mod.sha1, mod.sha512, mod.size, true));
            }
        }
        ModrinthClient.installVerifiedModList(files, true, (label, step, steps, loaded, total) -> status = label == null ? "Adding..." : label, (ok, message) -> {
            if (!ok) {
                busy = false;
                status = message == null || message.isEmpty() ? "The mods couldn't be added." : message;
                rebuildWidgets();
                return;
            }
            for (Missing one : missing) {
                if (!one.file().isEmpty()) {
                    WebMods.setEnabled(one.file(), true);
                }
            }
            // Mods start with the page: it loads again, and the join goes on by itself.
            EoPage.get().call("eoJoinLater", code);
            WebMods.reloadNow();
        });
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        super.extractRenderState(graphics, mouseX, mouseY, a);
        centered(graphics, "Realm " + code, 16, WHITE);
        if (!known) {
            centered(graphics, "Asking which mods it needs...", cy() - 4, GRAY);
            return;
        }
        centered(graphics, "You need the host's mods to join:", 34, WHITE);
        int y = TOP;
        int left = cx() - Math.min(150, width / 2 - 10);
        int right = 2 * cx() - left;
        for (Missing one : missing) {
            if (y > height - 60) {
                break;
            }
            String name = one.mod().name.isEmpty() ? one.mod().filename : one.mod().name;
            String note = one.why().isEmpty() ? one.file().isEmpty() ? "Can be added" : "Turned off here" : one.why();
            graphics.text(font, font.plainSubstrByWidth(name, 130), left, y, WHITE);
            String shown = font.plainSubstrByWidth(note, right - left - 136);
            graphics.text(font, shown, right - font.width(shown), y, one.why().isEmpty() ? 0xFF55FF55 : 0xFFFF7070);
            y += ROW;
        }
        String below = !status.isEmpty() ? status
                : blocked ? "This realm can't be joined: some of its mods can't be added here."
                : "The game loads again, then joins by itself.";
        centered(graphics, font.plainSubstrByWidth(below, width - 10), height - 44, blocked ? 0xFFFF7070 : GRAY);
    }
}
