import com.mojang.datafixers.DSL.TypeReference;
import com.mojang.datafixers.DataFixer;
import com.mojang.serialization.Dynamic;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;
import java.util.zip.ZipFile;
import net.minecraft.SharedConstants;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.NbtOps;
import net.minecraft.nbt.Tag;
import net.minecraft.nbt.TagParser;
import net.minecraft.server.Bootstrap;
import net.minecraft.util.datafix.DataFixers;
import net.minecraft.util.datafix.fixes.References;

/** Compare a package-relocated port to the signed game in the same JVM. No mod code on the class path. */
public final class StructureItems {
    private static DataFixer official, port;
    private static int current, cases, templates, containers, stacks, removed, changed, differences;
    private static final Set<String> METADATA = new TreeSet<>();

    private static CompoundTag update(DataFixer fixer, TypeReference type, CompoundTag input, int from, int to) {
        var root = input.copy();
        if (type == References.STRUCTURE) {
            var row = new CompoundTag();
            row.put("nbt", root);
            var rows = new ListTag();
            rows.add(row);
            root = new CompoundTag();
            root.put("blocks", rows);
        }
        var fixed = (CompoundTag) fixer.update(type, new Dynamic<>(NbtOps.INSTANCE, root), from, to).getValue();
        return type != References.STRUCTURE ? fixed :
                fixed.getListOrEmpty("blocks").getCompoundOrEmpty(0).getCompoundOrEmpty("nbt");
    }

    private static CompoundTag container(String id, CompoundTag stack) {
        var be = new CompoundTag();
        be.putString("id", id);
        be.putString("other", "unchanged");
        if (id.endsWith("brushable_block") || id.endsWith("decorated_pot")) {
            be.put("item", stack);
        } else {
            var items = new ListTag();
            items.add(stack);
            be.put("Items", items);
        }
        return be;
    }

    private static void compare(TypeReference type, CompoundTag input, int from, int to) {
        CompoundTag expected = update(official, type, input, from, to);
        CompoundTag actual = update(port, type, input, from, to);
        if (!expected.equals(actual)) {
            if (differences++ < 24)
                System.err.println(type.typeName() + " " + from + " -> " + to + " " + input +
                        " expected " + expected + " got " + actual);
        }
        cases++;
    }

    private static void boundaries() throws Exception {
        var air = TagParser.parseCompoundFully("{id:'minecraft:air',Count:0b}");
        var brick = TagParser.parseCompoundFully("{id:'minecraft:brick',Count:3b,Slot:2b}");
        for (String id : new String[]{"minecraft:brushable_block","minecraft:chest","minecraft:decorated_pot",
                "minecraft:chiseled_bookshelf","minecraft:crafter","example:brushable_block","example:chest"}) {
            for (var stack : new CompoundTag[]{air, brick}) {
                var be = container(id, stack);
                for (int from : new int[]{3203,3204,3326,3327,3437,3438,3681,3682,3817,3818,3819,3832,3833,current})
                    compare(References.STRUCTURE, be, from, current);
                for (int to : new int[]{3700,3817,3818,3819,3832,3833})
                    compare(References.STRUCTURE, be, 3700, to);
                compare(References.BLOCK_ENTITY, be, 3700, current);
            }
        }
        for (String raw : new String[]{
                "{id:'air',Count:1b}", "{id:'pack:air',Count:1b}", "{Count:2b}",
                "{id:'minecraft:stick'}", "{id:'stone',Count:0b,count:1}", "{id:'brick',Count:2b,count:1}",
                "{id:'minecraft:stick',Count:-1b}", "{id:'pack:test',count:0}",
                "{id:'pack:test',count:2}", "{id:'minecraft:air',count:2}",
                "{id:'minecraft:stick',Count:1b,tag:{data:2,Damage:3,RepairCost:2}}",
                "{id:'minecraft:stick',Count:1b,tag:{Enchantments:[]}}",
                "{id:'minecraft:stick',Count:1b,tag:{Enchantments:[{id:'pack:enchant',lvl:320s}]}}",
                "{id:'minecraft:potion',Count:1b,tag:{Potion:'minecraft:water'}}",
                "{id:'minecraft:enchanted_book',Count:1b,tag:{StoredEnchantments:[{id:'minecraft:mending',lvl:2s}]}}",
                "{id:'minecraft:writable_book',Count:1b,tag:{pages:['one','two']}}",
                "{id:'minecraft:goat_horn',Count:1b,tag:{instrument:'minecraft:dream_goat_horn'}}"}) {
            var stack = TagParser.parseCompoundFully(raw);
            var be = container("brushable_block", stack);
            be.putString("LootTable", "pack:test");
            for (int to : new int[]{3818,3833,4306,4307,current}) {
                compare(References.STRUCTURE, be, 3700, to);
                compare(References.ITEM_STACK, stack, 3700, to);
            }
        }
        for (String raw : new String[]{
                "{id:'minecraft:scute',Count:2b,Slot:1b}",
                "{id:'other:scute',Count:2b,Slot:3b}",
                "{id:'minecraft:sword',Count:1b,tag:{Enchantments:[{id:'minecraft:sweeping',lvl:3s}]}}",
                "{id:'minecraft:stick',Count:1b,tag:{Enchantments:[{id:'old:zero',lvl:0s}]}}",
                "{id:'minecraft:stick',Count:1b,tag:{Enchantments:[{id:'x',lvl:5s},{id:'x',lvl:1s}]}}",
                "{id:'minecraft:stick',Count:1b,tag:{HideFlags:1,CustomModelData:7,custom:[1,2,3]}}",
                "{id:'minecraft:stick',Count:1b,tag:{display:{Name:'{\"text\":\"Name\"}',Lore:['[\"\",{\"text\":\"note\",\"italic\":false}]']}}}",
                "{id:'minecraft:leather_boots',Count:1b,tag:{display:{color:128},Trim:{material:'gold',pattern:'spire'}}}",
                "{id:'minecraft:potion',Count:1b,tag:{CustomPotionColor:0,CustomPotionEffects:[{Id:1b,Amplifier:2b,Duration:20}],HideFlags:32}}",
                "{id:'minecraft:enchanted_book',Count:1b,tag:{StoredEnchantments:[]}}",
                "{id:'minecraft:writable_book',Count:1b,tag:{pages:['a','b'],filtered_pages:{'0':'hidden'}}}",
                "{id:'minecraft:written_book',Count:1b,tag:{author:'X',title:'A',filtered_title:'B',pages:['{\"text\":\"one\"}'],resolved:1b}}",
                "{id:'minecraft:firework_rocket',Count:1b,tag:{Fireworks:{Flight:3b,Explosions:[{Type:1b,Colors:[I;2,4],Flicker:1b}]}}}",
                "{id:'minecraft:player_head',Count:1b,tag:{SkullOwner:{Id:[I;1,2,3,4]}}}",
                "{id:'minecraft:stick',Count:1b,tag:{AttributeModifiers:[{AttributeName:'generic.movement_speed',Name:'speed',Amount:0.1d,Slot:'feet',UUID:[I;1,2,3,4]}]}}",
                "{id:'minecraft:armor_stand',Count:1b,tag:{EntityTag:{HandItems:[{id:'stone',Count:1b},{}],HandDropChances:[0.085f,0.0f],Attributes:[{Name:'generic.max_health',Base:30.0d}]}}}",
                "{id:'pack:head',Count:1b,tag:{instrument:'pack:test',nested:{Items:[{id:'stone',Count:1b}]}}}"}) {
            var stack = TagParser.parseCompoundFully(raw);
            for (int to : new int[]{3818,4307,current}) {
                compare(References.STRUCTURE, container("minecraft:chest", stack), 3465, to);
                compare(References.ITEM_STACK, stack, 3465, to);
            }
        }
        var scute = TagParser.parseCompoundFully("{id:'minecraft:scute',Count:2b}");
        for (int from : new int[]{3799,3800}) compare(References.ITEM_STACK, scute, from, current);
        var model = TagParser.parseCompoundFully("{id:'minecraft:paper',count:2,components:{'minecraft:custom_model_data':4,'minecraft:custom_name':'{\"text\":\"X\"}','mod:custom':{Damage:1}}}");
        for (int to : new int[]{4174,4175,4289,4290,current}) compare(References.ITEM_STACK, model, 3821, to);
    }

    private static void checkStack(String key, Tag before, Tag expected, Tag actual) {
        stacks++;
        if (!java.util.Objects.equals(before, expected)) changed++;
        if (expected == null && before != null) removed++;
        if (java.util.Objects.equals(expected, actual)) return;
        if (expected instanceof CompoundTag a && actual instanceof CompoundTag b) {
            for (String field : new String[]{"id","Count","count","Slot"}) {
                if (!java.util.Objects.equals(a.get(field), b.get(field)))
                    throw new AssertionError(key + " differed in " + field + " expected " + a.get(field) + " got " + b.get(field));
            }
            String fields = "unknown";
            if (before instanceof CompoundTag stack)
                fields = new TreeSet<>(stack.getCompoundOrEmpty("tag").keySet()).toString();
            METADATA.add(fields);
            differences++;
            return;
        }
        throw new AssertionError(key + " removed or retained a different item");
    }

    private static void sample(String key, CompoundTag be, int version) {
        if (!be.contains("item") && be.getListOrEmpty("Items").isEmpty()) return;
        containers++;
        var expected = update(official, References.STRUCTURE, be, version, current);
        var actual = update(port, References.STRUCTURE, be, version, current);
        if (be.contains("item")) checkStack(key, be.get("item"), expected.get("item"), actual.get("item"));
        ListTag original = be.getListOrEmpty("Items");
        ListTag reference = expected.getListOrEmpty("Items");
        ListTag candidate = actual.getListOrEmpty("Items");
        if (original.size() != reference.size() || original.size() != candidate.size())
            throw new AssertionError(key + " inventory size changed");
        for (int i=0; i<original.size(); i++)
            checkStack(key, original.get(i), reference.get(i), candidate.get(i));
    }

    public static void main(String[] args) throws Exception {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        current = SharedConstants.getCurrentVersion().dataVersion().version();
        official = DataFixers.getDataFixer();
        port = webcraft.probe.DataFixers.getDataFixer();
        boundaries();
        System.out.println("Boundary comparisons " + cases + ", differences " + differences);
        if (differences != 0) throw new AssertionError("Boundary differences");
        for (String archive : args) {
            try (var zip = new ZipFile(archive)) {
                for (var entry : Collections.list(zip.entries())) {
                    String name = entry.getName();
                    if (!name.startsWith("data/") || !name.contains("/structure/") || !name.endsWith(".nbt"))
                        continue;
                    templates++;
                    CompoundTag template;
                    try (var input = zip.getInputStream(entry)) {
                        template = NbtIo.readCompressed(input, NbtAccounter.create(384L << 20));
                    }
                    int version = template.getIntOr("DataVersion", 500);
                    if (version >= 3833) continue;
                    var blocks = template.getListOrEmpty("blocks");
                    for (int i=0; i<blocks.size(); i++) {
                        var be = blocks.getCompoundOrEmpty(i).getCompound("nbt").orElse(null);
                        if (be != null) sample(name + "#" + i, be, version);
                    }
                }
            }
        }
        System.out.println("Archives " + args.length + ", templates " + templates + ", containers " + containers +
                ", stacks " + stacks + ", changed " + changed + ", removed " + removed);
        System.out.println("Metadata differences " + differences + " " + METADATA);
        if (differences != 0) throw new AssertionError("Inventory metadata differs from the signed game");
        if (args.length != 0 && (removed == 0 || changed <= removed)) throw new AssertionError("Missing fixture coverage");
    }
}
