import com.mojang.serialization.Dynamic;
import java.util.Arrays;
import java.util.List;
import net.minecraft.SharedConstants;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtOps;
import net.minecraft.util.datafix.DataFixers;
import net.minecraft.util.datafix.fixes.References;

/** Run with the TeaVM DataFixers twin first on the class path. */
public final class StructureUpgradeCheck {
    private static CompoundTag entry(String id) {
        CompoundTag tag = new CompoundTag();
        tag.putString("id",id);
        tag.putInt("TileX",1417);
        tag.putInt("TileY",-56);
        tag.putInt("TileZ",226);
        tag.putByte("Facing",(byte)1);
        return tag;
    }

    private static CompoundTag update(CompoundTag tag,int from,int to) {
        CompoundTag root = new CompoundTag();
        ListTag list = new ListTag();
        CompoundTag entity = new CompoundTag();
        entity.put("nbt",tag);
        list.add(entity);
        root.put("entities",list);
        var value = DataFixers.getDataFixer().update(References.STRUCTURE,new Dynamic<>(NbtOps.INSTANCE,root),from,to);
        if (!(value.getValue() instanceof CompoundTag result)) throw new AssertionError("No structure data");
        return result.getListOrEmpty("entities").getCompoundOrEmpty(0).getCompoundOrEmpty("nbt");
    }

    private static void unchanged(CompoundTag tag,int from,int to) {
        CompoundTag actual = update(tag.copy(),from,to);
        if (!actual.equals(tag)) throw new AssertionError("Unexpected change "+tag+" -> "+actual);
    }

    private static CompoundTag withState(String id,String field) {
        var tag = new CompoundTag();
        tag.putString("id",id);
        var state = new CompoundTag();
        state.putString("Name","minecraft:stone");
        var properties = new CompoundTag();
        properties.putString("test","retain");
        state.put("Properties",properties);
        tag.put(field,state);
        return tag;
    }

    private static void states(int target) {
        for (String group : List.of("BlockState falling_block", "inBlockState arrow spectral_arrow trident",
                "carriedBlockState enderman", "block_state tnt block_display",
                "DisplayState minecart chest_minecart furnace_minecart hopper_minecart spawner_minecart tnt_minecart command_block_minecart")) {
            String[] keys = group.split(" ");
            String field = keys[0];
            for (int i=1; i<keys.length; i++) {
                var input = withState("minecraft:"+keys[i],field);
                var fixed = update(input.copy(),5005,5006);
                var state = fixed.getCompoundOrEmpty(field);
                if (!state.getStringOr("id","").equals("minecraft:stone") ||
                        !state.getCompoundOrEmpty("properties").getStringOr("test","").equals("retain") ||
                        state.contains("Name") || state.contains("Properties")) throw new AssertionError("Bad state "+fixed);
                unchanged(fixed,5005,5006);
                unchanged(input,5006,target);
                unchanged(input,5004,5005);
                unchanged(withState("example:"+keys[i],field),5005,target);
                unchanged(withState("minecraft:armor_stand",field),5005,target);
                unchanged(withState("minecraft:"+keys[i],"custom_data"),5005,target);
            }
        }
        var carrier = withState("minecraft:minecart","BlockState");
        var riders = new ListTag();
        riders.add(withState("falling_block","BlockState"));
        carrier.put("Passengers",riders);
        var result = update(carrier.copy(),4100,target);
        var rider = result.getListOrEmpty("Passengers").getCompoundOrEmpty(0);
        if (!result.getCompoundOrEmpty("BlockState").contains("Name") ||
                !rider.getCompoundOrEmpty("BlockState").contains("id")) throw new AssertionError("Bad passenger "+result);
        var early = withState("minecraft:tnt","block_state");
        if (!update(early,3682,target).getCompoundOrEmpty("block_state").getStringOr("id","").equals("minecraft:tnt"))
            throw new AssertionError("Missing default state");
        unchanged(withState("minecraft:block_display","block_state"),3324,target);
        unchanged(withState("minecraft:trident","inBlockState"),1469,target);
        var malformed = withState("minecraft:falling_block","BlockState");
        malformed.putInt("BlockState",42);
        unchanged(malformed,5005,target);
    }

    public static void main(String[] args) {
        SharedConstants.tryDetectVersion();
        int target = SharedConstants.getCurrentVersion().dataVersion().version();
        states(target);
        for (String id : List.of("minecraft:item_frame","minecraft:glow_item_frame","minecraft:painting","minecraft:leash_knot","painting")) {
            for (int from : new int[]{3105,4313}) {
                CompoundTag result = update(entry(id),from,target);
                if (!Arrays.equals(new int[]{1417,-56,226},result.getIntArray("block_pos").orElse(null)) ||
                        result.contains("TileX") || result.contains("TileY") || result.contains("TileZ") ||
                        result.getIntOr("Facing",0)!=1) throw new AssertionError("Bad attachment "+result);
                unchanged(result,from,target);
            }
        }
        CompoundTag missing = entry("minecraft:painting");
        missing.remove("TileY");
        unchanged(missing,3105,target);
        missing.putString("TileY","invalid");
        unchanged(missing,3105,target);
        unchanged(entry("example:painting"),3105,target);
        unchanged(entry("minecraft:armor_stand"),3105,target);
        unchanged(entry("minecraft:item_frame"),4314,target);
        unchanged(entry("minecraft:item_frame"),3105,4313);
        unchanged(new CompoundTag(),3105,target);
        System.out.println("Structure attachment, entity state, version and malformed record checks passed");
    }
}
