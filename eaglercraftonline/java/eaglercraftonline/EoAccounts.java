package eaglercraftonline;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import net.minecraft.client.Minecraft;
import net.minecraft.client.User;
import net.minecraft.client.resources.DefaultPlayerSkin;
import net.minecraft.client.web.WebProfile;
import net.minecraft.client.web.mods.WebMods;
import net.minecraft.core.UUIDUtil;
import org.jspecify.annotations.Nullable;

/**
 * Who the player is, from the page: the launcher's account in use, or a Java or Offline account of this browser. The
 * Minecraft session and the Microsoft sign-in stay on the page (web/eo.js): nothing secret comes into the game, where
 * mods run. While mods are loaded there are no accounts at all, only the offline name.
 */
public final class EoAccounts {

    record Saved(String id, String kind, String name, boolean active) {}

    private static String revision = "";
    private static @Nullable User user;
    private static String kind = "default";
    private static String error = "";
    private static boolean slim;
    private static boolean dirty;
    private static boolean checked;
    private static String shown = "";

    private EoAccounts() {}

    /** A mod is about to run: accounts are off until the page is loaded again without mods. */
    public static void modsLoaded() {
        EoPage.get().call("eoModsLoaded");
    }

    public static boolean lockedByMods() {
        return EoPage.get().call("eoAccountsLocked").equals("1");
    }

    /** Signed in with Java: online-mode servers can be joined. */
    public static boolean java() {
        refresh();
        return kind.equals("java");
    }

    static String error() {
        return error;
    }

    static boolean inLauncher() {
        return EoPage.get().call("eoInLauncher").equals("true");
    }

    public static String playerName() {
        return Minecraft.getInstance().getUser().getName();
    }

    private static void refresh() {
        String now = EoPage.get().call("eoAccountRev");
        if (now.equals(revision)) {
            return;
        }
        revision = now;
        String[] account = EoPage.fields("eoAccountCurrent", 5);
        kind = account[0];
        slim = account[3].equals("1");
        error = account[4];
        dirty = true;
        String name = account[1];
        if (name.isEmpty()) {
            user = null;
            return;
        }
        UUID id = account[2].matches("[0-9a-fA-F]{32}")
                ? new UUID(
                        Long.parseUnsignedLong(account[2].substring(0, 16), 16),
                        Long.parseUnsignedLong(account[2].substring(16), 16))
                : UUIDUtil.createOfflinePlayerUUID(name);
        user = new User(name, id, "", Optional.empty(), Optional.empty());
    }

    /** Each client tick. The name and skin change between worlds, never inside one. */
    static void tick(Minecraft minecraft) {
        if (!checked) {
            checked = true;
            boolean mods = false;
            for (WebMods.InstalledMod mod : WebMods.listMods()) {
                mods |= mod.enabled;
            }
            EoPage.get().call(mods ? "eoModsLoaded" : "eoAccountsStart");
        }
        refresh();
        if (!dirty || minecraft.level != null) {
            return;
        }
        dirty = false;
        User account = user;
        if (account == null) {
            String[] before = EoPage.fields("eoSkinRestore", 3);
            if (before[0].equals("1")) {
                if (before[2].isEmpty()) {
                    WebProfile.clearCustomSkin();
                } else {
                    WebProfile.applyLinkedSkin(before[2], before[1].equals("1"));
                }
            }
            WebProfile.applySession(WebProfile.username());
            WebProfile.applySkin();
            return;
        }
        minecraft.setUser(account);
        String skin = EoPage.get().call("eoAccountSkinUrl");
        if (!skin.isEmpty()) {
            WebProfile.applyLinkedSkin(skin, slim);
        }
        DefaultPlayerSkin.setLocalSkin(account.getProfileId(), WebProfile.skin());
        // applyLinkedSkin finishes on the next frame, under the profile's own id
        minecraft.execute(() -> DefaultPlayerSkin.setLocalSkin(account.getProfileId(), WebProfile.skin()));
    }

    /** An account is in use, so the profile's own name isn't. */
    public static boolean active() {
        refresh();
        return user != null;
    }

    /** The name Edit Profile shows: the account's while one is in use. */
    public static String shownName(String typed) {
        refresh();
        User account = user;
        if (account != null) {
            shown = account.getName();
            return shown;
        }
        boolean old = typed.equals(shown);
        shown = "";
        return old ? WebProfile.username() : typed;
    }

    /** The name to save for the profile: never the account's. */
    public static String keptName(String typed) {
        return active() || typed.equals(shown) ? WebProfile.username() : typed;
    }

    /** Edit Profile was saved: the account goes on being the player. */
    public static boolean keepUser() {
        User account = user;
        Minecraft minecraft = Minecraft.getInstance();
        if (account == null || minecraft == null) {
            return false;
        }
        if (minecraft.level == null) {
            minecraft.setUser(account);
        }
        return true;
    }

    static List<Saved> saved() {
        List<Saved> saved = new ArrayList<>();
        for (String line : EoPage.get().call("eoAccountsList").split("\n", -1)) {
            String[] part = line.split("\t", -1);
            if (part.length >= 4) {
                saved.add(new Saved(part[0], part[1], part[2], part[3].equals("1")));
            }
        }
        return saved;
    }

    /** "Playing as ..." for the Accounts screen. */
    static String playingAs() {
        refresh();
        User account = user;
        if (account == null || kind.equals("default")) {
            return "Playing with your Eaglercraft Online profile";
        }
        return "Playing as " + account.getName() + (kind.equals("java") ? " (Java)" : " (Offline)");
    }

    /**
     * Starts joining an online-mode server. The page makes the shared secret, has the account server confirm the join and
     * answers through {@link #joinState}.
     */
    public static String joinStart(String serverId, byte[] publicKey, byte[] challenge) {
        var base64 = java.util.Base64.getEncoder();
        return EoPage.get()
                .call("eoJoinStart", serverId, base64.encodeToString(publicKey), base64.encodeToString(challenge));
    }

    /** "" while it runs, then {ok, shared secret, encrypted secret, encrypted challenge} or {error, why}. */
    public static String[] joinState(String id) {
        String state = EoPage.get().call("eoJoinState", id);
        return state.isEmpty() ? new String[0] : state.split("\t", -1);
    }
}
