import java.io.BufferedWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collections;
import java.util.zip.ZipFile;
import net.minecraft.SharedConstants;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.IntTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.visitors.CollectFields;
import net.minecraft.nbt.visitors.FieldSelector;
import net.minecraft.server.Bootstrap;
import net.minecraft.util.datafix.DataFixTypes;
import net.minecraft.util.datafix.DataFixers;

/** Compare selected entity fields. Never put the sampled archives on the class path. */
public final class StructureAttachments {
    private static final String[] STATES = {"BlockState","block_state","carriedBlockState","DisplayState","inBlockState"};

    private static boolean hasState(CompoundTag entity) {
        for (String key : STATES) if (entity.contains(key)) return true;
        for (var child : entity.getListOrEmpty("Passengers")) {
            if (child instanceof CompoundTag passenger && hasState(passenger)) return true;
        }
        return false;
    }

    private static void states(BufferedWriter out, String path, CompoundTag before, CompoundTag after) throws Exception {
        for (String key : STATES) {
            if (!before.contains(key)) continue;
            out.write(path+"\t"+before.getStringOr("id","")+"\t"+key+"\t"+before.get(key)+"\t"+after.get(key));
            out.newLine();
        }
        var riders = before.getListOrEmpty("Passengers");
        var fixed = after.getListOrEmpty("Passengers");
        for (int i=0; i<riders.size(); i++) {
            states(out,path+"."+i,riders.getCompoundOrEmpty(i),fixed.getCompoundOrEmpty(i));
        }
    }

    private static int readArchive(Path archive, BufferedWriter out, boolean blockStates) throws Exception {
        int count = 0;
        try (ZipFile zip = new ZipFile(archive.toFile())) {
            for (var entry : Collections.list(zip.entries())) {
                String name = entry.getName();
                if (!name.startsWith("data/") || !name.contains("/structure/") || !name.endsWith(".nbt")) continue;
                var fields = new CollectFields(new FieldSelector(IntTag.TYPE,"DataVersion"),
                    new FieldSelector(ListTag.TYPE,"entities"));
                try (var in = zip.getInputStream(entry)) {
                    NbtIo.parseCompressed(in,fields,NbtAccounter.create(67108864L));
                } catch (Exception e) {
                    throw new IllegalStateException("Cannot read "+archive+" "+name,e);
                }
                if (!(fields.getResult() instanceof CompoundTag template))
                    throw new AssertionError("Invalid structure "+name);
                ListTag entities = template.getListOrEmpty("entities");
                int version = template.getIntOr("DataVersion",0);
                for (int i=0; i<entities.size(); i++) {
                    CompoundTag row = entities.getCompoundOrEmpty(i);
                    CompoundTag original = row.getCompoundOrEmpty("nbt");
                    if (blockStates ? !hasState(original) :
                            !original.contains("TileX") && !original.contains("TileY") && !original.contains("TileZ")) continue;
                    // Run one complete entity record at a time so unrelated blocks,
                    // palettes and other entities cannot affect the comparison.
                    CompoundTag input = new CompoundTag();
                    ListTag one = new ListTag();
                    one.add(row.copy());
                    input.put("entities",one);
                    var fixed = DataFixTypes.STRUCTURE.updateToCurrentVersion(DataFixers.getDataFixer(),input,version);
                    CompoundTag changed = fixed.getListOrEmpty("entities").getCompoundOrEmpty(0).getCompoundOrEmpty("nbt");
                    if (changed.isEmpty()) throw new AssertionError("Missing entity in "+name);
                    if (blockStates) {
                        states(out,archive.getFileName()+"\t"+name+"\t"+version+"\t"+i,original,changed);
                        count++;
                        continue;
                    }
                    String pos = changed.getIntArray("block_pos").map(Arrays::toString).orElse("absent");
                    out.write(archive.getFileName()+"\t"+name+"\t"+version+"\t"+i+"\t"+original.getStringOr("id","")
                        +"\t"+pos+"\t"+changed.contains("TileX")+"\t"+changed.contains("TileY")+"\t"+changed.contains("TileZ"));
                    out.newLine();
                    count++;
                }
            }
        }
        return count;
    }

    public static void main(String[] args) throws Exception {
        if (args.length<3 || !(args[0].equals("vanilla") || args[0].equals("port")))
            throw new IllegalArgumentException("Expected vanilla|port, output file, optional --states and archive paths");
        boolean blockStates = args[2].equals("--states");
        SharedConstants.tryDetectVersion();
        if (args[0].equals("vanilla")) Bootstrap.bootStrap();
        int count = 0,archives = 0;
        try (var out = Files.newBufferedWriter(Path.of(args[1]))) {
            for (int i=blockStates ? 3 : 2; i<args.length; i++) {
                int rows = readArchive(Path.of(args[i]),out,blockStates);
                if (rows>0) archives++;
                count += rows;
            }
        }
        if (count==0) throw new AssertionError("No matching templates");
        System.out.println("Checked "+count+" legacy entity records from "+archives+" archives");
    }
}
