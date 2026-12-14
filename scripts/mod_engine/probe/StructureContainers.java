import com.mojang.datafixers.DSL.TypeReference;
import com.mojang.serialization.Dynamic;
import java.io.BufferedWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import java.util.zip.ZipFile;
import net.minecraft.SharedConstants;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.NbtOps;
import net.minecraft.nbt.StringTag;
import net.minecraft.nbt.Tag;
import net.minecraft.server.Bootstrap;
import net.minecraft.util.datafix.DataFixers;
import net.minecraft.util.datafix.fixes.References;

/** Run against the unmodified game and the port. Sample NBT only, never mod code. */
public final class StructureContainers {
    private static final Set<String> OLD_IDS = Set.of("chain", "grass", "grass_path");
    private static final String POT = "minecraft:pot_decorations";
    private static int comparisons, changes, archives;

    private static CompoundTag update(TypeReference type, CompoundTag data, int from, int to) {
        return (CompoundTag) DataFixers.getDataFixer().update(type,
                new Dynamic<>(NbtOps.INSTANCE, data.copy()), from, to).getValue();
    }

    private static CompoundTag named(String id) {
        var tag = new CompoundTag();
        tag.putString("id", id);
        return tag;
    }

    private static ListTag one(Tag entry) {
        var list = new ListTag();
        list.add(entry);
        return list;
    }

    private static CompoundTag structure(CompoundTag nbt, int from, int to) {
        var root = new CompoundTag();
        var block = new CompoundTag();
        block.put("nbt", nbt);
        root.put("blocks", one(block));
        return update(References.STRUCTURE, root, from, to)
                .getListOrEmpty("blocks").getCompoundOrEmpty(0).getCompoundOrEmpty("nbt");
    }

    private static void expect(Tag actual, Tag expected) {
        if (!expected.equals(actual)) throw new AssertionError("Expected " + expected + ", got " + actual);
        comparisons++;
    }

    private static void boundary(int current) {
        var old = new ListTag();
        for (String id : new String[]{"brick", "minecraft:prize_pottery_sherd", ":brick", "pack:custom", "extra"})
            old.add(StringTag.valueOf(id));
        var faces = new CompoundTag();
        for (String key : new String[]{"back", "left", "right", "front"}) faces.put(key, named("minecraft:brick"));
        var all = faces.copy();
        all.put("left", named("minecraft:prize_pottery_sherd"));
        all.put("front", named("pack:custom"));
        var pot = named("minecraft:decorated_pot");
        pot.put("sherds", old);
        var converted = named("minecraft:decorated_pot");
        converted.put("sherds", all);
        for (int from : new int[]{3448, 4100, 4995, 4996}) {
            expect(update(References.BLOCK_ENTITY, pot, from, current), converted);
            expect(structure(pot, from, current), converted);
        }
        var normalized = pot.copy();
        var names = normalized.getListOrEmpty("sherds");
        names.set(0, StringTag.valueOf("minecraft:brick"));
        names.set(2, StringTag.valueOf("minecraft:brick"));
        names.set(4, StringTag.valueOf("minecraft:extra"));
        var legacy = named("minecraft:decorated_pot");
        legacy.put("shards", old);
        var renamed = legacy.copy();
        renamed.put("sherds", names);
        expect(structure(legacy, 3447, 4995), renamed);
        expect(structure(pot, 3448, 4995), normalized);
        var malformed = pot.copy();
        malformed.getListOrEmpty("sherds").set(0, named("pack:unrelated"));
        expect(structure(malformed, 3448, 4995), malformed);
        expect(structure(normalized, 4995, 4996), converted);
        expect(structure(normalized, 4997, current), normalized);
        expect(structure(normalized, 4995, 4995), normalized);
        expect(structure(converted, 4995, current), converted);
        var custom = pot.copy();
        custom.putString("id", "pack:decorated_pot");
        expect(structure(custom, 4100, current), custom);
        var blank = named("minecraft:decorated_pot");
        expect(structure(blank, 4995, current).get("sherds"), faces);
        blank.put("sherds", one(StringTag.valueOf("minecraft:brick")));
        expect(structure(blank, 4995, current).get("sherds"), faces);
        blank.putString("sherds", "malformed");
        expect(structure(blank, 4995, current), blank);
        var components = new CompoundTag();
        components.put(POT, names);
        components.put("pack:data", pot.copy());
        var expected = components.copy();
        expected.put(POT, all);
        expect(update(References.DATA_COMPONENTS, components, 4995, current), expected);
        expect(update(References.DATA_COMPONENTS, components, 4996, current), components);
        expect(update(References.DATA_COMPONENTS, new CompoundTag(), 4995, current), new CompoundTag());
        var nested = named("minecraft:decorated_pot");
        nested.put("components", components);
        nested.putInt("count", 1);
        var upgraded = nested.copy();
        upgraded.put("components", expected);
        expect(update(References.ITEM_STACK, nested, 4995, current), upgraded);
        var chest = named("minecraft:chest");
        chest.put("Items", one(nested));
        var newChest = chest.copy();
        newChest.put("Items", one(upgraded));
        expect(structure(chest, 4995, current), newChest);
        for (String id : new String[]{"minecraft:crafter", "minecraft:chest", "minecraft:hopper",
                "minecraft:furnace", "minecraft:campfire", "minecraft:barrel", "pack:crafter"}) {
            var entity = named(id);
            var stack = named("minecraft:chain");
            stack.putInt("count", 2);
            stack.putByte("Slot", (byte) 7);
            var fixed = stack.copy();
            fixed.putString("id", "minecraft:iron_chain");
            entity.put("Items", one(stack));
            entity.put("pack:other", stack.copy());
            var result = entity.copy();
            if (!id.startsWith("pack:")) result.put("Items", one(fixed));
            expect(structure(entity, 4540, current), result);
            expect(structure(entity, 4540, 4541), result);
            expect(structure(entity, 4541, current), entity);
            expect(update(References.BLOCK_ENTITY, entity, 4540, current), result);
            expect(update(References.ITEM_STACK, stack, 4540, current), fixed);
        }
    }

    private static void record(BufferedWriter out, String row, String field, Tag before, Tag after) throws Exception {
        if (before == null && after == null) return;
        if (after == null) throw new AssertionError("Dropped field " + field + " in " + row);
        if (!after.equals(before)) changes++;
        out.write(row + "\t" + field + "\t" + before + "\t" + after);
        out.newLine();
        comparisons++;
    }

    private static boolean legacy(String id) {
        int colon = id.indexOf(':');
        return (colon <= 0 || id.startsWith("minecraft:")) && OLD_IDS.contains(id.substring(colon + 1));
    }

    private static void sample(BufferedWriter out, String row, CompoundTag nbt, int version, int current)
            throws Exception {
        String id = nbt.getStringOr("id", "");
        row += "\t" + id;
        CompoundTag after = null;
        if (id.equals("minecraft:decorated_pot") || id.equals("decorated_pot")) {
            after = structure(nbt, version, current);
            record(out, row, "sherds", nbt.get("sherds"), after.get("sherds"));
        }
        var items = nbt.getListOrEmpty("Items");
        for (int i = 0; i < items.size(); i++) {
            var item = items.getCompoundOrEmpty(i);
            boolean rename = legacy(item.getStringOr("id", ""));
            Tag pot = item.getCompoundOrEmpty("components").get(POT);
            if (!rename && pot == null) continue;
            if (after == null) after = structure(nbt, version, current);
            var fixed = after.getListOrEmpty("Items").getCompoundOrEmpty(i);
            if (rename) record(out, row, "Items[" + i + "].id", item.get("id"), fixed.get("id"));
            if (pot != null) record(out, row, "Items[" + i + "].pot", pot, fixed.getCompoundOrEmpty("components").get(POT));
        }
    }

    private static void archive(BufferedWriter out, Path file, int current) throws Exception {
        try (ZipFile jar = new ZipFile(file.toFile())) {
            var entries = jar.entries();
            while (entries.hasMoreElements()) {
                var entry = entries.nextElement();
                String path = entry.getName();
                if (!path.startsWith("data/") || !path.contains("/structure/") || !path.endsWith(".nbt")) continue;
                CompoundTag data;
                try (var stream = jar.getInputStream(entry)) {
                    data = NbtIo.readCompressed(stream, NbtAccounter.create(384L << 20));
                } catch (Exception error) {
                    throw new IllegalArgumentException("Cannot read " + path + " from " + file, error);
                }
                int version = data.getIntOr("DataVersion", 0);
                var blocks = data.getListOrEmpty("blocks");
                for (int i = 0; i < blocks.size(); i++) {
                    var block = blocks.getCompoundOrEmpty(i);
                    if (!(block.get("nbt") instanceof CompoundTag nbt)) continue;
                    if (!nbt.contains("Items") && !nbt.getStringOr("id", "").endsWith("decorated_pot")) continue;
                    sample(out, file.getFileName() + "\t" + path + "\t" + version + "\t" + i, nbt, version, current);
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
        boundary(current);
        System.out.println(comparisons + " boundary checks passed");
        if (args.length == 1) return;
        comparisons = 0;
        try (var out = Files.newBufferedWriter(Path.of(args[1]))) {
            for (int i = 2; i < args.length; i++) {
                int before = changes;
                archive(out, Path.of(args[i]), current);
                if (changes != before) archives++;
            }
        }
        if (comparisons == 0) throw new AssertionError("No matching containers");
        System.out.println("Compared " + comparisons + " fields, " + changes + " changed in " + archives + " archives");
    }
}
