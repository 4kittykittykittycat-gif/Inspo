import java.lang.invoke.MethodHandles;
import java.lang.invoke.VarHandle;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.function.IntUnaryOperator;

/** Deterministic, side-effect-free test workloads. The runner compares every
 *  returned checksum with java before accepting any timing. */
public final class TranslatorProbe {
    private TranslatorProbe() {}

    interface Transform {
        int transform(int input);
    }

    static final class Add implements Transform {
        final int amount;
        Add(int amount) { this.amount = amount; }
        public int transform(int input) { return input + amount; }
    }

    static final class Rotate implements Transform {
        public int transform(int input) { return Integer.rotateLeft(input, 7); }
    }

    public static int dispatch(int n) {
        Transform[] steps = {new Add(17), new Rotate(), new Add(-59), new Rotate()};
        int result = 19;
        for (int i=0; i<n; i++) {
            result = steps[i & 3].transform(result ^ i);
        }
        return result;
    }

    public static int callbacks(int n) {
        IntUnaryOperator[] callbacks = new IntUnaryOperator[16];
        for (int i=0; i<callbacks.length; i++) {
            int mask = i * 71;
            callbacks[i] = x -> x * 31 ^ mask;
        }
        int result = 27;
        for (int i=0; i<n; i++) {
            result = callbacks[i & 15].applyAsInt(i + result);
        }
        return result;
    }

    public static int collections(int n) {
        HashMap<String,Integer> values = new HashMap<>();
        List<String> keys = new ArrayList<>();
        for (int i=0; i<128; i++) {
            String name = "key/" + i;
            keys.add(name);
            values.put(name, i);
        }
        int result = 0;
        for (int i=0; i<n; i++) {
            String name = keys.get(i & 127);
            int next = values.get(name) + i;
            values.put(name, next);
            result = 31 * result + next;
        }
        return result;
    }

    public static int insertions(int n) {
        HashMap<Integer,Integer> values = new HashMap<>();
        // The odd multiplier permutes keys without duplicates. Check growth,
        // removals, and the bucket order exposed by the JDK 25 iterator.
        for (int i=0; i<n; i++) values.put(i * 0x9e3779b9, i);
        for (int i=0; i<n; i+=5) values.remove(i * 0x9e3779b9);
        int result = values.size();
        for (var e : values.entrySet())
            result = 31 * result + e.getKey() + e.getValue();
        return result;
    }

    public static int allocations(int n) {
        // Keep the last few arrays alive and observable across iterations.
        int[][] ints = new int[64][];
        byte[][] bytes = new byte[64][];
        int result = 0;
        for (int i=0; i<n; i++) {
            int slot = i & 63;
            if (i >= 64) result = 31 * result + ints[slot][0] + bytes[slot][1];
            int[] a = ints[slot] = new int[4 + (i & 15)];
            byte[] b = bytes[slot] = new byte[24 + (i & 63)];
            a[0] = i ^ b[0];
            b[1] = (byte)(i * 19 + a[2]);
        }
        return result + ints[(n-1) & 63][0] + bytes[(n-1) & 63][1];
    }

    public static int buffers(int n) {
        ByteBuffer buffer = ByteBuffer.allocate(1024).order(ByteOrder.LITTLE_ENDIAN);
        int result = 0;
        for (int i=0; i<n; i++) {
            int offset = (i * 31) & 1020;
            int old = buffer.getInt(offset);
            int next = old * 73 + i;
            buffer.putInt(offset, next);
            result ^= buffer.getShort(offset) + 257 * buffer.getShort(offset + 2);
        }
        return result;
    }

    interface Listener {}
    interface Action {}
    interface Value {}
    static class Cell implements Value {
        volatile int count, listeners, waiters;

        static final VarHandle COUNT, LISTENERS, WAITERS;
        static {
            try {
                var lookup = MethodHandles.lookup();
                COUNT = lookup.findVarHandle(Cell.class, "count", int.class);
                LISTENERS = lookup.findVarHandle(Cell.class, "listeners", int.class);
                WAITERS = lookup.findVarHandle(Cell.class, "waiters", int.class);
            } catch (ReflectiveOperationException e) {
                throw new ExceptionInInitializerError(e);
            }
        }
    }
    static final class Completion extends Cell implements Listener, Action {}

    // Declaring class, receiver and inherited interfaces all participate
    // in the access checks on a successful update.
    public static int atomics(int n) {
        Completion cell = new Completion();
        int sum = 0;
        for (int i=0; i<(n >> 5); i++) {
            if (Cell.COUNT.compareAndSet(cell, i, i+1)) sum++;
            sum += (int) Cell.LISTENERS.getAndSet(cell, 1);
            sum += (int) Cell.WAITERS.getAndSet(cell, 2);
        }
        return sum * 31 + cell.count;
    }

    // The eight receiver classes share the declared field. Each also
    // hides it. Visit enough distinct receivers to leave a short inline
    // cache and exercise runtime resolution of both storage locations.
    static class Slot { int remaining; }
    static final class First extends Slot { int remaining = 3; }
    static final class Second extends Slot { int remaining = 5; }
    static final class Third extends Slot { int remaining = 7; }
    static final class Fourth extends Slot { int remaining = 11; }
    static final class Fifth extends Slot { int remaining = 13; }
    static final class Sixth extends Slot { int remaining = 17; }
    static final class Seventh extends Slot { int remaining = 19; }
    static final class Eighth extends Slot { int remaining = 23; }

    public static int fields(int n) {
        Slot[] values = {new First(), new Second(), new Third(), new Fourth(),
                         new Fifth(), new Sixth(), new Seventh(), new Eighth()};
        int hash = 1;
        for (int i=0; i<n; i++) {
            Slot value = values[i & 7];
            value.remaining += i;
            hash = 31 * hash + value.remaining;
        }
        hash = 31 * hash + ((First)values[0]).remaining;
        hash = 31 * hash + ((Second)values[1]).remaining;
        hash = 31 * hash + ((Third)values[2]).remaining;
        hash = 31 * hash + ((Fourth)values[3]).remaining;
        hash = 31 * hash + ((Fifth)values[4]).remaining;
        hash = 31 * hash + ((Sixth)values[5]).remaining;
        hash = 31 * hash + ((Seventh)values[6]).remaining;
        return 31 * hash + ((Eighth)values[7]).remaining;
    }

    private record Rule(String name, int revision) {}
    private record Step(Object input, Rule rule, boolean recursive) {}

    public static int recordKeys(int n) {
        // Nested records with repeated structural comparisons and hashes.
        // Allocate two independent sets so identity cannot decide equality.
        Step[] left = new Step[32], right = new Step[32];
        for (Step[] table : new Step[][] {left, right}) {
            for (int i=0; i<table.length; i++) {
                Object input = switch (i & 3) {
                    case 0 -> new Rule("A", i);
                    case 1 -> new Step(new Rule("B", i), new Rule("C", i+1), false);
                    case 2 -> "key";
                    default -> null;
                };
                table[i] = new Step(input, new Rule("rule", i % 5), (i & 2) == 0);
            }
        }
        int sum = 0;
        for (int i=0; i<n; i++) {
            Step a = left[i & 31], b = right[(i + ((i >> 5) & 1)) & 31];
            sum = 31*sum + (a.equals(b) ? a.hashCode() : b.hashCode());
        }
        return sum;
    }

    public static int formatting(int n) {
        // Class transforms repeatedly format member signatures and messages.
        String[] members = {"<init>", "read", "put", "size", "compute", "café", "移動", "write"};
        String[] types = {"()V", "(I)I", "(Ljava/lang/String;)V", "()J"};
        int hash = 1;
        for (int i = 0; i < n; i++) {
            String member = members[i & 7];
            String type = types[(i >> 3) & 3];
            String value = switch (i & 15) {
                case 0 -> String.format(Locale.ROOT, "%2$s %1$04d %<x %% %n", i, member);
                case 3 -> String.format(Locale.ROOT, "%-8s %s", member, type);
                case 5 -> String.format(Locale.ROOT, "Converting %s", member);
                default -> String.format(Locale.ROOT, "%s%s", member, type);
            };
            hash = 31 * hash + value.hashCode();
        }
        return hash;
    }

    public static void main(String[] arguments) {
        int n = Integer.parseInt(arguments[0]);
        System.out.println("dispatch " + dispatch(n));
        System.out.println("callbacks " + callbacks(n));
        System.out.println("collections " + collections(n));
        System.out.println("insertions " + insertions(n));
        System.out.println("allocations " + allocations(n));
        System.out.println("buffers " + buffers(n));
        System.out.println("atomics " + atomics(n));
        System.out.println("fields " + fields(n));
        System.out.println("recordKeys " + recordKeys(n));
        System.out.println("formatting " + formatting(n));
    }
}
