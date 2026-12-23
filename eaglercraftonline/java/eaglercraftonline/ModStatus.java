package eaglercraftonline;

import java.util.HashMap;
import java.util.Map;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.web.mods.ModrinthClient.ProjectHit;
import net.minecraft.client.web.mods.ModrinthClient.ProjectVersion;
import net.minecraft.network.chat.Component;
import org.jspecify.annotations.Nullable;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;
import org.teavm.jso.typedarrays.Int8Array;

/** Works, Checking, Not tested or Doesn't work: what the mod screens show and allow. The rules are in web/mods-eo.js. */
public final class ModStatus {

    /** state: "works", "checking", "untested" or "no". */
    public record Info(String state, String why) {
        public boolean no() {
            return state.equals("no");
        }

        String label() {
            return switch (state) {
                case "works" -> "Works";
                case "checking" -> "Checking...";
                case "no" -> "Doesn't work";
                default -> "Not tested";
            };
        }

        int color() {
            return switch (state) {
                case "works" -> 0xFF55FF55;
                case "checking" -> 0xFFA0A0A0;
                case "no" -> 0xFFB06060;
                default -> 0xFFFFFF55;
            };
        }
    }

    private static final Map<String, Info> SEEN = new HashMap<>();
    private static int revision;
    private static int shown;

    private ModStatus() {}

    /** Null for anything that isn't a mod (shaders, resource packs). */
    public static @Nullable Info of(@Nullable ProjectHit hit) {
        return hit == null ? null : of(hit, null);
    }

    public static @Nullable Info of(ProjectHit hit, @Nullable ProjectVersion version) {
        if (!"mod".equals(hit.projectType)) {
            return null;
        }
        int now = revision();
        if (now != revision) {
            revision = now;
            SEEN.clear();
        }
        String id = version == null ? "" : version.id;
        return SEEN.computeIfAbsent(hit.id + ":" + id, key -> {
            String[] answer = state(hit.id, hit.slug, id, version == null ? "" : version.sha1).split("\\|", 2);
            return new Info(answer[0], answer.length > 1 ? answer[1] : "");
        });
    }

    private static boolean asked;

    /** Whether the rules are here; asks the page for them the first time. */
    static boolean ready() {
        if (!loaded() && !asked) {
            asked = true;
            load(() -> {});
        }
        return loaded();
    }

    /** "" when one exact file of a project may be added, or why not. */
    static String problem(String project, String version, String sha1) {
        String[] answer = state(project, "", version, sha1).split("\\|", 2);
        return answer[0].equals("no") ? answer.length > 1 ? answer[1] : "Doesn't work here" : "";
    }

    /** True once after something about a mod changed. */
    public static boolean changed() {
        int now = revision();
        boolean different = now != shown;
        shown = now;
        return different;
    }

    /** Starts the quick check of the selected mod. */
    public static void check(@Nullable ProjectHit hit, @Nullable ProjectVersion version) {
        if (hit != null && "mod".equals(hit.projectType)) {
            check(hit.id, hit.slug, hit.title.isEmpty() ? hit.slug : hit.title, version == null ? "" : version.id);
        }
    }

    public static boolean allowed(@Nullable ProjectHit hit, @Nullable ProjectVersion version) {
        Info info = hit == null ? null : of(hit, version);
        return info == null || info.state().equals("works") || info.state().equals("untested");
    }

    /** The Add button for a mod: dark when it can't be added, and pointing at it says why. */
    public static void button(Button button, ProjectHit hit, @Nullable ProjectVersion version, boolean installed) {
        Info info = of(hit, version);
        if (info == null) {
            button.setMessage(Component.literal(installed ? "Reinstall" : "Install"));
            button.active = true;
            return;
        }
        boolean allowed = allowed(hit, version);
        button.active = allowed;
        button.setMessage(Component.literal(allowed ? installed ? "Add again" : "Add mod" : info.label()));
        button.setTooltip(info.why().isEmpty() ? null : Tooltip.create(Component.literal(info.why())));
    }

    /** The tag in a row of the list; returns its width. A mod that can't be added is drawn dark. */
    public static int tag(GuiGraphicsExtractor graphics, Font font, @Nullable ProjectHit hit, int left, int top, int right, int x, int y,
            boolean hovered, int mouseX, int mouseY) {
        Info info = of(hit);
        if (info == null) {
            return 0;
        }
        if (info.no()) {
            graphics.fill(left, top, right, y - 1, 0xA0101010);
            graphics.fill(left, y - 1, x - 4, y + 9, 0xA0101010); // the rest of the picture
        }
        graphics.text(font, info.label(), x, y, info.color());
        if (hovered && !info.why().isEmpty()) {
            graphics.setTooltipForNextFrame(font, Component.literal(info.why()), mouseX, mouseY);
        }
        return font.width(info.label()) + 5;
    }

    /** The last gate, for every file from anywhere: "" or why it isn't added. Null: not known yet, `later` runs when it is. */
    public static @Nullable String refuse(String name, byte[] bytes, Runnable later) {
        if (!loaded()) {
            load(later::run);
            return null;
        }
        return refuse(name, Int8Array.copyFromJavaArray(bytes));
    }

    /** A mod that couldn't start: the list says so from now on. */
    public static void failed(String file) {
        if (ready()) {
            remember(file);
        } else {
            load(() -> remember(file));
        }
    }

    @JSBody(params = "file", script = "var m = window.MinecraftWebModrinth;"
            + " if (m && m.eoRemember) { m.eoRemember(file, 'It could not start on this computer', ''); }")
    private static native void remember(String file);

    @JSFunctor
    private interface Done extends JSObject {
        void run();
    }

    @JSBody(script = "return !!(window.MinecraftWebModrinth && window.MinecraftWebModrinth.eoFileProblem)"
            + " || typeof window.__minecraftEnsureModrinth !== 'function';")
    private static native boolean loaded();

    @JSBody(params = "done", script = "window.__minecraftEnsureModrinth().then(function() { done(); }, function() {});")
    private static native void load(Done done);

    @JSBody(params = {"name", "bytes"}, script = "try { return String(window.MinecraftWebModrinth.eoFileProblem(bytes, name)); }"
            + " catch (e) { return \"This file couldn't be checked\"; }")
    private static native String refuse(String name, Int8Array bytes);

    @JSBody(script = "var m = window.MinecraftWebModrinth; return m && m.eoRevision ? m.eoRevision() : 0;")
    private static native int revision();

    @JSBody(params = {"id", "slug", "version", "sha1"}, script = "var m = window.MinecraftWebModrinth;"
            + " return m && m.eoState ? String(m.eoState(id, slug, version, sha1)) : 'checking|';")
    private static native String state(String id, String slug, String version, String sha1);

    @JSBody(params = {"id", "slug", "title", "version"}, script = "var m = window.MinecraftWebModrinth;"
            + " if (m && m.eoCheck) { m.eoCheck(id, slug, title, version); }")
    private static native void check(String id, String slug, String title, String version);
}
