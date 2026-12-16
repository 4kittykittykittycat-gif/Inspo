import java.lang.reflect.Field;
import java.lang.reflect.Method;
import net.minecraft.SharedConstants;
import net.minecraft.client.renderer.chunk.SectionCompiler;
import net.minecraft.client.renderer.chunk.Web263MeshOffload;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;

/** Run in a separate JVM against the patched game. No worker or renderer is required. */
public final class MeshStateCheck {
    private static Object table(String name) throws ReflectiveOperationException {
        Field field = Web263MeshOffload.class.getDeclaredField(name);
        field.setAccessible(true);
        return field.get(null);
    }

    private static void check(boolean ok, String detail) {
        if (!ok) throw new AssertionError(detail);
    }

    public static void main(String[] args) throws Exception {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        Method reset = Web263MeshOffload.class.getDeclaredMethod("resetStateTables", int.class);
        Method lookup = Web263MeshOffload.class.getDeclaredMethod("idOf", BlockState.class, SectionCompiler.class);
        reset.setAccessible(true);
        lookup.setAccessible(true);
        BlockState state = Blocks.STONE.defaultBlockState();
        int saved = state.web263Id;
        try {
            for (int size : new int[]{32,65534,65535,65536,94579,200000,30000}) {
                int capacity = (int)reset.invoke(null, size);
                byte[] known = (byte[])table("known");
                int[] need = (int[])table("stateNeed");
                byte[] bits = (byte[])table("stateBits");
                check(capacity == Math.min(size,65535) && known.length == capacity,"wire limit");
                int high = capacity - 1;
                // Pre-mark this one definition so that looking up an eligible
                // state requires no GPU data. Try it again after a wide id.
                check(known[high] == 0, "reset retained a definition");
                known[high] = 1;
                for (int raw : new int[]{high,capacity,65535,65536,94578,Integer.MAX_VALUE,high}) {
                    state.web263Id = raw;
                    int slot = (int)lookup.invoke(null, state, null);
                    check(state.web263Id == raw, "changed the game's id");
                    if (raw < capacity) {
                        check(slot == raw && (slot & 65535) == slot && need[slot] == 0,"low id changed");
                    } else {
                        check(slot == capacity && bits[slot] == 0, "unsafe fallback slot");
                        check((need[slot] & Web263MeshOffload.NEED_NEVER) != 0, "accepted wide center state");
                        check((need[slot] & Web263MeshOffload.NEED_NEVER_NEIGHBOUR) != 0, "accepted wide halo state");
                    }
                }
            }
        } finally {
            state.web263Id = saved;
        }
        System.out.println("Mesh state bounds, local fallback and reset checks passed");
    }
}
