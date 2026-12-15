import java.util.HashMap;
import java.util.HashSet;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;

/** Exercise mutable positions as lookup keys in sets of immutable positions. */
public final class PositionTraversal {
    public static String run(int r) {
        var offset = new BlockPos(-799, 72, 902);
        var cursor = new BlockPos.MutableBlockPos();
        var seen = new HashSet<BlockPos>();
        var pending = new HashSet<BlockPos>();
        var next = new HashSet<BlockPos>();
        var placed = new HashMap<BlockPos,Integer>();
        int round = 0, visited = 0, hash = 0;
        pending.add(new BlockPos(0, 0, 0));
        while (!pending.isEmpty()) {
            if (++round > 3 * r + 2) throw new AssertionError("Unbounded growth");
            for (var p : pending) {
                for (var direction : Direction.values()) {
                    cursor.set(p).move(direction);
                    var destination = cursor.offset(offset);
                    if (seen.contains(cursor)) continue;
                    int x = cursor.getX(), y = cursor.getY(), z = cursor.getZ();
                    int d2 = x*x + y*y + z*z;
                    if (d2 < r*r) {
                        var immutable = cursor.immutable();
                        var prior = placed.put(destination,d2);
                        if (prior != null && prior.intValue() != d2) throw new AssertionError("Offset alias");
                        if (next.add(immutable)) hash += destination.hashCode() * (1 + round);
                    }
                    ++visited;
                }
            }
            seen.addAll(pending);
            pending.clear();
            pending.addAll(next);
            next.clear();
        }
        return round+" "+seen.size()+" "+placed.size()+" "+visited+" "+hash;
    }
    public static void main(String[] args) {
        for (var arg : args) System.out.println(arg+" "+run(Integer.parseInt(arg)));
    }
}
