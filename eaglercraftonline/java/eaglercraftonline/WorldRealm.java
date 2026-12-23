package eaglercraftonline;

import java.util.List;
import java.util.Locale;
import net.minecraft.client.Minecraft;
import net.minecraft.client.web.WebWorkerLifecycle;

/**
 * The page's side of an open realm: the hub connection (web/eo.js) hands over each guest's bytes, the same stream a TCP
 * client sends, and they go to the world's worker ({@link RealmServer}) and back.
 */
public final class WorldRealm {

    private static boolean shared;
    private static String state = "\t";

    private WorldRealm() {}

    static void tick(Minecraft minecraft) {
        EoPage page = EoPage.get();
        if (!WebWorkerLifecycle.isLocalWorld() || minecraft.level == null || minecraft.gameMode == null) {
            shared = false;
            state = "\t";
            page.call("eoWorld", "", "", "");
            while (page.bytes("eoGuestNext") != null) {
                // guests of a world that's gone
            }
            return;
        }
        String mode = minecraft.gameMode.getPlayerMode().getName().toLowerCase(Locale.ROOT);
        String open = page.call("eoWorld", mode, shared ? "1" : "", minecraft.gui.screen() == null ? "1" : "");
        if (open.isEmpty() == shared) {
            pump(); // the last goodbyes before it closes
            shared = !open.isEmpty();
            WebWorkerLifecycle.eoPost(
                    new byte[] {RealmWire.OPEN, (byte) (shared ? 1 : 0), (byte) (open.equals("secure") ? 1 : 0)});
        }
        pump();
    }

    static void pump() {
        if (!shared) {
            return;
        }
        byte[] message;
        while ((message = EoPage.get().bytes("eoGuestNext")) != null) {
            message[0] = switch (message[0]) {
                case 2 -> RealmWire.GUEST;
                case 3 -> RealmWire.GUEST_DATA;
                default -> RealmWire.GUEST_LEFT;
            };
            WebWorkerLifecycle.eoPost(message);
        }
    }

    /** From the worker. True when the message was one of ours. */
    public static boolean receive(byte[] message) {
        if (!RealmWire.ours(message)) {
            return false;
        }
        switch (message[0]) {
            case RealmWire.SEND -> EoPage.get()
                    .guestBytes(RealmWire.guestOf(message), java.util.Arrays.copyOfRange(message, 5, message.length));
            case RealmWire.END -> EoPage.get().call("eoGuestEnd", String.valueOf(RealmWire.guestOf(message)));
            case RealmWire.STATE -> state = RealmWire.textOf(message);
            default -> {}
        }
        return true;
    }

    /** Players &amp; Bans' buttons: kick, ban, unban or reset, and a name. */
    public static void command(String command) {
        WebWorkerLifecycle.eoPost(RealmWire.text(RealmWire.COMMAND, command));
    }

    public static List<String> guests() {
        return names(0);
    }

    public static List<String> banned() {
        return names(1);
    }

    private static List<String> names(int part) {
        String[] parts = state.split("\t", -1);
        return part >= parts.length || parts[part].isEmpty() ? List.of() : List.of(parts[part].split(",", -1));
    }
}
