import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.IntTag;
import net.minecraft.nbt.ListTag;

// Run beside TemplateSamples on the trusted client and library classpath.
public final class TemplateSamplesCheck {
    private static CompoundTag row(int state) {
        var block = new CompoundTag();
        var pos = new ListTag();
        pos.add(IntTag.valueOf(2));
        pos.add(IntTag.valueOf(1));
        pos.add(IntTag.valueOf(0));
        block.put("pos", pos);
        block.putInt("state", state);
        return block;
    }

    public static void main(String[] args) {
        var nbt = new CompoundTag();
        var palette = new ListTag();
        var stone = new CompoundTag();
        stone.putString("Name", "stone");
        palette.add(stone);
        nbt.put("palette", palette);
        var blocks = new ListTag();
        blocks.add(row(0));
        nbt.put("blocks", blocks);
        var valid = TemplateSamples.read("test", nbt, false);
        if (valid.fallbackAir() != null || valid.samples().size() != 1 ||
                !"minecraft:stone".equals(valid.samples().getFirst().id())) throw new AssertionError(valid);
        blocks.add(row(1));
        blocks.add(row(-1));
        var sparse = TemplateSamples.read("test", nbt, false);
        if (sparse.blocks() != 3 || sparse.fallbackAir() != 2 || !valid.samples().equals(sparse.samples()))
            throw new AssertionError(sparse);
        var missing = new CompoundTag();
        missing.put("blocks", blocks);
        blocks.add(new CompoundTag());
        var empty = TemplateSamples.read("test", missing, false);
        if (empty.fallbackAir() != 4 || !empty.samples().isEmpty()) throw new AssertionError(empty);
        try {
            TemplateSamples.read("test", nbt, false);
            throw new AssertionError("A missing state tag must fail");
        } catch (java.util.NoSuchElementException expected) {
            System.out.println("Template palette checks passed");
        }
    }
}
