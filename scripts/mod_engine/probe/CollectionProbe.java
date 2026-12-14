import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/** Compare order with a specific JDK version, using only reproducible hashes.
 * No object identity, random salt, time or capacity reflection is involved. */
public final class CollectionProbe {
    private static int key(int i, boolean collide) {
        // Keep only bit 6 of the spread hash below bit 16. A tree bin must
        // split as its table doubles from 64 buckets to 128.
        return collide ? ((i << 16) | (i ^ ((i & 1) << 6))) : i * 0x9e3779b9;
    }

    public static int probe(int n, int mode) {
        boolean collision = mode == 1;
        boolean linked = mode == 2;
        Map<Integer, Integer> m = linked ? new LinkedHashMap<>(16, .75f, true) : new HashMap<>();
        Set<Integer> s = linked ? new LinkedHashSet<>() : new HashSet<>();
        m.put(null, -42);
        s.add(null);
        for (int i = 0; i < n; i++) {
            int k = key(i, collision);
            if (i % 5 == 0) m.computeIfAbsent(k, v -> v + 7);
            else m.put(k, i);
            s.add(k);
        }
        int result = m.remove(null);
        if (!s.remove(null)) throw new AssertionError();
        for (int i = 1; i < n; i += 3) {
            int k = key(i, collision);
            result = 31 * result + m.remove(k);
            if (!s.remove(k)) throw new AssertionError();
        }
        for (int i = 0; i < n; i += 4) {
            int k = key(i, collision);
            result = 31 * result + m.merge(k, -i, Integer::sum);
            s.add(k);
        }
        for (int i = 0; i < n; i += 12) result ^= m.get(key(i, collision));
        Iterator<Map.Entry<Integer, Integer>> it = m.entrySet().iterator();
        int p = 0;
        while (it.hasNext()) {
            var e = it.next();
            result = 31 * result + e.getKey() + e.getValue();
            if (++p % 7 == 0) it.remove();
            else e.setValue(~e.getValue());
        }
        for (var e : m.entrySet()) result = 31 * result + e.getValue();
        Iterator<Integer> keys = s.iterator();
        while (keys.hasNext()) {
            result = 31 * result + keys.next();
            if (++p % 7 == 0) keys.remove();
        }
        for (int k : s) result = 31 * result + k;
        result = result * 31 + m.size() + 3 * s.size();
        m.clear();
        s.clear();
        m.put(1, n);
        s.add(1);
        if (m.size() != 1 || s.size() != 1 || m.get(1) != n || !s.contains(1)) throw new AssertionError();
        return result;
    }

    public static void main(String[] args) {
        for (int mode = 0; mode < 3; mode++) {
            for (int n : new int[] {0, 8, 9, 48, 49, 129, 255, 256, 257, 511, 512, 513, 1023, 1024, 1025, 4097}) {
                if (mode == 1 && n > 257) continue;
                System.out.println(n + " " + mode + " " + probe(n, mode));
            }
        }
    }
}
