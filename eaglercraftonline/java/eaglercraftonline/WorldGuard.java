package eaglercraftonline;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.AlertScreen;
import net.minecraft.client.gui.screens.GenericMessageScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.web.WebLifecycleMsg;
import net.minecraft.client.web.WebWorkerLifecycle;
import net.minecraft.client.web.mods.WebMods;
import net.minecraft.network.chat.Component;
import org.jspecify.annotations.Nullable;

/** One world, one tab. Two games saving the same world would ruin it, and each tab keeps its own copy of the files. */
public final class WorldGuard {

    private static WebLifecycleMsg.@Nullable OpenSpec waiting;
    private static @Nullable String mine;
    private static boolean ran;
    private static int ticks;

    private WorldGuard() {}

    /** True when the world can't be opened yet: it is opened from {@link #tick} once no other tab has it. */
    public static boolean ask(WebLifecycleMsg.OpenSpec spec) {
        if (spec.levelId.equals(mine)) {
            return false;
        }
        mine = null;
        waiting = spec;
        EoPage.get().call("eoWorldAsk", spec.levelId);
        Minecraft.getInstance().setScreenAndShow(new GenericMessageScreen(Component.literal("Opening the world...")));
        return true;
    }

    static void tick(Minecraft minecraft) {
        WebLifecycleMsg.OpenSpec spec = waiting;
        if (spec != null) {
            switch (EoPage.get().call("eoWorldState")) {
                case "free" -> {
                    waiting = null;
                    mine = spec.levelId;
                    ran = false;
                    WebWorkerLifecycle.requestOpen(spec);
                }
                case "taken" -> {
                    waiting = null;
                    minecraft.setScreenAndShow(new AlertScreen(
                            () -> minecraft.gui.setScreen(new TitleScreen()),
                            Component.literal("This world is open in another tab"),
                            Component.literal("Close it there first. Two games in one world would ruin it.")));
                }
                case "changed" -> {
                    waiting = null;
                    minecraft.setScreenAndShow(new AlertScreen(
                            WebMods::reloadNow,
                            Component.literal("You played this world in another tab"),
                            Component.literal("The game loads again first, so that nothing from there gets lost.")));
                }
                default -> {}
            }
            return;
        }
        if (mine == null) {
            return;
        }
        if (WebWorkerLifecycle.active()) {
            ran = true;
            if (ticks++ % 100 == 0) {
                EoPage.get().call("eoWorldPlayed");
            }
        } else if (ran) {
            mine = null; // saved and closed
            EoPage.get().call("eoWorldFree");
        }
    }
}
