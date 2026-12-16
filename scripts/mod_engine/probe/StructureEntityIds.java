import java.io.PrintWriter;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.zip.ZipFile;
import com.mojang.datafixers.DataFixer;
import net.minecraft.SharedConstants;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.IntTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.visitors.CollectFields;
import net.minecraft.nbt.visitors.FieldSelector;
import net.minecraft.server.Bootstrap;
import net.minecraft.util.ProblemReporter;
import net.minecraft.util.datafix.DataFixTypes;
import net.minecraft.util.datafix.DataFixers;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.level.storage.TagValueInput;

/**
 * Compare missing entity identifiers before and after the installed structure fixer.
 * Use the game's registries for both decodes. Mod archives are data only.
 */
public final class StructureEntityIds {
    private static int structures, records, missing, unresolved, mismatches;
    private static RegistryAccess registries;

    private static NbtAccounter quota() {
        return NbtAccounter.create(67108864L);
    }

    private record Lookup(String key,boolean absent) {}

    private static Lookup lookup(CompoundTag data) {
        var reader = TagValueInput.create(ProblemReporter.DISCARDING,registries,data);
        return new Lookup(reader.getStringOr("id","[invalid]"),EntityType.by(reader).isEmpty());
    }

    private static ListTag converted(DataFixer fixer,CompoundTag input,int version,int size,String name) {
        var updated = DataFixTypes.STRUCTURE.updateToCurrentVersion(fixer,input.copy(),version);
        var saved = updated.getListOrEmpty("entities");
        if (saved.size()!=size) throw new AssertionError("Changed entity count in "+name);
        return saved;
    }

    private static void check(Path path, PrintWriter report) throws Exception {
        try (var zip = new ZipFile(path.toFile())) {
            for (var entry : Collections.list(zip.entries())) {
                String name = entry.getName();
                if (!name.startsWith("data/") || !name.contains("/structure/") || !name.endsWith(".nbt")) continue;
                structures++;
                var fields = new CollectFields(new FieldSelector(IntTag.TYPE,"DataVersion"),
                    new FieldSelector(ListTag.TYPE,"entities"));
                try (var in = zip.getInputStream(entry)) {
                    NbtIo.parseCompressed(in,fields,quota());
                }
                if (!(fields.getResult() instanceof CompoundTag raw)) throw new AssertionError(name);
                var rows = raw.getListOrEmpty("entities");
                records += rows.size();
                var candidates = new ArrayList<Integer>();
                for (int i=0; i<rows.size(); i++) {
                    var data = rows.getCompoundOrEmpty(i).getCompoundOrEmpty("nbt");
                    if (data.getStringOr("id","").isBlank()) candidates.add(i);
                }
                if (candidates.isEmpty()) continue;
                missing += candidates.size();
                int version = raw.getIntOr("DataVersion",500);
                CompoundTag input;
                try (var in = zip.getInputStream(entry)) {
                    input = NbtIo.readCompressed(in,quota());
                }
                var saved = converted(DataFixers.getDataFixer(),input,version,rows.size(),name);
                var port = converted(webcraft.probe.DataFixers.getDataFixer(),input,version,rows.size(),name);
                for (int i : candidates) {
                    var official = lookup(saved.getCompoundOrEmpty(i).getCompoundOrEmpty("nbt"));
                    var browser = lookup(port.getCompoundOrEmpty(i).getCompoundOrEmpty("nbt"));
                    if (official.absent()) unresolved++;
                    if (!official.equals(browser)) mismatches++;
                    report.println(path.getFileName()+"\t"+name+"\t"+version+"\t"+i+"\t"+official.key()
                        +"\t"+official.absent()+"\t"+browser.key()+"\t"+browser.absent());
                }
            }
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length<2) throw new IllegalArgumentException("Expected output path and archive paths");
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        registries = RegistryAccess.fromRegistryOfRegistries(BuiltInRegistries.REGISTRY);
        var control = new CompoundTag();
        control.putString("id","minecraft:pig");
        if (lookup(control).absent() || !lookup(new CompoundTag()).absent())
            throw new AssertionError("Entity registry controls failed");
        try (var out = new PrintWriter(args[0], java.nio.charset.StandardCharsets.UTF_8)) {
            for (int i=1; i<args.length; i++) check(Path.of(args[i]),out);
            if (out.checkError()) throw new java.io.IOException(args[0]);
        }
        if (structures==0 || records==0 || missing==0) throw new AssertionError("No missing entity IDs to compare");
        if (mismatches!=0) throw new AssertionError(mismatches+" mismatched entity IDs");
        System.out.println("Checked "+structures+" structures, "+records+" entities, "
            +missing+" missing IDs, "+unresolved+" unresolved after update");
    }
}
