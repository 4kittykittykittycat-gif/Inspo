import com.google.gson.Gson;
import net.minecraft.SharedConstants;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.resources.Identifier;
import net.minecraft.server.Bootstrap;
import net.minecraft.util.datafix.DataFixTypes;
import net.minecraft.util.datafix.DataFixers;
import java.io.InputStream;
import java.io.Writer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.zip.ZipFile;

/** Read expected blocks from the actual mod archives, outside the game.
 *  Only the trusted game client and its libraries belong on the classpath. */
public final class TemplateSamples {
    // Minecraft's estimate includes object headers and lists. The largest
    // 29.6 MB locked template exceeds 128 MiB after decoding.
    private static final long MAX_TEMPLATE_BYTES = 384L * 1024 * 1024;
    private static final Pattern TEMPLATE = Pattern.compile("data/([a-z0-9_.-]+)/structure/([a-z0-9_./-]+)\\.nbt");
    private static final Set<String> EMPTY = Set.of("minecraft:air","minecraft:cave_air","minecraft:void_air",
        "minecraft:structure_void","minecraft:structure_block","minecraft:jigsaw");

    record Sample(String id, int x, int y, int z, Boolean fromJigsaw) { }
    record Attachment(String id, int x, int y, int z, String item) { }
    record Template(String archive, int palettes, int blocks, int connectors, Integer fallbackAir, List<Sample> samples,
                    List<Attachment> attachments) { }
    record Index(Map<String,String> archives, Map<String,Template> templates) { }

    // Project only the state-bearing fields into Java's data fixer. Passing all
    // the ordinary blocks can duplicate a large tree of position lists.
    private static CompoundTag upgrade(CompoundTag nbt, ListTag palette, ListTag blocks) {
        CompoundTag projection = new CompoundTag();
        ListTag connectors = new ListTag();
        projection.put("palette", palette.copy());
        projection.put("blocks", connectors);
        for (int i=0; i<blocks.size(); i++) {
            var row = blocks.getCompoundOrEmpty(i);
            if (!row.contains("nbt")) continue;
            var tag = row.getCompoundOrEmpty("nbt");
            if (!tag.contains("final_state")) continue;
            var connector = new CompoundTag();
            connector.putInt("sample_index", i);
            connector.put("nbt", tag.copy());
            connectors.add(connector);
        }
        return DataFixTypes.STRUCTURE.updateToCurrentVersion(DataFixers.getDataFixer(), projection,
            nbt.getIntOr("DataVersion", 0));
    }

    private static String finalBlock(CompoundTag connector) {
        var state = connector.getCompoundOrEmpty("nbt").getStringOr("final_state", "");
        int end = state.length();
        int properties = state.indexOf('['), tag = state.indexOf('{');
        if (properties >= 0) end = properties;
        if (tag >= 0) end = Math.min(end, tag);
        Identifier name = end == 0 ? null : Identifier.tryParse(state.substring(0,end));
        return name == null ? "minecraft:jigsaw" : name.toString();
    }

    static Template read(String archive, CompoundTag nbt, boolean upgrade) {
        ListTag palettes = nbt.getListOrEmpty("palettes");
        // StructureTemplate.load reads an absent single palette as an empty
        // list. Such a template cannot contribute any positive samples.
        ListTag palette = palettes.isEmpty() ? nbt.getListOrEmpty("palette") : palettes.getList(0).orElseThrow();
        ListTag blocks = nbt.getList("blocks").orElseThrow();
        Map<Integer,String> replacements = new LinkedHashMap<>();
        if (upgrade) {
            CompoundTag fixed = upgrade(nbt, palette, blocks);
            var rows = fixed.getList("blocks").orElseThrow();
            palette = fixed.getList("palette").orElseThrow();
            for (int i=0; i<rows.size(); i++) {
                var row = rows.getCompound(i).orElseThrow();
                replacements.put(row.getInt("sample_index").orElseThrow(), finalBlock(row));
            }
        }
        // Older palettes may leave off the default namespace. Use the same
        // parser as the game, once per palette entry rather than per block.
        String[] names = new String[palette.size()];
        for (int i = 0; i < names.length; ++i) {
            CompoundTag entry = palette.getCompound(i).orElseThrow();
            String raw = entry.getString("id").or(() -> entry.getString("Name")).orElseThrow();
            names[i] = Identifier.parse(raw).toString();
        }
        Map<String,List<Sample>> types = new LinkedHashMap<>();
        // With no palette even a default state of zero resolves to air.
        int connectors = 0, fallbackAir = names.length == 0 ? blocks.size() : 0;
        for (int i = 0; names.length != 0 && i < blocks.size(); i++) {
            CompoundTag row = blocks.getCompound(i).orElseThrow();
            int state = row.getInt("state").orElseThrow();
            // StructureTemplate.SimplePalette.stateFor resolves missing IDs
            // to AIR. Report these rows, but never use air as block evidence.
            if (state < 0 || state >= names.length) {
                ++fallbackAir;
                continue;
            }
            String id = names[state];
            boolean connector = id.equals("minecraft:jigsaw");
            if (connector) {
                ++connectors;
                id = replacements.getOrDefault(i, id);
            }
            if (EMPTY.contains(id)) continue;
            ListTag pos = row.getList("pos").orElseThrow();
            String group = connector ? "connector/" + id : id;
            types.computeIfAbsent(group, ignored -> new ArrayList<>()).add(new Sample(id,
                pos.getInt(0).orElseThrow(), pos.getInt(1).orElseThrow(), pos.getInt(2).orElseThrow(),
                connector ? Boolean.TRUE : null));
        }
        List<Sample> picked = new ArrayList<>();
        // Give uncommon blocks the same opportunity as large homogeneous walls.
        for (int round = 0; round < 5; round++) {
            for (var values : types.values()) {
                int n = Math.min(5,values.size());
                if (round < n && picked.size() < 64) picked.add(values.get((round*2+1)*values.size()/(2*n)));
            }
        }
        List<Attachment> attachments = new ArrayList<>();
        ListTag entities = nbt.getListOrEmpty("entities");
        for (int i=0; i<entities.size(); i++) {
            var entry = entities.getCompoundOrEmpty(i);
            var tag = entry.getCompoundOrEmpty("nbt");
            if (tag.getInt("TileX").isEmpty() || tag.getInt("TileY").isEmpty() || tag.getInt("TileZ").isEmpty()) continue;
            // The source tile was in the author's world. A placed structure
            // uses the template-local integer blockPos as the attachment.
            ListTag local = entry.getList("blockPos").orElseThrow();
            attachments.add(new Attachment(tag.getString("id").orElseThrow(),
                local.getInt(0).orElseThrow(), local.getInt(1).orElseThrow(), local.getInt(2).orElseThrow(),
                tag.getCompoundOrEmpty("Item").getString("id").orElse(null)));
        }
        return new Template(archive, Math.max(1,palettes.size()), blocks.size(), connectors,
            fallbackAir == 0 ? null : fallbackAir, picked, attachments);
    }

    public static void main(String[] args) throws Exception {
        boolean upgrade = args.length > 0 && args[0].equals("--upgrade-blocks");
        int start = upgrade ? 1 : 0;
        if (args.length < start + 2) throw new IllegalArgumentException("Expected [--upgrade-blocks] output.json ARCHIVE.jar ...");
        if (upgrade) {
            SharedConstants.tryDetectVersion();
            Bootstrap.bootStrap();
        }
        Map<String,Template> index = new TreeMap<>();
        Map<String,String> hashes = new TreeMap<>();
        for (int i = start + 1; i < args.length; i++) {
            Path file = Path.of(args[i]);
            String name = file.getFileName().toString();
            int before = index.size();
            try (var jar = new ZipFile(file.toFile())) {
                var entries = jar.entries();
                while (entries.hasMoreElements()) {
                    var entry = entries.nextElement();
                    var key = TEMPLATE.matcher(entry.getName());
                    if (!key.matches()) continue;
                    String id = key.group(1) + ":" + key.group(2);
                    if (index.containsKey(id)) throw new IllegalArgumentException("Ambiguous source for " + id);
                    try (InputStream input = jar.getInputStream(entry)) {
                        index.put(id, read(name,
                            NbtIo.readCompressed(input,NbtAccounter.create(MAX_TEMPLATE_BYTES)),upgrade));
                    } catch (Exception ex) {
                        throw new IllegalArgumentException("Cannot read " + id + " in " + file,ex);
                    }
                }
            }
            if (index.size() > before) {
                var digest = MessageDigest.getInstance("SHA-256");
                try (InputStream stream = Files.newInputStream(file)) {
                    byte[] buffer = new byte[65536];
                    int n;
                    while ((n = stream.read(buffer)) >= 0) digest.update(buffer,0,n);
                }
                if (hashes.put(name, HexFormat.of().formatHex(digest.digest())) != null)
                    throw new IllegalArgumentException("Duplicate archive name " + name);
            }
        }
        if (index.isEmpty()) throw new IllegalArgumentException("No template blocks supplied");
        int missing = index.values().stream().mapToInt(t -> t.fallbackAir == null ? 0 : t.fallbackAir).sum();
        if (missing != 0) System.err.println("Out-of-range palette entries resolved as air: " + missing);
        try (Writer out = Files.newBufferedWriter(Path.of(args[start]))) {
            new Gson().toJson(new Index(hashes,index),out);
        }
        System.out.println("Template samples for " + index.size() + " structures");
    }
}
