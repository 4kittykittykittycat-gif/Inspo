import com.google.gson.Gson;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.resources.Identifier;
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
    // This is Minecraft's estimate of the decoded Java graph. A 9.3 MB
    // template in the locked corpus already exceeds 64 MiB after decoding.
    private static final long MAX_TEMPLATE_BYTES = 128L * 1024 * 1024;
    private static final Pattern TEMPLATE = Pattern.compile("data/([a-z0-9_.-]+)/structure/([a-z0-9_./-]+)\\.nbt");
    private static final Set<String> EMPTY = Set.of("minecraft:air","minecraft:cave_air","minecraft:void_air",
        "minecraft:structure_void","minecraft:structure_block","minecraft:jigsaw");

    record Sample(String id, int x, int y, int z) { }
    record Attachment(String id, int x, int y, int z, String item) { }
    record Template(String archive, int palettes, int blocks, int connectors, List<Sample> samples,
                    List<Attachment> attachments) { }
    record Index(Map<String,String> archives, Map<String,Template> templates) { }

    private static Template read(String archive, CompoundTag nbt) {
        ListTag palettes = nbt.getListOrEmpty("palettes");
        ListTag palette = palettes.isEmpty() ? nbt.getList("palette").orElseThrow() : palettes.getList(0).orElseThrow();
        // Older palettes may leave off the default namespace. Use the same
        // parser as the game, once per palette entry rather than per block.
        String[] names = new String[palette.size()];
        for (int i = 0; i < names.length; ++i) {
            CompoundTag entry = palette.getCompound(i).orElseThrow();
            String raw = entry.getString("id").or(() -> entry.getString("Name")).orElseThrow();
            names[i] = Identifier.parse(raw).toString();
        }
        ListTag blocks = nbt.getList("blocks").orElseThrow();
        Map<String,List<Sample>> types = new LinkedHashMap<>();
        int connectors = 0;
        for (int i = 0; i < blocks.size(); i++) {
            CompoundTag row = blocks.getCompound(i).orElseThrow();
            int state = row.getInt("state").orElseThrow();
            String id = names[state];
            if (id.equals("minecraft:jigsaw")) ++connectors;
            if (EMPTY.contains(id)) continue;
            ListTag pos = row.getList("pos").orElseThrow();
            types.computeIfAbsent(id, ignored -> new ArrayList<>()).add(new Sample(id,
                pos.getInt(0).orElseThrow(), pos.getInt(1).orElseThrow(), pos.getInt(2).orElseThrow()));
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
        return new Template(archive, Math.max(1,palettes.size()), blocks.size(), connectors, picked, attachments);
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 2) throw new IllegalArgumentException("Expected output.json ARCHIVE.jar ...");
        Map<String,Template> index = new TreeMap<>();
        Map<String,String> hashes = new TreeMap<>();
        for (int i = 1; i < args.length; i++) {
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
                            NbtIo.readCompressed(input,NbtAccounter.create(MAX_TEMPLATE_BYTES))));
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
        try (Writer out = Files.newBufferedWriter(Path.of(args[0]))) {
            new Gson().toJson(new Index(hashes,index),out);
        }
        System.out.println("Template samples for " + index.size() + " structures");
    }
}
