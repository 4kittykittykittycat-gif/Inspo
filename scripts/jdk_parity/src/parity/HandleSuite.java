package parity;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodHandleProxies;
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

    public interface Mapper {
        String map(String value);
        boolean equals(Object o);
        int hashCode();
        String toString();
        default String twice(String value) { return map(map(value)); }
    }
    public interface ChildMapper extends Mapper {}
    public interface Both {
        Object map(Object value);
        String map(String value);
    }
    public interface Invalid { void foo(); void bar(); }
    public interface Separate { String name(); }
    public interface Checked { void run() throws java.io.IOException; }
    public interface BadOverload { void map(); void map(int value); }
    interface PrivateMapper { String map(String value); }
    public sealed interface Closed permits ClosedImpl { void accept(String value); }
    public static final class ClosedImpl implements Closed { public void accept(String value) {} }

    public static final class Throwing {
        public Throwing() throws java.io.IOException { throw new java.io.IOException("constructor"); }
    }
    public static void explicit() throws java.lang.reflect.InvocationTargetException {
        throw new java.lang.reflect.InvocationTargetException(new IllegalArgumentException());
    }
    public static void checked() throws java.io.IOException { throw new java.io.IOException("checked"); }
    public static void unchecked() { throw new IllegalArgumentException("unchecked"); }
    public static int increment(int value) { return value+1; }

    public static String join(String a, String b) {
        return a + "/" + b;
    }

    private static MethodHandle joiner() throws ReflectiveOperationException {
        return MethodHandles.lookup().findStatic(HandleSuite.class, "join",
            MethodType.methodType(String.class, String.class, String.class));
    }

    private static String observed;

    public static boolean nonempty(String s) {
        return !s.isEmpty();
    }

    public static String reportType(Object x) {
        return x.getClass().getName() + "=" + x;
    }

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

    @SuppressWarnings("unchecked")
    public static void run(Consumer<String> out) {
        check(out, "samInvoke", () -> MethodHandleProxies.asInterfaceInstance(Mapper.class, bracketHandle()).map("ok"));
        check(out, "samDefault", () -> MethodHandleProxies.asInterfaceInstance(ChildMapper.class, bracketHandle()).twice("a"));
        check(out, "samIdentification", () -> {
            var target=bracketHandle();
            var m=MethodHandleProxies.asInterfaceInstance(Mapper.class,target);
            return MethodHandleProxies.isWrapperInstance(m)+"/"+(m instanceof Mapper)+"/"+
                (MethodHandleProxies.wrapperInstanceTarget(m)==target)+"/"+
                (MethodHandleProxies.wrapperInstanceType(m)==Mapper.class);
        });
        check(out, "samObject", () -> {
            var m=MethodHandleProxies.asInterfaceInstance(Mapper.class,bracketHandle());
            return m.equals(m)+"/"+m.equals(null)+"/"+m.equals("other")+"/"+(m.hashCode()==m.hashCode());
        });
        check(out, "samPlain", () -> MethodHandleProxies.isWrapperInstance((Runnable) ()->{}));
        check(out, "samNull", () -> MethodHandleProxies.isWrapperInstance(null));
        check(out, "samNotWrapper", () -> MethodHandleProxies.wrapperInstanceType(new Object()));
        check(out, "samNotTarget", () -> MethodHandleProxies.wrapperInstanceTarget(null));
        check(out, "samOverload", () -> {
            var b=MethodHandleProxies.asInterfaceInstance(Both.class,bracketHandle());
            return b.map("a")+"/"+b.map((Object)"b");
        });
        check(out, "samOverloadCast", () -> MethodHandleProxies.asInterfaceInstance(Both.class,bracketHandle()).map(1));
        check(out, "samWiden", () -> MethodHandleProxies.asInterfaceInstance(java.util.function.IntToLongFunction.class,
                find("increment",int.class,int.class)).applyAsLong(19));
        check(out, "samBoxing", () -> {
            java.util.function.Function<Integer,Integer> f=MethodHandleProxies.asInterfaceInstance(
                    java.util.function.Function.class,find("increment",int.class,int.class));
            return f.apply(41);
        });
        check(out, "samWrongArity", () -> MethodHandleProxies.asInterfaceInstance(Separate.class,bracketHandle()));
        check(out, "samOverloadMismatch", () -> MethodHandleProxies.asInterfaceInstance(BadOverload.class,bracketHandle()));
        check(out, "samTwoNames", () -> MethodHandleProxies.asInterfaceInstance(Invalid.class,bracketHandle()));
        check(out, "samNoMethod", () -> MethodHandleProxies.asInterfaceInstance(java.io.Serializable.class,bracketHandle()));
        check(out, "samPrivate", () -> MethodHandleProxies.asInterfaceInstance(PrivateMapper.class,bracketHandle()));
        check(out, "samSealed", () -> MethodHandleProxies.asInterfaceInstance(Closed.class,bracketHandle()));
        check(out, "samClass", () -> MethodHandleProxies.asInterfaceInstance(String.class,bracketHandle()));
        check(out, "samNullType", () -> MethodHandleProxies.asInterfaceInstance(null,bracketHandle()));
        check(out, "samNullHandle", () -> MethodHandleProxies.asInterfaceInstance(Mapper.class,null));
        check(out, "directThrow", () -> find("checked",void.class).invokeWithArguments());
        check(out, "wrapperThrow", () -> find("explicit",void.class).invokeWithArguments());
        check(out, "ctorThrow", () -> MethodHandles.lookup().findConstructor(Throwing.class,
                MethodType.methodType(void.class)).invokeWithArguments());
        check(out, "samDeclared", () -> {
            MethodHandleProxies.asInterfaceInstance(Checked.class,find("checked",void.class)).run();
            return "missing exception";
        });
        check(out, "samUndeclared", () -> {
            try { MethodHandleProxies.asInterfaceInstance(Runnable.class,find("checked",void.class)).run(); }
            catch (java.lang.reflect.UndeclaredThrowableException e) { return e.getUndeclaredThrowable().getMessage(); }
            return "missing exception";
        });
        check(out, "samUnchecked", () -> {
            MethodHandleProxies.asInterfaceInstance(Runnable.class,find("unchecked",void.class)).run();
            return "missing exception";
        });
        // A method handle may pass through several combinators before the
        // result reaches a consumer of Object. Preserve its Java wrapper.
        check(out, "asSelf", () -> {
            MethodHandle mh = addition();
            return mh == mh.asType(mh.type());
        });
        for (Class<?> p : List.of(boolean.class, byte.class, char.class, short.class, int.class,
                long.class, float.class, double.class)) {
            check(out, "asBox." + p.getName(), () -> {
                MethodHandle mh = MethodHandles.identity(p).asType(MethodType.methodType(Object.class, p));
                Object result;
                if (p == boolean.class) result = (Object) mh.invokeExact(false);
                else if (p == byte.class) result = (Object) mh.invokeExact((byte) -7);
                else if (p == char.class) result = (Object) mh.invokeExact('Q');
                else if (p == short.class) result = (Object) mh.invokeExact((short) -400);
                else if (p == int.class) result = (Object) mh.invokeExact(5);
                else if (p == long.class) result = (Object) mh.invokeExact(17L);
                else if (p == float.class) result = (Object) mh.invokeExact(11f);
                else result = (Object) mh.invokeExact(12d);
                return result.getClass().getName() + "/" + result;
            });
        }
        check(out, "invokeBoolean", () -> {
            MethodHandle mh = MethodHandles.identity(boolean.class);
            return reportType((Object) mh.invoke(false));
        });
        check(out, "invokeWithArgs", () -> {
            MethodHandle mh = MethodHandles.identity(boolean.class);
            MethodHandle adapter = MethodHandles.dropArguments(mh, 0, String.class).bindTo("x");
            return reportType(adapter.invokeWithArguments(false));
        });
        check(out, "invokeWithList", () -> {
            MethodHandle mh = MethodHandles.insertArguments(MethodHandles.identity(short.class), 0, (short) 4);
            return reportType(mh.invokeWithArguments(List.of()));
        });
        check(out, "invokeNumber", () -> {
            MethodHandle mh = MethodHandles.identity(double.class);
            return reportType((Number) mh.invoke(1.0));
        });
        check(out, "invokeChar", () -> {
            MethodHandle mh = MethodHandles.identity(char.class);
            return reportType((Object) mh.invoke('k'));
        });
        check(out, "invokeVoid", () -> {
            MethodHandle mh = find("observe", void.class, String.class);
            return (Object) mh.invoke("ignored");
        });
        check(out, "invokeWiden", () -> {
            MethodHandle mh = MethodHandles.identity(double.class);
            return reportType((Object) mh.invoke(65));
        });
        check(out, "invokeWrongReturn", () -> (Object) MethodHandles.identity(int.class).invokeExact(3));
        check(out, "invokeWrongArgument", () -> (String) bracketHandle().invokeExact((Object) "x"));
        check(out, "invokeWrongCast", () -> (String) bracketHandle().invoke((Object) Integer.valueOf(1)));
        check(out, "invokeWrongType", () -> (String) MethodHandles.identity(long.class).invoke(3L));
        check(out, "invokeWrongWrapper", () -> addition().invokeWithArguments("3", 4));
        check(out, "invokeArity", () -> addition().invokeWithArguments());
        check(out, "invokePrimitiveAsObject", () -> (String) find("reportType", String.class, Object.class).invoke(false));
        check(out, "invokeWithNested", () -> {
            MethodHandle target = MethodHandles.dropArguments(MethodHandles.identity(boolean.class), 0, String.class);
            return reportType(target.asSpreader(Object[].class, 2).invokeWithArguments((Object) new Object[]{"x", false}));
        });
        check(out, "invokeSpread", () -> {
            MethodHandle mh = addition().asSpreader(Object[].class, 2);
            return describe(mh) + "=" + (long) mh.invokeExact(new Object[]{2, 3L});
        });
        check(out, "invokeSpreadType", () -> describe(addition().asSpreader(String[].class, 1)));
        check(out, "invokeExactInvoker", () -> {
            MethodType type = MethodType.methodType(String.class, Object.class);
            return (String) MethodHandles.exactInvoker(type).invokeExact(bracketHandle(), (Object) "x");
        });
        check(out, "invokeFlexibleInvoker", () -> {
            MethodType type = MethodType.methodType(String.class, Object.class);
            return (String) MethodHandles.invoker(type).invokeExact(bracketHandle(), (Object) "x");
        });
        check(out, "asFilter", () -> {
            MethodHandle status = find("nonempty", boolean.class, String.class);
            MethodHandle bound = MethodHandles.dropArguments(status, 0, String.class).bindTo("ignored");
            MethodHandle boxed = bound.asType(MethodType.methodType(Object.class, String.class));
            MethodHandle check = MethodHandles.filterReturnValue(boxed, find("reportType", String.class, Object.class));
            return (String) check.invokeExact("") + "/" + (String) check.invokeExact("hello");
        });
        check(out, "asArguments", () -> {
            MethodHandle mh = find("reportType", String.class, Object.class)
                    .asType(MethodType.methodType(Object.class, boolean.class));
            return (Object) mh.invokeExact(false);
        });
        check(out, "asVoid", () -> {
            MethodHandle empty = find("observe", void.class, String.class);
            int i = (int) empty.asType(MethodType.methodType(int.class, String.class)).invokeExact("int");
            Object n = (Object) empty.asType(MethodType.methodType(Object.class, String.class)).invokeExact("ref");
            return i + "/" + n + "/" + observed;
        });
        check(out, "asDiscard", () -> {
            MethodHandle mh = bracketHandle().asType(MethodType.methodType(void.class, String.class));
            mh.invokeExact("discard");
            return describe(mh);
        });
        check(out, "asWide", () -> {
            MethodHandle mh = addition().asType(MethodType.methodType(double.class, short.class, Number.class));
            return (double) mh.invokeExact((short) 2, (Number) Integer.valueOf(7));
        });
        check(out, "asWrongArgument", () -> {
            MethodHandle mh = bracketHandle().asType(MethodType.methodType(String.class, Object.class));
            return (String) mh.invokeExact((Object) Integer.valueOf(5));
        });
        check(out, "asWrongReturn", () -> {
            MethodHandle mh = bracketHandle().asType(MethodType.methodType(Long.class, String.class));
            return (Long) mh.invokeExact("hello");
        });
        check(out, "asWrongWrapper", () -> {
            MethodHandle mh = MethodHandles.identity(long.class).asType(MethodType.methodType(long.class, Object.class));
            return (long) mh.invokeExact((Object) Double.valueOf(3.5));
        });
        check(out, "asNullUnbox", () -> {
            MethodHandle mh = MethodHandles.identity(long.class).asType(MethodType.methodType(long.class, Long.class));
            return (long) mh.invokeExact((Long) null);
        });
        check(out, "asNull", () -> describe(joiner().asType(null)));
        check(out, "asArity", () -> describe(joiner().asType(MethodType.methodType(String.class, String.class))));
        check(out, "asNarrow", () -> describe(addition().asType(MethodType.methodType(int.class, int.class, long.class))));
        check(out, "asBadUnbox", () -> describe(bracketHandle().asType(MethodType.methodType(int.class, String.class))));
        check(out, "asBadBox", () -> describe(addition().asType(MethodType.methodType(String.class, int.class, long.class))));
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
