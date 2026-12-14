import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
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

    public static void main(String[] arguments) {
        int n = Integer.parseInt(arguments[0]);
        System.out.println("dispatch " + dispatch(n));
        System.out.println("callbacks " + callbacks(n));
        System.out.println("collections " + collections(n));
        System.out.println("buffers " + buffers(n));
    }
}
