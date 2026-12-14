import com.google.gson.JsonArray;
import com.google.gson.JsonParser;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import java.util.TreeSet;
import java.util.zip.ZipFile;
import net.minecraft.client.multiplayer.chat.report.ReportingContext;

/** Run with the browser classes first. No Minecraft instance or session is needed. */
public final class PauseCallbackCheck {
    private static final String OWNER = "net/minecraft/client/multiplayer/chat/report/ReportingContext";
    private static final String EXIT = "draftReportHandled(Lnet/minecraft/client/Minecraft;"
        + "Lnet/minecraft/client/gui/screens/Screen;Ljava/lang/Runnable;Z)V";

    private static void checkTable(Path path) throws Exception {
        var table = JsonParser.parseString(Files.readString(path)).getAsJsonObject();
        JsonArray strings = table.getAsJsonArray("strings");
        var exposed = new TreeSet<String>();
        int rows = 0;
        for (var value : table.getAsJsonArray("classes")) {
            var row = value.getAsJsonArray();
            if (!OWNER.equals(strings.get(row.get(0).getAsInt()).getAsString())) continue;
            rows++;
            if (row.get(3).getAsInt() != 0) throw new AssertionError("Unexpected factory or peer");
            JsonArray methods = row.get(5).getAsJsonArray(), fields = row.get(6).getAsJsonArray();
            for (int i = 0; i < methods.size(); i += 4) {
                if ((methods.get(i+3).getAsInt() & 1) != 0)
                    exposed.add(strings.get(methods.get(i).getAsInt()).getAsString()
                        + strings.get(methods.get(i+1).getAsInt()).getAsString());
            }
            for (int i = 0; i < fields.size(); i += 4)
                if ((fields.get(i+3).getAsInt() & 3) != 0) throw new AssertionError("Exposed reporting field");
        }
        if (rows != 1 || !exposed.equals(Set.of("hasDraftReport()Z", EXIT)))
            throw new AssertionError("Unexpected browser methods " + exposed);
    }

    public static void main(String[] args) throws Exception {
        checkTable(Path.of(args[0]));
        try (ZipFile pack = new ZipFile(args[1])) {
            if (pack.getEntry(OWNER + ".class") != null || pack.getEntry("port/" + OWNER + ".class") != null)
                throw new AssertionError("ReportingContext must stay out of the class pack");
        }
        ReportingContext context = new ReportingContext(null, null);
        int[] clicks = {0};
        if (context.hasDraftReport()) throw new AssertionError("Unexpected browser draft");
        for (boolean quit : new boolean[]{true,false}) {
            int before = clicks[0];
            context.draftReportHandled(null, null, () -> clicks[0]++, quit);
            if (clicks[0] != before + 1) throw new AssertionError("Missing or repeated callback");
        }
        RuntimeException reason = new RuntimeException("from the quit handler");
        try {
            context.draftReportHandled(null, null, () -> { throw reason; }, true);
            throw new AssertionError("The callback error was lost");
        } catch (RuntimeException actual) {
            if (actual != reason) throw actual;
        }
        System.out.println("Pause menu table, class pack and callback checks passed");
    }
}
