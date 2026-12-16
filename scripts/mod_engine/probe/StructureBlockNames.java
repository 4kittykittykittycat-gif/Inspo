import com.mojang.serialization.Dynamic;
import java.io.BufferedWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.zip.ZipFile;
import net.minecraft.SharedConstants;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.NbtOps;
import net.minecraft.server.Bootstrap;
import net.minecraft.util.datafix.DataFixers;
import net.minecraft.util.datafix.fixes.References;

/** Compare only block names, property preservation and jigsaw state strings.
 *  Use the same class on both class paths. Never load classes from the sampled archives.
 */
public final class StructureBlockNames {
    private static final Set<String> OLD_NAMES = Set.of("chain", "grass", "grass_path");
    private static int compared, changed, affected;

    private static CompoundTag update(CompoundTag tag, int from, int to, boolean standalone) {
        return (CompoundTag) DataFixers.getDataFixer().update(standalone ? References.BLOCK_STATE : References.STRUCTURE,
                new Dynamic<>(NbtOps.INSTANCE, tag), from, to).getValue();
    }

    private static CompoundTag state(String name) {
        CompoundTag state = new CompoundTag(), properties = new CompoundTag();
        properties.putString("axis", "y");
        state.putString("Name", name);
        state.put("Properties", properties);
        return state;
    }

    private static CompoundTag block(String id, String state) {
        CompoundTag block = new CompoundTag(), nbt = new CompoundTag();
        nbt.putString("id", id);
        nbt.putString("final_state", state);
        block.put("nbt", nbt);
        return block;
    }

    private static ListTag one(CompoundTag value) {
        ListTag list = new ListTag();
        list.add(value);
        return list;
    }

    private static String name(CompoundTag entry) {
        return entry.getStringOr("id", entry.getStringOr("Name", ""));
    }

    private static void expect(Object actual, Object expected) {
        compared++;
        if (!expected.equals(actual)) throw new AssertionError("Expected " + expected + ", got " + actual);
    }

    private static void check(String old, String expected, int from, int to, String id, String suffix) {
        CompoundTag target = state(expected);
        if (from < 5006 && to >= 5006) {
            target.put("id", target.remove("Name"));
            target.put("properties", target.remove("Properties"));
        }
        expect(update(state(old), from, to, true), target);
        CompoundTag input = new CompoundTag();
        ListTag alternatives = new ListTag();
        alternatives.add(one(state(old)));
        alternatives.add(one(state(old)));
        input.put("palette", one(state(old)));
        input.put("palettes", alternatives);
        input.put("blocks", one(block(id, old + suffix)));
        var out = update(input, from, to, false);
        expect(out.getListOrEmpty("palette").getCompoundOrEmpty(0), target);
        for (int i = 0; i < 2; i++)
            expect(out.getListOrEmpty("palettes").getList(i).orElseThrow().getCompoundOrEmpty(0), target);
        var nbt = out.getListOrEmpty("blocks").getCompoundOrEmpty(0).getCompoundOrEmpty("nbt");
        boolean jigsaw = id.equals("jigsaw") || id.equals("minecraft:jigsaw");
        expect(nbt.getStringOr("final_state", "?"), (jigsaw ? expected : old) + suffix);
        if (jigsaw && to > from && from < 5006) expect(nbt.getStringOr("id", "?"), "minecraft:jigsaw");
    }

    private static void boundary(String before, String after, int version, int current) {
        String old = "minecraft:" + before, modern = "minecraft:" + after;
        for (String suffix : List.of("", "[axis=x]", "{Name:'custom'}", "[axis=z]{a:[1,2]}", "{a:[1]}[bad]")) {
            check(old, modern, version-1, current, "minecraft:jigsaw", suffix);
            check(before, modern, version-1, current, "jigsaw", suffix);
            check(":" + before, modern, version-1, current, "minecraft:jigsaw", suffix);
            check(old, old, version, current, "minecraft:jigsaw", suffix);
            check(old, modern, version-1, version, "minecraft:jigsaw", suffix);
            check(old, old, version-2, version-1, "minecraft:jigsaw", suffix);
            check(old, modern, version-1, current, "example:jigsaw", suffix);
            check(old, modern, version-1, current, "minecraft:sign", suffix);
            for (String s : List.of("example:" + before, old + "_other", " " + old))
                check(s, s, version-1, current, "minecraft:jigsaw", suffix);
        }
    }

    private static boolean legacy(String name) {
        int colon = name.indexOf(':');
        if (colon > 0 && !name.startsWith("minecraft:")) return false;
        int end = name.length();
        int props = name.indexOf('['), nbt = name.indexOf('{');
        if (props > 0) end = props;
        if (nbt > 0) end = Math.min(end, nbt);
        return end > colon && OLD_NAMES.contains(name.substring(colon + 1, end));
    }

    private static void record(BufferedWriter out, String path, String part, int version, int index,
                               String before, String after) throws Exception {
        if (after.isEmpty()) throw new AssertionError("Lost " + before + " in " + path);
        if (!before.equals(after)) changed++;
        out.write(path + "\t" + part + "\t" + version + "\t" + index + "\t" + before + "\t" + after);
        out.newLine();
        compared++;
    }

    private static void palette(BufferedWriter out, String path, ListTag states, int version, int current,
                                int ordinal) throws Exception {
        for (int i = 0; i < states.size(); i++) {
            CompoundTag value = states.getCompoundOrEmpty(i);
            String before = value.getStringOr("Name", "");
            if (!legacy(before)) continue;
            CompoundTag root = new CompoundTag();
            root.put("palette", one(value.copy()));
            var fixed = update(root, version, current, false).getListOrEmpty("palette").getCompoundOrEmpty(0);
            record(out, path, "palette" + ordinal, version, i, before, name(fixed));
        }
    }

    private static void archive(BufferedWriter out, Path path, int current) throws Exception {
        try (ZipFile jar = new ZipFile(path.toFile())) {
            var entries = jar.entries();
            while (entries.hasMoreElements()) {
                var entry = entries.nextElement();
                String key = entry.getName();
                if (!key.startsWith("data/") || !key.contains("/structure/") || !key.endsWith(".nbt")) continue;
                CompoundTag data;
                try (var stream = jar.getInputStream(entry)) {
                    // A 29.6 MB structure expands into hundreds of thousands of
                    // block compounds. Keep an explicit per-file accounting cap.
                    data = NbtIo.readCompressed(stream, NbtAccounter.create(384L << 20));
                } catch (Exception e) {
                    throw new IllegalArgumentException("Cannot read " + key + " from " + path, e);
                }
                int version = data.getIntOr("DataVersion", 0);
                String row = path.getFileName() + "\t" + key;
                palette(out, row, data.getListOrEmpty("palette"), version, current, 0);
                var palettes = data.getListOrEmpty("palettes");
                for (int i = 0; i < palettes.size(); i++)
                    palette(out, row, palettes.getList(i).orElseThrow(), version, current, i + 1);
                var blocks = data.getListOrEmpty("blocks");
                for (int i = 0; i < blocks.size(); i++) {
                    var block = blocks.getCompoundOrEmpty(i);
                    if (!block.contains("nbt")) continue;
                    String before = block.getCompoundOrEmpty("nbt").getStringOr("final_state", "");
                    if (!legacy(before)) continue;
                    CompoundTag root = new CompoundTag();
                    root.put("blocks", one(block.copy()));
                    var fixed = update(root, version, current, false).getListOrEmpty("blocks").getCompoundOrEmpty(0);
                    record(out, row, "final_state", version, i, before,
                        fixed.getCompoundOrEmpty("nbt").getStringOr("final_state", ""));
                }
            }
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 1 || !(args[0].equals("vanilla") || args[0].equals("port")) || args.length == 2)
            throw new IllegalArgumentException("Expected vanilla|port [output.tsv ARCHIVE.jar ...]");
        SharedConstants.tryDetectVersion();
        if (args[0].equals("vanilla")) Bootstrap.bootStrap();
        int current = SharedConstants.getCurrentVersion().dataVersion().version();
        boundary("grass_path", "dirt_path", 2680, current);
        boundary("grass", "short_grass", 3692, current);
        boundary("chain", "iron_chain", 4541, current);
        check("chain", "minecraft:iron_chain", 4540, 5005, "minecraft:jigsaw", "");
        check("chain", "chain", 4541, 5006, "minecraft:jigsaw", "");
        check("chain", "chain", 5006, current, "minecraft:jigsaw", "");
        System.out.println(compared + " block state checks passed");
        if (args.length == 1) return;
        compared = 0;
        try (var out = Files.newBufferedWriter(Path.of(args[1]))) {
            for (int i = 2; i < args.length; i++) {
                int before = changed;
                archive(out, Path.of(args[i]), current);
                if (changed > before) affected++;
            }
        }
        if (compared == 0) throw new AssertionError("No matching states");
        System.out.println("Compared " + compared + " block states, " + changed + " changed in " + affected + " archives");
    }
}
