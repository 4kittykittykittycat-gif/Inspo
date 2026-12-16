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
    // Some game iterators reuse a single cursor. Mutating a key while it
    // is in a collection is outside the portable Set/Map contract. Model
    // the concrete JDK used by the game, including its insertion hashes.
    private static final class Cursor {
        int position;
        static int hashes;
        static Set<Integer> nested;
        @Override public int hashCode() { hashes++; return position; }
        @Override public boolean equals(Object o) {
            if (nested != null && !nested.contains(5)) throw new AssertionError();
            return o instanceof Cursor c && position == c.position;
        }
    }

    private static int countedKeys(int n, int mode) {
        Set<Cursor> s = mode == 7 ? new HashSet<>() : new LinkedHashSet<>();
        Map<Cursor,Integer> m = mode == 9 ? new HashMap<>() : new LinkedHashMap<>();
        Cursor.hashes = 0;
        Cursor.nested = new HashSet<>();
        Cursor.nested.add(5);
        int result = 0;
        for (int i = 0; i < n; i++) {
            Cursor key = new Cursor();
            key.position = i << 6;
            if (mode < 9) s.add(key);
            else m.put(key, i);
        }
        result = Cursor.hashes;
        for (int i = 0; i < n; i++) {
            Cursor copy = new Cursor();
            copy.position = i << 6;
            result = 31 * result + (mode < 9 ? (s.contains(copy) ? 1 : 0) : m.getOrDefault(copy, -1));
            result = 31 * result + (mode < 9 ? (s.remove(copy) ? 1 : 0) : m.remove(copy));
        }
        Cursor.nested = null;
        return 31 * result + Cursor.hashes + s.size() + m.size();
    }

    private static int movingKey(int n, int mode) {
        Cursor key = new Cursor();
        Set<Cursor> s = mode == 3 ? new HashSet<>() : new LinkedHashSet<>();
        Map<Cursor,Integer> m = mode == 5 ? new HashMap<>() : new LinkedHashMap<>();
        int result = 0;
        for (int i = 0; i < n; i++) {
            // Same small table bucket, different full hash.
            key.position = i << 6;
            if (mode < 5) {
                result = 31 * result + (s.contains(key) ? 1 : 0);
                result = 31 * result + (s.add(key) ? 2 : 0);
                result = 31 * result + (s.add(key) ? 4 : 0);
            } else {
                result = 31 * result + m.getOrDefault(key, -1);
                result = 31 * result + (m.put(key, i) == null ? 1 : 0);
            }
        }
        result = 31 * result + s.size() + m.size();
        for (int i = n - 1; i >= 0; i--) {
            key.position = i << 6;
            Cursor copy = new Cursor();
            copy.position = key.position;
            result = 31 * result + (mode < 5 ? (s.contains(copy) ? 2 : 0) : m.getOrDefault(copy, -1));
        }
        return result;
    }

    private static int mixedKeys(int n, int mode) {
        Set<Object> keys = mode == 11 ? new HashSet<>() : new LinkedHashSet<>();
        Cursor key = new Cursor();
        Cursor.hashes = 0;
        keys.add(key);
        key.position = 64;
        for (int i = 0; i < n; i++) keys.add("stone" + i);
        int result = Cursor.hashes;
        result = 31 * result + (keys.contains(key) ? 1 : 0);
        result = 31 * result + (keys.add(key) ? 2 : 0);
        result = 31 * result + (keys.remove(key) ? 4 : 0);
        key.position = 0;
        result = 31 * result + (keys.contains(key) ? 8 : 0);
        for (int i = 0; i < n; i++) {
            String text = "stone" + i;
            result = 31 * result + (keys.contains(text) ? 1 : 0);
            result = 31 * result + (keys.remove(text) ? 2 : 0);
        }
        return 31 * result + keys.size() + Cursor.hashes;
    }

    // HashMap compares the lookup object with the stored key. Exercise a
    // view into a string-keyed table and an exception thrown by the view.
    private static final class Query {
        final String text;
        final boolean fail;
        Query(String text, boolean fail) { this.text = text; this.fail = fail; }
        @Override public int hashCode() { return text.hashCode(); }
        @Override public boolean equals(Object other) {
            if (fail) throw new IllegalStateException("comparison");
            return text.equals(other);
        }
    }
    private static int stringLookup(int n, int mode) {
        Map<Object,Integer> map = mode == 13 ? new HashMap<>() : new LinkedHashMap<>();
        for (int i = 0; i < n; i++) map.put("cell"+i,i);
        String id = "cell"+(n-1);
        var key = new Query(id,false);
        int result = map.getOrDefault(key,-1);
        try {
            map.get(new Query(id,true));
        } catch (IllegalStateException ex) {
            result = result * 31 + ex.getMessage().length();
        }
        Integer before = map.put(key, -12);
        result = result * 31 + (before == null ? 0 : before);
        result = result * 31 + map.size();
        result = result * 31 + map.getOrDefault(id,-1);
        map.remove(key);
        result = result * 31 + (map.containsKey(id) ? 1 : 0);
        map.put("new",99);
        var added = new Query("new",false);
        result = result * 31 + map.getOrDefault(added,-1);
        map.remove("new");
        return result * 31 + (map.containsKey(added) ? 1 : 0);
    }

    private static int key(int i, boolean collide) {
        // Keep only bit 6 of the spread hash below bit 16. A tree bin must
        // split as its table doubles from 64 buckets to 128.
        return collide ? ((i << 16) | (i ^ ((i & 1) << 6))) : i * 0x9e3779b9;
    }

    public static int probe(int n, int mode) {
        if (mode >= 13) return stringLookup(n,mode);
        if (mode >= 11) return mixedKeys(n, mode);
        if (mode >= 7) return countedKeys(n, mode);
        if (mode >= 3) return movingKey(n, mode);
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
        for (int mode = 3; mode <= 14; mode++)
            for (int n : new int[] {1,2,6,7,9,33,257,1025})
                System.out.println(n + " " + mode + " " + probe(n, mode));
        for (int mode = 0; mode < 3; mode++) {
            for (int n : new int[] {0, 8, 9, 48, 49, 129, 255, 256, 257, 511, 512, 513, 1023, 1024, 1025, 4097}) {
                if (mode == 1 && n > 257) continue;
                System.out.println(n + " " + mode + " " + probe(n, mode));
            }
        }
    }
}
