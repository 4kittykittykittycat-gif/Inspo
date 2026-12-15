package parity;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;

/** Argument-list adapters used for delayed callbacks. Compare signatures and actual calls. */
public final class HandleSuite {
    @FunctionalInterface
    interface Trial { Object test() throws Throwable; }

    public static String join(String a, String b) {
        return a + "/" + b;
    }

    private static MethodHandle joiner() throws ReflectiveOperationException {
        return MethodHandles.lookup().findStatic(HandleSuite.class, "join",
            MethodType.methodType(String.class, String.class, String.class));
    }

    private static String observed;

    public static String bracket(String text) {
        return "[" + text + "]";
    }

    public static String triple(String a, String b, String c) {
        return a + ":" + b + ":" + c;
    }

    public static void observe(String text) {
        observed = text;
    }

    public static long add(int a, long b) {
        return a + b;
    }

    private static MethodHandle find(String name, Class<?> ret, Class<?>... args) throws ReflectiveOperationException {
        return MethodHandles.lookup().findStatic(HandleSuite.class, name, MethodType.methodType(ret, args));
    }

    private static MethodHandle bracketHandle() throws ReflectiveOperationException {
        return find("bracket", String.class, String.class);
    }

    private static MethodHandle addition() throws ReflectiveOperationException {
        return find("add", long.class, int.class, long.class);
    }

    private static void check(Consumer<String> out, String key, Trial trial) {
        Object result;
        try {
            result = trial.test();
        } catch (Throwable failure) {
            result = "!" + failure.getClass().getName();
        }
        out.accept("mh.drop." + key + "=" + result);
    }

    private static String describe(MethodHandle mh) {
        return mh.type().toMethodDescriptorString();
    }

    public static void run(Consumer<String> out) {
        check(out, "list", () -> {
            MethodHandle mh = MethodHandles.dropArguments(joiner(), 1, List.of(long.class, int[].class));
            return describe(mh) + " " + (String) mh.invokeExact("left", 91L, new int[0], "right");
        });
        check(out, "array", () -> {
            MethodHandle mh = MethodHandles.dropArguments(joiner(), 0, double.class, boolean.class);
            return describe(mh) + " " + (String) mh.invokeExact(2.0, true, "a", "b");
        });
        check(out, "copy", () -> {
            List<Class<?>> types = new ArrayList<>();
            types.add(String[].class);
            MethodHandle mh = MethodHandles.dropArguments(joiner(), 2, types);
            types.clear();
            return describe(mh) + " " + mh.invokeWithArguments("x", "y", new String[0]);
        });
        check(out, "sublist", () -> {
            List<Class<?>> types = Arrays.asList(int.class, double.class, String.class, byte.class);
            return describe(MethodHandles.dropArguments(joiner(), 1, types.subList(1, 3)));
        });
        check(out, "nested", () -> {
            MethodHandle mh = MethodHandles.dropArguments(joiner(), 2, List.of(Object.class));
            mh = MethodHandles.dropArguments(mh, 1, String.class);
            return describe(mh) + " " + mh.invokeWithArguments(List.of("a", "skip", "b", "tail"));
        });
        check(out, "empty", () -> describe(MethodHandles.dropArguments(joiner(), 2, List.of())));
        check(out, "identity", () -> {
            MethodHandle mh = MethodHandles.dropArguments(MethodHandles.identity(int.class), 1, String.class);
            return describe(mh) + " " + (int) mh.invokeExact(42, "drop");
        });
        check(out, "constant", () -> {
            MethodHandle mh = MethodHandles.dropArguments(MethodHandles.constant(String.class, "kept"), 0, List.of(int.class));
            return describe(mh) + " " + (String) mh.invokeExact(12);
        });
        check(out, "negative", () -> describe(MethodHandles.dropArguments(joiner(), -1, List.of())));
        check(out, "large", () -> describe(MethodHandles.dropArguments(joiner(), 3, int.class)));
        check(out, "nullList", () -> MethodHandles.dropArguments(joiner(), 1, (List<Class<?>>) null));
        check(out, "nullArray", () -> MethodHandles.dropArguments(joiner(), 0, (Class<?>[]) null));
        check(out, "nullEntry", () -> MethodHandles.dropArguments(joiner(), 0, Collections.singletonList(null)));
        check(out, "nullTarget", () -> MethodHandles.dropArguments(null, 0, List.of(String.class)));
        check(out, "void", () -> describe(MethodHandles.dropArguments(joiner(), 1, void.class)));
        check(out, "wide", () -> describe(MethodHandles.dropArguments(joiner(), 0, Collections.nCopies(127, long.class))));
        check(out, "limit", () -> MethodHandles.dropArguments(joiner(), 1, Collections.nCopies(126, long.class)).type().parameterCount());
        check(out, "slot255", () -> MethodHandles.dropArguments(joiner(), 1, Collections.nCopies(253, int.class)).type().parameterCount());
        check(out, "fold", () -> {
            MethodHandle mh = MethodHandles.foldArguments(joiner(), bracketHandle());
            return describe(mh) + " " + (String) mh.invokeExact("x");
        });
        check(out, "foldAt", () -> {
            MethodHandle target = find("triple", String.class, String.class, String.class, String.class);
            MethodHandle mh = MethodHandles.foldArguments(target, 1, bracketHandle());
            return describe(mh) + " " + (String) mh.invokeExact("x", "y");
        });
        check(out, "foldVoid", () -> {
            observed = null;
            MethodHandle mh = MethodHandles.foldArguments(joiner(), 1, find("observe", void.class, String.class));
            return describe(mh) + " " + (String) mh.invokeExact("a", "b") + " " + observed;
        });
        check(out, "foldEmpty", () -> {
            MethodHandle mh = MethodHandles.foldArguments(joiner(), 1, MethodHandles.constant(String.class, "fixed"));
            return describe(mh) + " " + (String) mh.invokeExact("before");
        });
        check(out, "foldInvalidPosition", () -> describe(MethodHandles.foldArguments(joiner(), 1, bracketHandle())));
        check(out, "foldInvalidType", () -> describe(MethodHandles.foldArguments(joiner(), MethodHandles.identity(long.class))));
        check(out, "foldInvalidInput", () -> describe(MethodHandles.foldArguments(joiner(),
            MethodHandles.dropArguments(MethodHandles.constant(String.class, "value"), 0, int.class))));
        check(out, "foldNull", () -> describe(MethodHandles.foldArguments(joiner(), null)));
        check(out, "insert", () -> {
            Object[] values = {"second"};
            MethodHandle mh = MethodHandles.insertArguments(joiner(), 1, values);
            values[0] = "replacement";
            return describe(mh) + " " + (String) mh.invokeExact("first");
        });
        check(out, "insertSeveral", () -> {
            MethodHandle mh = MethodHandles.insertArguments(addition(), 0, 40, 2L);
            return describe(mh) + " " + (long) mh.invokeExact();
        });
        check(out, "insertWiden", () -> {
            MethodHandle mh = MethodHandles.insertArguments(addition(), 1, 16);
            return describe(mh) + " " + (long) mh.invokeExact(26);
        });
        check(out, "insertNull", () -> (String) MethodHandles.insertArguments(joiner(), 0, (Object) null).invokeExact("z"));
        check(out, "insertPrimitiveNull", () -> describe(MethodHandles.insertArguments(addition(), 0, (Object) null)));
        check(out, "insertWrongRef", () -> describe(MethodHandles.insertArguments(joiner(), 1, 3L)));
        check(out, "insertNarrow", () -> describe(MethodHandles.insertArguments(addition(), 0, 4L)));
        check(out, "insertBadIndex", () -> describe(MethodHandles.insertArguments(joiner(), 2, "x")));
        check(out, "bindAfterDrop", () -> {
            MethodHandle mh = MethodHandles.dropArguments(joiner(), 1, List.of(String.class)).bindTo("a");
            return describe(mh) + " " + (String) mh.invokeExact("x", "b");
        });
        check(out, "filterAfterInsert", () -> {
            MethodHandle mh = MethodHandles.filterReturnValue(MethodHandles.insertArguments(joiner(), 1, "yy"), bracketHandle());
            return describe(mh) + " " + (String) mh.invokeExact("xx");
        });
        check(out, "filterWrongType", () -> describe(MethodHandles.filterReturnValue(joiner(), MethodHandles.identity(int.class))));
        check(out, "bindWrongType", () -> describe(joiner().bindTo(1)));
        check(out, "bindPrimitive", () -> describe(addition().bindTo(1)));
        check(out, "voidIdentity", () -> describe(MethodHandles.identity(void.class)));
        check(out, "voidConstant", () -> describe(MethodHandles.constant(void.class, null)));
    }

    public static void main(String[] args) {
        run(System.out::println);
    }
}
