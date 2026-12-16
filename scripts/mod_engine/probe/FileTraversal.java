import java.io.IOException;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.teavm.classlib.java.nio.file.TFileVisitOption;
import org.teavm.classlib.java.nio.file.TFiles;
import org.teavm.classlib.java.nio.file.TNoSuchFileException;
import org.teavm.classlib.java.nio.file.TPath;

// Exercise the actual port classes on the JVM before the Wasm link finishes.
public final class FileTraversal {
    private static void equal(Object expected, Object actual) {
        if (!expected.equals(actual)) throw new AssertionError(expected + " vs " + actual);
    }

    public static void main(String[] args) throws IOException {
        var root = TPath.of("check", "data");
        var nested = root.resolve("nested");
        TFiles.createDirectories(nested);
        TFiles.createDirectories(root.resolve("empty"));
        TFiles.writeString(root.resolve("a"), "a");
        TFiles.writeString(nested.resolve("b"), "bc");
        TFiles.writeString(nested.resolve("c"), "cde");
        TFiles.writeString(root.resolveSibling("data2"), "neighbor");
        try (var stream = TFiles.walk(root, 0)) {
            equal(List.of(root),stream.toList());
        }
        try (var stream = TFiles.walk(root, 1)) {
            equal(Set.of(root,root.resolve("a"),nested,root.resolve("empty")),stream.collect(Collectors.toSet()));
        }
        try (var stream = TFiles.walk(root.resolve("a"))) {
            equal(List.of(root.resolve("a")),stream.toList());
        }
        try (var stream = TFiles.find(root, Integer.MAX_VALUE, (p,a) -> a.isRegularFile() && a.size()>1)) {
            equal(Set.of(nested.resolve("b"),nested.resolve("c")),stream.collect(Collectors.toSet()));
        }
        try (var stream = TFiles.find(root, 1, (p,a) -> a.isDirectory(), TFileVisitOption.FOLLOW_LINKS)) {
            equal(Set.of(root,nested,root.resolve("empty")),stream.collect(Collectors.toSet()));
        }
        int[] calls={0};
        try (var stream = TFiles.find(root, Integer.MAX_VALUE,(p,a)->{calls[0]++;return true;})) {
            equal(0,calls[0]);
            equal(root,stream.findFirst().orElseThrow());
            equal(1,calls[0]);
        }
        try (var stream = TFiles.find(root, 3,(p,a)->{throw new ArithmeticException();})) {
            stream.findFirst();
            throw new AssertionError("Matcher exception lost");
        } catch (ArithmeticException expected) {}
        try (var ignored = TFiles.walk(root, -1)) {
            throw new AssertionError("Negative depth");
        } catch (IllegalArgumentException expected) {}
        try (var ignored = TFiles.find(root.resolve("missing"), 1,(p,a)->true)) {
            throw new AssertionError("Missing root");
        } catch (TNoSuchFileException expected) {}
        System.out.println("File traversal passed");
    }
}
