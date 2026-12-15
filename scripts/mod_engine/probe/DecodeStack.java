// Decode the numeric WebAssembly frames left by TeaVM in a live-check log.
// Use the matching, unoptimized link output. This tool has no effect on verdicts.
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.teavm.backend.wasm.debug.ExternalDebugFile;
import org.teavm.backend.wasm.debug.info.LineInfo;
import org.teavm.backend.wasm.debug.parser.LinesDeobfuscationParser;

public final class DecodeStack {
    private static final Pattern FRAME = Pattern.compile(
        "java\\.lang\\.Throwable\\$FakeClass\\.fakeMethod\\(Throwable\\.java:(\\d+)\\)");

    private static LineInfo symbols(Path link, Path staged) throws IOException {
        if (Files.mismatch(link, staged) != -1) {
            throw new IOException("Linked and staged modules differ. Use the original link and its .teadbg file.");
        }
        var parser = new LinesDeobfuscationParser();
        var data = Files.readAllBytes(Path.of(link + ".teadbg"));
        if (!ExternalDebugFile.read(data, section -> !parser.canHandleSection(section) ? null :
                (bytes, start, end) -> parser.applySection(section, Arrays.copyOfRange(bytes, start, end)))
                || parser.getLineInfo() == null) {
            throw new IOException("No external line information for " + link);
        }
        return parser.getLineInfo();
    }

    private static Map<List<Integer>, Integer> read(Path file) throws IOException {
        var traces = new LinkedHashMap<List<Integer>, Integer>();
        var frames = new ArrayList<Integer>();
        try (var in = Files.newBufferedReader(file)) {
            for (;;) {
                String line = in.readLine();
                var match = FRAME.matcher(line == null ? "" : line);
                if (match.find()) {
                    frames.add(Integer.valueOf(match.group(1)));
                } else if (!frames.isEmpty()) {
                    traces.merge(List.copyOf(frames), 1, Integer::sum);
                    frames.clear();
                }
                if (line == null) return traces;
            }
        }
    }

    public static void main(String[] args) throws IOException {
        if (args.length < 3) {
            throw new IllegalArgumentException("Expected LINKED.wasm STAGED.wasm LOG [LOG ...]");
        }
        var lines = symbols(Path.of(args[0]), Path.of(args[1]));
        for (int i = 2; i < args.length; i++) {
            var groups = read(Path.of(args[i]));
            System.out.println(args[i] + " distinct traces " + groups.size());
            for (var entry : groups.entrySet()) {
                System.out.println("  " + entry.getValue() + "x " + entry.getKey());
                for (int offset : entry.getKey()) {
                    var locations = lines.deobfuscateSingle(offset);
                    if (locations == null || locations.length == 0) {
                        System.out.println("    unresolved offset " + offset);
                        continue;
                    }
                    for (var location : locations) {
                        System.out.println("    " + location.method.cls().fullName() + "." +
                                location.method.name() + " line " + location.line);
                    }
                }
            }
        }
    }
}
