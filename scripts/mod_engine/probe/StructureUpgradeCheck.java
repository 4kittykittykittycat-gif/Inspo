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

    public static void main(String[] args) {
        SharedConstants.tryDetectVersion();
        int target = SharedConstants.getCurrentVersion().dataVersion().version();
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
        System.out.println("Structure attachment versions, signed coordinates and malformed record checks passed");
    }
}
