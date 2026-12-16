import java.nio.file.Path;
import java.util.List;
import joptsimple.OptionParser;
import joptsimple.ValueConverter;
import joptsimple.util.PathConverter;

// The verifier needs the hierarchy for launch argument converters, including
// the erased ValueConverter reference used by the game. Do not open any file.
public final class OptionProbe {
    public static String probe() {
        ValueConverter<Path> converter = new PathConverter();
        OptionParser parser = new OptionParser();
        var flag = parser.acceptsAll(List.of("v", "verbose"));
        var folder = parser.accepts("world").withRequiredArg().withValuesConvertedBy(converter);
        var arg = parser.accepts("label").withRequiredArg();
        parser.accepts("dry-run");
        var opts = parser.parse("-v", "--dry", "--world=worlds/demo", "--label", "one", "--label=two", "--", "tail");
        String error;
        try {
            parser.parse("--world");
            throw new AssertionError("Missing required argument");
        } catch (joptsimple.OptionException ex) {
            error = ex.getMessage();
        }
        return opts.has(flag) + " " + opts.has("verbose") + " " + opts.valueOf(folder).getFileName()
            + " " + opts.valuesOf(arg) + " " + opts.nonOptionArguments() + " " + opts.has("dry-run") + " " + error;
    }

    public static void main(String[] args) {
        System.out.println(probe());
    }
}
