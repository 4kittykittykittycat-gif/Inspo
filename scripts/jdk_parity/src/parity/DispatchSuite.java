package parity;

import java.util.Arrays;
import java.util.function.Consumer;
import java.util.function.IntSupplier;
import java.util.function.Predicate;

/** An invokevirtual can select a private method on the symbolic owner.
 * A same-named overload on the receiver or on Object does not override it. */
public final class DispatchSuite {
    private static class Token {
        final byte[] data;
        Token(int value) { this.data = new byte[]{-1, (byte)value, 2}; }
        @Override public boolean equals(Object o) {
            return this == o || o instanceof Token other && equals(other);
        }
        private boolean equals(Token other) {
            return Arrays.equals(data, 1, 3, other.data, 1, 3);
        }
        @Override public int hashCode() { return data[1]; }
        private int select() { return 17; }
        int read() { return select(); }
        int dynamic() { return 1; }
        IntSupplier selection() { return this::select; }
        Predicate<Token> comparison() { return this::equals; }
        private static final class Child extends Token {
            Child(int value) { super(value); }
            public int select() { return 29; }
            public boolean equals(Token other) { return false; }
            @Override int dynamic() { return 2; }
        }
    }

    private interface Parent {
        private int select() { return 43; }
        default int read() { return select(); }
    }
    private static final class Implementation implements Parent {
        public int select() { return 71; }
    }

    public static void run(Consumer<String> out) {
        Token a = new Token(7), b = new Token(7), c = new Token(8);
        Token.Child child = new Token.Child(7);
        Token base = child;
        out.accept("dispatch.self=" + a.equals((Object)a));
        out.accept("dispatch.overload=" + a.equals((Object)b));
        out.accept("dispatch.different=" + a.equals((Object)c));
        out.accept("dispatch.nest=" + a.equals(b));
        out.accept("dispatch.private=" + base.read());
        out.accept("dispatch.child=" + child.select());
        out.accept("dispatch.shadow=" + base.select());
        out.accept("dispatch.virtual=" + base.dynamic());
        out.accept("dispatch.object=" + ((Object)child).equals(b));
        out.accept("dispatch.childOverload=" + child.equals(b));
        out.accept("dispatch.sameSite=" + base.equals(b) + "/" + child.equals(b) + "/" + base.equals(b));
        out.accept("dispatch.bound=" + base.selection().getAsInt());
        out.accept("dispatch.predicate=" + base.comparison().test(b));
        Implementation impl = new Implementation();
        out.accept("dispatch.iface=" + impl.read());
        out.accept("dispatch.concrete=" + impl.select());
    }

    public static void main(String[] args) { run(System.out::println); }
}
