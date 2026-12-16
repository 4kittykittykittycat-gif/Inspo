package parity;

import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.*;
import java.util.regex.*;
import java.util.stream.*;

/**
 * Differential parity suite: every line it prints must be identical on a real JVM and in the
 * in-browser mod translator. Each check runs on its own so one failure cannot hide the rest.
 * Output must stay deterministic on HotSpot (no HashMap iteration order, identity hashes or time).
 */
public final class Suite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + String.valueOf(v));
	}

	private interface Check {
		void run() throws Throwable;
	}

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName() + ": " + t.getMessage());
		}
	}

	// Java compilers include a receiver and wide captured arguments in the
	// lambda bootstrap. Exercise these through real invokeinterface calls.
	private static class Adjuster {
		int adjust(int x) { return x + 3; }
	}

	private static final class Offset extends Adjuster {
		@Override int adjust(int x) { return x - 7; }

		IntUnaryOperator base() { return super::adjust; }

		LongUnaryOperator join(long a, long b, int c, double d, int e, String text) {
			return value -> value + a - b + (long) d + adjust(c) - e + text.length();
		}

		Function<Integer, Integer> boxed(int a, int b, int c, int d, int e) {
			return x -> adjust(x) + a - b + c - d + e;
		}
	}

	// ---- user-defined collection types (default methods must come from the JDK interfaces) ----
	static final class EnclosingProbe {
		final Class<?> kind;
		EnclosingProbe() {
			Object o = new Object() { };
			kind = o.getClass();
		}
	}

	static final class Bag<E> implements Collection<E> {
		private final ArrayList<E> items = new ArrayList<>();
		public int size() { return items.size(); }
		public boolean isEmpty() { return items.isEmpty(); }
		public boolean contains(Object o) { return items.contains(o); }
		public Iterator<E> iterator() { return items.iterator(); }
		public Object[] toArray() { return items.toArray(); }
		public <T> T[] toArray(T[] a) { return items.toArray(a); }
		public boolean add(E e) { return items.add(e); }
		public boolean remove(Object o) { return items.remove(o); }
		public boolean containsAll(Collection<?> c) { return items.containsAll(c); }
		public boolean addAll(Collection<? extends E> c) { return items.addAll(c); }
		public boolean removeAll(Collection<?> c) { return items.removeAll(c); }
		public boolean retainAll(Collection<?> c) { return items.retainAll(c); }
		public void clear() { items.clear(); }
	}

	static final class Ring extends AbstractList<Integer> {
		private final int[] data;
		Ring(int... d) { data = d.clone(); }
		public Integer get(int i) { return data[i]; }
		public Integer set(int i, Integer v) { int old = data[i]; data[i] = v; return old; }
		public int size() { return data.length; }
	}

	static final class Counts extends AbstractMap<String, Integer> {
		private final TreeMap<String, Integer> m = new TreeMap<>();
		public Set<Map.Entry<String, Integer>> entrySet() { return m.entrySet(); }
		public Integer put(String k, Integer v) { return m.put(k, v); }
		public Integer remove(Object k) { return m.remove(k); }
	}

	static final class Countdown implements Iterable<Integer> {
		private final int from;
		Countdown(int from) { this.from = from; }
		public Iterator<Integer> iterator() {
			return new Iterator<>() {
				int n = from;
				public boolean hasNext() { return n > 0; }
				public Integer next() { if (n <= 0) throw new NoSuchElementException(); return n--; }
			};
		}
	}

	record Point(int x, int y) implements Comparable<Point> {
		Point {
			if (x < -1000) throw new IllegalArgumentException("x");
		}
		int dist() { return Math.abs(x) + Math.abs(y); }
		public int compareTo(Point o) { return Integer.compare(dist(), o.dist()); }
	}

	record Named<T>(String name, T value) {}

	// Observe the actual order and short-circuit behavior of ObjectMethods.
	static final class Part {
		static String seen;
		final int key;
		Part(int key) { this.key = key; }
		@Override public int hashCode() { seen += key; return key; }
		@Override public boolean equals(Object other) {
			seen += key;
			return other instanceof Part p && p.key == key;
		}
	}
	record Key(Part first, Part second, Part third) {}
	record Measures(boolean enabled, byte b, char c, short n, long id, float f, double d) {}

	enum Planet {
		MERCURY(3.303e+23, 2.4397e6), EARTH(5.976e+24, 6.37814e6) {
			@Override String label() { return "home"; }
		};
		final double mass, radius;
		Planet(double m, double r) { mass = m; radius = r; }
		String label() { return name().toLowerCase(Locale.ROOT); }
		double gravity() { return 6.67300E-11 * mass / (radius * radius); }
	}

	sealed interface Shape permits Circle, Square, Rect {}
	record Circle(double r) implements Shape {}
	record Square(double s) implements Shape {}
	record Rect(double w, double h) implements Shape {}

	static double area(Shape s) {
		return switch (s) {
			case Circle c -> Math.PI * c.r() * c.r();
			case Square q -> q.s() * q.s();
			case Rect(double w, double h) when w == h -> -1;
			case Rect(double w, double h) -> w * h;
		};
	}

	interface Greeter {
		default String greet(String n) { return prefix() + n; }
		private String prefix() { return "hi "; }
		static Greeter plain() { return new Greeter() {}; }
	}

	interface A { default String who() { return "A"; } }
	interface B extends A { default String who() { return "B+" + A.super.who(); } }
	static final class AB implements A, B {}

	static abstract class Animal {
		private static int created;
		protected final String sound;
		Animal(String s) { sound = s; created++; init(); }
		void init() {}
		abstract String speak();
		static int created() { return created; }
	}
	static final class Dog extends Animal {
		String late = "set";
		String seenInInit;
		Dog() { super("woof"); }
		@Override void init() { seenInInit = String.valueOf(late); }
		String speak() { return sound + "!"; }
	}

	static final class Res implements AutoCloseable {
		private final String n; private final List<String> log;
		Res(String n, List<String> log) { this.n = n; this.log = log; log.add("open " + n); }
		public void close() throws Exception { log.add("close " + n); if (n.equals("bad")) throw new IllegalStateException("close-" + n); }
	}

	static int fin(List<String> log) {
		try {
			log.add("try");
			throw new RuntimeException("x");
		} catch (RuntimeException e) {
			log.add("catch " + e.getMessage());
			return 1;
		} finally {
			log.add("finally");
		}
	}

	static int depth(int n) { return n == 0 ? 0 : 1 + depth(n - 1); }

	// ---- stack traces (frames are compared by class and method; line numbers are not modelled) ----
	static StackTraceElement[] traceHere() { return new Throwable().getStackTrace(); }
	static String stackProbe() { StackTraceElement[] st = traceHere(); return st[0].getMethodName() + "<-" + st[1].getMethodName(); }
	static String whoCalledMe() { return Thread.currentThread().getStackTrace()[2].getMethodName(); }
	static String callerOfHelper() { return whoCalledMe(); }
	// exceptions the VM raises itself carry the frame that failed
	static String vmCastTop() {
		Object o = "s";
		try { Integer i = (Integer) o; return "no " + i; } catch (ClassCastException e) { return e.getStackTrace().length > 0 ? e.getStackTrace()[0].getMethodName() : "empty"; }
	}
	static String vmNpeTop() {
		String s = System.getProperty("parity.absent.key");
		try { return "no " + s.length(); } catch (NullPointerException e) { return e.getStackTrace().length > 0 ? e.getStackTrace()[0].getMethodName() : "empty"; }
	}
	static final class FastEx extends RuntimeException { FastEx(String m) { super(m, null, false, false); } }
	static final class QuietEx extends RuntimeException {
		QuietEx(String m) { super(m); }
		@Override public synchronized Throwable fillInStackTrace() { return this; }
	}
	static final class SubEx extends IllegalStateException { SubEx(String m) { super(m); } }
	static SubEx makeSub() { return new SubEx("sub"); }
	// Kotlin's Intrinsics walks the trace to the first frame past its own class.
	static String kotlinStyleCaller() {
		StackTraceElement[] st = Thread.currentThread().getStackTrace();
		String self = Suite.class.getName();
		int i = 0;
		while (!st[i].getClassName().equals(self)) i++;
		return st[i].getMethodName();
	}

	static class Outer {
		int v = 7;
		class Inner { int twice() { return v * 2; } }
		static int sv = 3;
		static class Nested { int get() { return sv; } }
	}

	public static List<String> run(final Consumer<String> sink) {
		live = sink;
		try {
			return run();
		} finally {
			live = null;
		}
	}

	public static List<String> run() {
		OUT.clear();

		// ---- Collection / List / Map / Iterable defaults on user classes ----
		c("bag", () -> {
			Bag<String> b = new Bag<>();
			b.add("b"); b.add("a"); b.add("c"); b.add("a");
			p("bag.stream", b.stream().sorted().collect(Collectors.joining(",")));
			p("bag.parallel", b.parallelStream().filter(s -> !s.equals("a")).count());
			p("bag.removeIf", b.removeIf(s -> s.equals("a")) + " " + b.size());
			StringBuilder sb = new StringBuilder();
			b.forEach(sb::append);
			p("bag.forEach", sb);
			p("bag.toArrayFn", Arrays.toString(b.toArray(String[]::new)));
			p("bag.spliterator", b.spliterator().estimateSize());
		});
		c("ring", () -> {
			Ring r = new Ring(5, 3, 9, 1);
			r.sort(null);
			p("ring.sort", r);
			r.replaceAll(x -> x * 10);
			p("ring.replaceAll", r);
			p("ring.indexOf", r.indexOf(90) + " " + r.contains(30));
			p("ring.subList", r.subList(1, 3));
			p("ring.equals", r.equals(List.of(10, 30, 50, 90)) + " " + (r.hashCode() == List.of(10, 30, 50, 90).hashCode()));
			p("ring.stream", r.stream().mapToInt(Integer::intValue).sum());
			ListIterator<Integer> li = r.listIterator(r.size());
			StringBuilder sb = new StringBuilder();
			while (li.hasPrevious()) sb.append(li.previous()).append(';');
			p("ring.listIter", sb);
			p("ring.getFirstLast", r.getFirst() + " " + r.getLast());
			p("ring.reversed", r.reversed());
		});
		c("counts", () -> {
			Counts m = new Counts();
			m.put("b", 2); m.put("a", 1);
			p("map.getOrDefault", m.getOrDefault("z", -1));
			p("map.putIfAbsent", m.putIfAbsent("a", 9) + " " + m.putIfAbsent("c", 3));
			p("map.computeIfAbsent", m.computeIfAbsent("d", k -> k.length() + 3));
			p("map.computeIfPresent", m.computeIfPresent("a", (k, v) -> v + 100));
			p("map.compute", m.compute("b", (k, v) -> v == null ? 0 : v * 2));
			p("map.merge", m.merge("c", 5, Integer::sum) + " " + m.merge("e", 5, Integer::sum));
			StringBuilder sb = new StringBuilder();
			m.forEach((k, v) -> sb.append(k).append(v));
			p("map.forEach", sb);
			m.replaceAll((k, v) -> v - 1);
			p("map.replaceAll", m);
			p("map.entryStream", m.entrySet().stream().filter(e -> e.getValue() > 3).map(Map.Entry::getKey).collect(Collectors.toList()));
			p("map.containsValue", m.containsValue(4) + " " + m.containsKey("q"));
			p("map.equals", m.equals(new TreeMap<>(m)) + " " + m.hashCode());
		});
		c("iterable", () -> {
			Countdown cd = new Countdown(4);
			StringBuilder sb = new StringBuilder();
			cd.forEach(sb::append);
			p("iter.forEach", sb);
			Iterator<Integer> it = cd.iterator();
			it.next();
			StringBuilder sb2 = new StringBuilder();
			it.forEachRemaining(sb2::append);
			p("iter.forEachRemaining", sb2);
			p("iter.spliterator", StreamSupport.stream(cd.spliterator(), false).map(String::valueOf).collect(Collectors.joining("-")));
			try { it.remove(); } catch (UnsupportedOperationException e) { p("iter.remove", "uoe"); }
		});

		// ---- functional interfaces ----
		c("functional", () -> {
			Function<Integer, Integer> inc = x -> x + 1, dbl = x -> x * 2;
			p("fn.andThen", inc.andThen(dbl).apply(5) + " " + inc.compose(dbl).apply(5) + " " + Function.<Integer>identity().apply(3));
			Predicate<String> empty = String::isEmpty;
			p("pred", empty.negate().test("") + " " + empty.or(s -> s.startsWith("x")).test("xy") + " " + empty.and(s -> true).test("")
				+ " " + Predicate.not(empty).test("a") + " " + Predicate.isEqual("q").test("q"));
			BiFunction<Integer, Integer, Integer> add = Integer::sum;
			p("bifn", add.andThen(x -> x * 10).apply(2, 3));
			UnaryOperator<String> up = String::toUpperCase;
			BinaryOperator<Integer> mx = BinaryOperator.maxBy(Comparator.naturalOrder());
			p("ops", up.apply("ab") + " " + mx.apply(3, 9));
			Supplier<List<String>> sup = ArrayList::new;
			p("supplier", sup.get().size());
			Consumer<StringBuilder> c1 = s -> s.append('1');
			StringBuilder sb = new StringBuilder();
			c1.andThen(s -> s.append('2')).accept(sb);
			p("consumer", sb);
			IntBinaryOperator ib = (a, b) -> a * b;
			ToIntFunction<String> len = String::length;
			IntFunction<String[]> mk = String[]::new;
			p("prim-fn", ib.applyAsInt(6, 7) + " " + len.applyAsInt("abcd") + " " + mk.apply(3).length);
			Runnable r = () -> p("runnable", "ran");
			r.run();
			Callable<String> call = () -> "called";
			p("callable", call.call());
		});
		c("lambda.captures", () -> {
			Offset child = new Offset();
			ToIntBiFunction<Adjuster, Integer> virtual = Adjuster::adjust;
			IntUnaryOperator base = child.base();
			p("lambda.receivers", virtual.applyAsInt(child, 8) + " " + base.applyAsInt(8)
				+ " " + virtual.applyAsInt(new Adjuster(), 8) + " " + virtual.applyAsInt(child, 9));
			LongUnaryOperator a = child.join(1L << 49, 4L, 1, -3.1, 8, "left");
			LongUnaryOperator b = child.join(11L, 1L << 42, 3, 5.9, 10, "right");
			p("lambda.wide", a.applyAsLong(3L) + " " + b.applyAsLong(-12L) + " " + a.applyAsLong(4L));
			Function<Integer, Integer> f = child.boxed(3, 11, 16, 20, 23);
			p("lambda.box", f.apply(19));
			try {
				f.apply(null);
				p("lambda.null", "no exception");
			} catch (NullPointerException expected) {
				p("lambda.null", f.apply(41));
			}
		});
		c("comparator", () -> {
			List<Point> pts = new ArrayList<>(List.of(new Point(3, 1), new Point(-1, 0), new Point(2, 2), new Point(0, -4), new Point(1, 1)));
			pts.sort(Comparator.comparingInt(Point::x));
			p("cmp.byX", pts);
			pts.sort(Comparator.comparing(Point::dist).thenComparing(Point::y, Comparator.reverseOrder()));
			p("cmp.thenComparing", pts);
			pts.sort(Comparator.<Point>naturalOrder().reversed());
			p("cmp.reversed", pts);
			List<String> ss = new ArrayList<>(Arrays.asList("b", null, "a", "C"));
			ss.sort(Comparator.nullsFirst(String.CASE_INSENSITIVE_ORDER));
			p("cmp.nullsFirst", ss);
			ss.sort(Comparator.nullsLast(Comparator.<String>naturalOrder()));
			p("cmp.nullsLast", ss);
			p("cmp.comparingDouble", Stream.of(2.5, -1.0, 9.75).sorted(Comparator.comparingDouble(d -> -d)).toList());
			// the key comparator of the two-argument overloads decides, not the keys' natural order
			List<String> byKey = new ArrayList<>(List.of("bb", "a", "ccc", "dd"));
			byKey.sort(Comparator.comparing(String::length, Comparator.reverseOrder()));
			p("cmp.comparingKeyCmp", byKey);
			List<int[]> boxes = new ArrayList<>(List.of(new int[] { 2 }, new int[] { 1 }, new int[] { 3 }));
			boxes.sort(Comparator.comparing((int[] b) -> b, Comparator.comparingInt(b -> b[0])));
			p("cmp.comparingNonComparableKey", boxes.stream().map(b -> b[0]).toList());
			byKey.sort(Comparator.comparing(String::length).thenComparing(Function.identity(), Comparator.reverseOrder()));
			p("cmp.thenComparingKeyCmp", byKey);
		});

		// ---- streams ----
		c("streams", () -> {
			List<String> words = List.of("apple", "banana", "avocado", "cherry", "blueberry", "kiwi", "apple");
			p("st.groupingBy", new TreeMap<>(words.stream().collect(Collectors.groupingBy(w -> w.charAt(0), Collectors.counting()))));
			p("st.toMap", new TreeMap<>(words.stream().distinct().collect(Collectors.toMap(w -> w, String::length))));
			p("st.toMapMerge", new TreeMap<>(words.stream().collect(Collectors.toMap(w -> w.length(), w -> w, (a, b) -> a + "|" + b))));
			p("st.partition", words.stream().collect(Collectors.partitioningBy(w -> w.length() > 5)));
			p("st.joining", words.stream().map(String::toUpperCase).collect(Collectors.joining(", ", "[", "]")));
			p("st.flatMap", Stream.of(List.of(1, 2), List.of(3), List.<Integer>of()).flatMap(List::stream).map(i -> i * i).toList());
			p("st.distinctSorted", words.stream().distinct().sorted(Comparator.reverseOrder()).limit(3).toList());
			p("st.skip", IntStream.rangeClosed(1, 10).skip(7).boxed().toList());
			p("st.reduce", IntStream.range(0, 5).reduce(0, (a, b) -> a * 3 + b) + " " + Stream.of(1, 2, 3).reduce(Integer::sum).orElse(-1));
			IntSummaryStatistics st = words.stream().mapToInt(String::length).summaryStatistics();
			p("st.stats", st.getMin() + " " + st.getMax() + " " + st.getSum() + " " + st.getAverage() + " " + st.getCount());
			p("st.iterate", Stream.iterate(1, x -> x * 3).limit(6).toList() + " " + Stream.iterate(1, x -> x < 50, x -> x * 2).toList());
			p("st.match", words.stream().anyMatch(w -> w.endsWith("y")) + " " + words.stream().allMatch(w -> w.length() > 3) + " " + words.stream().noneMatch(String::isEmpty));
			p("st.findFirst", words.stream().filter(w -> w.startsWith("c")).findFirst().orElse("none"));
			p("st.takeDrop", IntStream.of(1, 2, 5, 1, 7).takeWhile(i -> i < 5).boxed().toList() + " " + IntStream.of(1, 2, 5, 1, 7).dropWhile(i -> i < 5).boxed().toList());
			p("st.concat", Stream.concat(Stream.of("x"), Stream.of("y", "z")).collect(Collectors.joining()));
			p("st.mapToObj", IntStream.range(0, 4).mapToObj(i -> "#" + i).collect(Collectors.toList()));
			p("st.averaging", words.stream().collect(Collectors.averagingInt(String::length)));
			TreeMap<Integer, TreeSet<String>> byLen = words.stream().collect(Collectors.groupingBy(String::length, TreeMap::new, Collectors.mapping(w -> w.substring(0, 2), Collectors.toCollection(TreeSet::new))));
			p("st.mapping", byLen);
			p("st.toSet", new TreeSet<>(words.stream().collect(Collectors.toSet())));
			p("st.teeing", words.stream().collect(Collectors.teeing(Collectors.counting(), Collectors.minBy(Comparator.naturalOrder()), (n, m) -> n + ":" + m.orElse(""))));
			p("st.doubleStream", DoubleStream.of(1.5, 2.25, -0.75).map(Math::abs).sum() + " " + LongStream.rangeClosed(1, 20).reduce(1, (a, b) -> a * b));
			p("st.peek", Stream.of(3, 1, 2).peek(i -> {}).sorted().map(String::valueOf).collect(Collectors.joining()));
			p("st.arrays", Arrays.stream(new int[] {4, 8, 15}).map(i -> i + 1).boxed().toList() + " " + Arrays.stream(new String[] {"q", "r"}, 1, 2).toList());
			p("st.chars", "hello".chars().filter(ch -> ch != 'l').mapToObj(ch -> String.valueOf((char) ch)).collect(Collectors.joining()));
			p("st.generate", Stream.generate(() -> "g").limit(3).collect(Collectors.joining()));
			p("st.collectingAndThen", words.stream().collect(Collectors.collectingAndThen(Collectors.toList(), List::size)));
			p("st.summingDouble", words.stream().collect(Collectors.summingDouble(w -> w.length() / 2.0)));
			p("st.unmodifiable", Stream.of(1, 2).toList().getClass().getSimpleName().isEmpty());
		});
		c("longBuilder", () -> {
			LongStream.Builder b = LongStream.builder();
			LongConsumer sink = b;
			sink.accept(Long.MIN_VALUE);
			p("st.lb.same", b.add(0).add(9007199254740993L).add(Long.MAX_VALUE) == b);
			LongStream stream = b.build();
			try { b.add(42); p("st.lb.add", "accepted"); }
			catch (IllegalStateException expected) { p("st.lb.add", "closed"); }
			p("st.lb.array", Arrays.toString(stream.toArray()));
			try { b.build(); p("st.lb.build", "reused"); }
			catch (IllegalStateException expected) { p("st.lb.build", "closed"); }
			p("st.lb.empty", LongStream.builder().build().count());
		});
		c("intBuilder", () -> {
			IntStream.Builder b = IntStream.builder().add(1).add(-2);
			IntConsumer sink = b;
			sink.accept(Integer.MAX_VALUE);
			p("st.ib.boxed", b.build().filter(n -> n > 0).boxed().toList());
			try { sink.accept(42); p("st.ib.accept", "accepted"); }
			catch (IllegalStateException expected) { p("st.ib.accept", "closed"); }
			p("st.ib.one", IntStream.builder().add(5).build().sum());
		});
		c("doubleBuilder", () -> {
			DoubleStream.Builder b = DoubleStream.builder();
			DoubleConsumer sink = b;
			sink.accept(-0.0);
			double[] data = b.add(0.25).add(Double.NaN).add(Double.POSITIVE_INFINITY).build().toArray();
			p("st.db.array", Arrays.toString(data));
			try { b.build(); p("st.db.build", "reused"); }
			catch (IllegalStateException expected) { p("st.db.build", "closed"); }
		});
		c("optional", () -> {
			Optional<String> o = Optional.of("val"), e = Optional.empty();
			p("opt", o.map(String::length).orElse(0) + " " + e.map(String::length).orElse(0) + " " + o.filter(s -> s.startsWith("x")).isPresent()
				+ " " + e.or(() -> Optional.of("alt")).get() + " " + o.flatMap(s -> Optional.of(s + "!")).get() + " " + e.isEmpty() + " " + o);
			StringBuilder sb = new StringBuilder();
			e.ifPresentOrElse(sb::append, () -> sb.append("none"));
			p("opt.ifPresentOrElse", sb);
			p("opt.stream", o.stream().count() + " " + OptionalInt.of(4).getAsInt() + " " + OptionalDouble.empty().orElse(2.5));
			try { e.orElseThrow(); } catch (NoSuchElementException ex) { p("opt.orElseThrow", ex.getMessage()); }
		});

		// ---- strings ----
		c("strings", () -> {
			p("str.repeat", "ab".repeat(3) + "|" + "  x ".strip() + "|" + "  x ".stripLeading() + "|" + "  x ".stripTrailing() + "|" + " ".isBlank());
			p("str.lines", "a\nb\r\nc".lines().toList());
			p("str.format", String.format("%d|%5d|%-5d|%05d|%x|%X|%o|%,d|%+d", 42, 42, 42, 42, 255, 255, 8, 1234567, 7));
			p("str.formatF", String.format("%.2f|%10.3f|%-8.1f|%e|%.0f|%.3e|%g", 3.14159, 2.5, -1.25, 12345.678, 2.5, 0.000123, 0.5));
			p("str.formatS", String.format("%s|%10s|%-10s|%S|%b|%c|%%|%n", "hi", "r", "l", "up", true, 'z').replace(System.lineSeparator(), "<nl>"));
			p("str.formatted", "%s=%d".formatted("k", 3) + " " + String.format("%3$s %1$s %2$s", "a", "b", "c"));
			p("str.join", String.join("/", List.of("a", "b", "c")) + " " + String.join("", new ArrayList<String>()));
			p("str.split", Arrays.toString("a,b,,c,,".split(",")) + Arrays.toString("a,b,,c,,".split(",", -1)) + Arrays.toString("a1b22c333".split("\\d+")) + Arrays.toString(" x  y ".trim().split("\\s+")) + Arrays.toString("a.b".split("\\.", 5)));
			p("str.replace", "a-b-c".replace("-", "+") + " " + "x1y22".replaceAll("(\\d+)", "<$1>") + " " + "aaa".replaceFirst("a", "b") + " " + "A.B".replaceAll(".", "#"));
			p("str.matches", "abc123".matches("[a-z]+\\d+") + " " + "ABC".matches("[a-z]+"));
			p("str.case", "Hello World".toLowerCase(Locale.ROOT) + " " + "straße".toUpperCase(Locale.ROOT) + " " + "ǅ".toLowerCase(Locale.ROOT) + " " + "İ".length());
			p("str.compare", "apple".compareTo("banana") + " " + "b".compareTo("B") + " " + "Hello".compareToIgnoreCase("hello") + " " + "ab".compareTo("abc") + " " + "".compareTo("a"));
			p("str.search", "hello world".indexOf('o') + " " + "hello world".lastIndexOf("o") + " " + "hello".indexOf("l", 3) + " " + "hello".contains("ell") + " " + "abc".startsWith("bc", 1) + " " + "abc".endsWith(""));
			p("str.sub", "abcdef".substring(2) + " " + "abcdef".substring(1, 4) + " " + "abcdef".charAt(5) + " " + "abc".subSequence(0, 2));
			p("str.chars2", "héllo".length() + " " + "😀a".length() + " " + "😀a".codePointCount(0, 3) + " " + "😀a".codePointAt(0) + " " + new StringBuilder("😀a").reverse());
			p("str.valueOf", String.valueOf(new char[] {'x', 'y'}) + " " + String.valueOf((Object) null) + " " + String.valueOf(true) + " " + String.valueOf('c') + " " + String.valueOf(12L));
			p("str.hash", "hello".hashCode() + " " + "".hashCode() + " " + "Aa".hashCode() + " " + "BB".hashCode() + " " + "minecraft:stone".hashCode());
			p("str.intern", ("a" + "b").equals("ab") + " " + "ab".equalsIgnoreCase("AB") + " " + "x".concat("y") + " " + "a".contentEquals(new StringBuilder("a")));
			p("str.indent", "a\nb".indent(2).replace("\n", "\\n") + "|" + "x".transform(s -> s + "!"));
			p("str.chars3", Character.isDigit('7') + " " + Character.isLetter('é') + " " + Character.isWhitespace('\t') + " " + Character.toUpperCase('ß') + " " + Character.getNumericValue('7') + " " + Character.digit('f', 16) + " " + Character.forDigit(11, 16) + " " + (int) Character.toChars(0x1F600)[0]);
			StringBuilder sb = new StringBuilder("hello");
			sb.insert(0, ">").append('<').append(1.5f).append(2L).deleteCharAt(1).setCharAt(0, '[');
			sb.replace(1, 3, "EE");
			p("sb", sb + " " + sb.length() + " " + sb.indexOf("l") + " " + sb.charAt(2));
			sb.setLength(3);
			p("sb.setLength", sb + "|" + new StringBuilder().append((String) null).append((Object) null).append(new char[] {'q'}));
			p("str.textBlock", """
				line1
				  line2 \
				cont
				""".replace("\n", "|"));
			p("str.isEmptyChain", "".isEmpty() + " " + "a".isEmpty() + " " + "  ".trim().isEmpty());
			p("str.toCharArray", Arrays.toString("ab".toCharArray()) + " " + new String(new char[] {'h', 'i'}, 0, 1) + " " + new String(new byte[] {72, 105}, java.nio.charset.StandardCharsets.UTF_8) + " " + Arrays.toString("é".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
		});

		// ---- numbers ----
		c("numbers", () -> {
			p("num.mod", Math.floorMod(-7, 3) + " " + (-7 % 3) + " " + Math.floorDiv(-7, 3) + " " + (-7 / 3) + " " + Math.floorMod(-7L, 3L) + " " + (7 % -3));
			p("num.overflow", (Integer.MAX_VALUE + 1) + " " + (Long.MAX_VALUE + 1) + " " + Math.abs(Integer.MIN_VALUE) + " " + (Integer.MIN_VALUE / -1) + " " + (-Integer.MIN_VALUE) + " " + (0x7fffffff * 3));
			p("num.longMul", (123456789L * 987654321L) + " " + (0xFFFFFFFFL * 0xFFFFFFFFL) + " " + (Long.MIN_VALUE / -1L) + " " + (Long.MIN_VALUE % -1L));
			p("num.shift", (-16 >> 2) + " " + (-16 >>> 28) + " " + (1 << 33) + " " + (1L << 33) + " " + (-1L >>> 60) + " " + (5 >> -1) + " " + (1L << -1));
			p("num.casts", (byte) 200 + " " + (short) 70000 + " " + (char) 65 + " " + (int) 'z' + " " + (int) 3.99 + " " + (int) -3.99 + " " + (int) Double.NaN + " " + (int) 1e20 + " " + (long) -1e30 + " " + (int) Float.POSITIVE_INFINITY + " " + (byte) -129 + " " + (char) -1 + " " + (int) (char) -1);
			p("num.parse", Integer.parseInt("-123") + " " + Integer.parseInt("ff", 16) + " " + Long.parseLong("9223372036854775807") + " " + Integer.valueOf("077") + " " + Double.parseDouble("1e3") + " " + Float.parseFloat("2.5f") + " " + Integer.parseUnsignedInt("4294967295") + " " + Integer.decode("0x10") + " " + Short.parseShort("-7"));
			p("num.toString", Integer.toBinaryString(10) + " " + Integer.toHexString(-1) + " " + Long.toHexString(255L) + " " + Integer.toOctalString(8) + " " + Integer.toString(255, 36) + " " + Long.toBinaryString(-1L).length() + " " + Integer.toUnsignedString(-1) + " " + Long.toUnsignedString(-1L));
			p("num.bits", Integer.bitCount(255) + " " + Long.numberOfTrailingZeros(64) + " " + Integer.numberOfLeadingZeros(1) + " " + Integer.highestOneBit(100) + " " + Integer.reverse(1) + " " + Integer.rotateLeft(1, 33) + " " + Long.bitCount(-1L) + " " + Integer.signum(-5) + " " + Integer.reverseBytes(0x01020304));
			p("num.doubleStr", 1.0 + " " + 0.1 + " " + (0.1 + 0.2) + " " + 1e10 + " " + 1e-5 + " " + 123456789.0 + " " + 1e7 + " " + 1e6 + " " + 100.0 / 3 + " " + -0.0 + " " + Double.MIN_VALUE + " " + Double.MAX_VALUE + " " + (1.0 / 0) + " " + (0.0 / 0) + " " + 2e-3 + " " + 12345.678e3);
			p("num.floatStr", 1.0f + " " + 0.1f + " " + (0.1f + 0.2f) + " " + 1e10f + " " + 3.4028235e38f + " " + 1.17549435E-38f + " " + (float) 1e-5 + " " + 16777217f + " " + 1.1f * 1.1f + " " + (float) 0.3);
			p("num.mathFns", Math.round(2.5) + " " + Math.round(-2.5) + " " + Math.round(2.4f) + " " + Math.rint(2.5) + " " + Math.ceil(-0.5) + " " + Math.floor(-0.5) + " " + Math.sqrt(2) + " " + Math.pow(2, 0.5) + " " + Math.hypot(3, 4) + " " + Math.cbrt(27) + " " + Math.signum(-2.0) + " " + Math.max(-0.0, 0.0) + " " + Math.min(Double.NaN, 1));
			p("num.trig", Math.sin(1) + " " + Math.cos(1) + " " + Math.atan2(1, 2) + " " + Math.toDegrees(Math.PI) + " " + Math.toRadians(180) + " " + Math.exp(1) + " " + Math.log(10) + " " + Math.log10(1000) + " " + Math.tan(0.5));
			p("num.compare", Double.compare(0.0, -0.0) + " " + Double.compare(Double.NaN, 1) + " " + (Double.NaN == Double.NaN) + " " + Double.valueOf(Double.NaN).equals(Double.NaN) + " " + (0.0 == -0.0) + " " + Double.valueOf(0.0).equals(-0.0) + " " + Float.compare(1f, 2f) + " " + Integer.compare(3, 3) + " " + Long.compareUnsigned(-1, 1));
			p("num.boxing", (Integer.valueOf(127) == Integer.valueOf(127)) + " " + Integer.valueOf(1000).equals(1000) + " " + Long.valueOf(5).hashCode() + " " + Double.valueOf(1.5).hashCode() + " " + Boolean.hashCode(true) + " " + Character.valueOf('a').hashCode() + " " + Float.valueOf(2.5f).hashCode() + " " + Long.hashCode(-1L) + " " + Double.hashCode(-0.0));
			p("num.rawBits", Double.doubleToLongBits(1.5) + " " + Float.floatToIntBits(1.5f) + " " + Double.longBitsToDouble(4607182418800017408L) + " " + Float.intBitsToFloat(1069547520) + " " + Double.doubleToRawLongBits(-0.0));
			p("num.div0", tryDiv(1, 0) + " " + (1.0 / 0.0) + " " + (-1 / 0.0) + " " + (0.0 / 0.0) + " " + (5.5 % 2) + " " + (-5.5 % 2) + " " + (5 % 2.5f));
			p("num.minmax", Integer.MIN_VALUE + " " + Long.MIN_VALUE + " " + Short.MAX_VALUE + " " + Byte.MIN_VALUE + " " + (int) Character.MAX_VALUE + " " + Float.MIN_VALUE);
			p("num.mathExact", tryExact(() -> Math.addExact(Integer.MAX_VALUE, 1)) + " " + tryExact(() -> Math.multiplyExact(3, 4)) + " " + tryExact(() -> Math.toIntExact(1L << 40)) + " " + Math.clamp(15, 0, 10) + " " + Math.abs(-7L) + " " + Math.negateExact(5));
			p("num.ulp", Math.ulp(1.0) + " " + Math.nextUp(1.0f) + " " + Math.fma(2.0, 3.0, 1.0) + " " + StrictMath.sqrt(10) + " " + Math.IEEEremainder(10, 3) + " " + Math.getExponent(1024.0));
			int i = 10; i += 3.7; p("num.compoundCast", i);
			short s = 10; s *= 1000; s *= 10; p("num.shortWrap", s);
			char ch = 'a'; ch += 2; ch++; p("num.charArith", ch + " " + (ch + 1) + " " + (char) (ch + 1));
			long l = Integer.MAX_VALUE; l++; p("num.longInc", l + " " + (int) l);
			p("num.ternaryBox", (true ? 1 : 2.0) + " " + (false ? 'a' : 98) + " " + (true ? (Integer) null : "x"));
			p("num.bigInts", new java.math.BigInteger("123456789012345678901234567890").multiply(java.math.BigInteger.valueOf(97)).mod(java.math.BigInteger.valueOf(1000003)) + " " + java.math.BigInteger.TWO.pow(100) + " " + new java.math.BigDecimal("1.10").add(new java.math.BigDecimal("2.205")) + " " + new java.math.BigDecimal("10").divide(new java.math.BigDecimal("4")));
		});

		// ---- language features ----
		c("records", () -> {
			Point a = new Point(1, 2), b = new Point(1, 2);
			p("rec", a + " " + a.equals(b) + " " + (a.hashCode() == b.hashCode()) + " " + a.x() + " " + new Named<>("n", List.of(1)));
			try { new Point(-2000, 0); } catch (IllegalArgumentException e) { p("rec.compact", e.getMessage()); }
			p("rec.hash", new Point(3, 4).hashCode() + " " + new Named<>("k", 5).hashCode() + " " + Objects.hash(1, "a", null) + " " + Arrays.hashCode(new int[] {1, 2}) + " " + List.of(1, 2).hashCode() + " " + Map.of("a", 1).hashCode() + " " + Set.of(3).hashCode() + " " + Boolean.TRUE.hashCode());
		});
		c("record access", () -> {
			Key key = new Key(new Part(1), new Part(2), new Part(3));
			for (int i = 0; i <= 3; i++) {
				Key other = new Key(new Part(i == 1 ? 11 : 1), new Part(i == 2 ? 12 : 2), new Part(i == 3 ? 13 : 3));
				Part.seen = "";
				p("rec.order." + i, key.equals(other) + ":" + Part.seen);
			}
			Part.seen = "";
			p("rec.twice", key.hashCode() + ":" + key.hashCode() + ":" + Part.seen);
			Named<Object> text = new Named<>("n", "4");
			p("rec.types", text.equals(new Named<>("n", 4)) + " " + text.equals(new Named<>("n", new StringBuilder("4"))) +
				" " + text.equals(new Named<>("n", new String("4"))));
			int[] arr = {1};
			Named<Object> array = new Named<>("n", arr);
			p("rec.array", array.equals(new Named<>("n", arr)) + " " + array.equals(new Named<>("n", arr.clone())));
			Measures base = new Measures(true, (byte)-8, 'Z', (short)-222, -723459058172L, Float.NaN, -0.0);
			p("rec.primitives", base.hashCode() + " " + base.equals(
				new Measures(true, (byte)-8, 'Z', (short)-222, -723459058172L, Float.NaN, 0.0)));
			int sum = 0;
			for (int i = 0; i < 3; i++) {
				for (Object value : new Object[]{"k", 5, 0x10000000aL, 1.25, 2.5f, false, List.of(4), Map.of("k", 4), null}) {
					Named<Object> first = new Named<>("k", value);
					if (first.equals(new Named<>("k", value))) sum = 31*sum + first.hashCode();
				}
			}
			p("rec.polymorphic", sum);
		});
		c("enums", () -> {
			p("enum", Arrays.toString(Planet.values()) + " " + Planet.valueOf("EARTH").ordinal() + " " + Planet.EARTH.label() + " " + Planet.MERCURY.label() + " " + Planet.EARTH.getDeclaringClass().getSimpleName() + " " + Planet.EARTH.compareTo(Planet.MERCURY));
			p("enum.gravity", String.format("%.4f", Planet.EARTH.gravity()));
			EnumMap<Planet, String> em = new EnumMap<>(Planet.class);
			em.put(Planet.EARTH, "e"); em.put(Planet.MERCURY, "m");
			p("enum.map", em + " " + EnumSet.allOf(Planet.class) + " " + EnumSet.noneOf(Planet.class) + " " + EnumSet.of(Planet.EARTH).contains(Planet.MERCURY));
			String sw = switch (Planet.EARTH) { case MERCURY -> "hot"; case EARTH -> "ok"; };
			p("enum.switch", sw);
			try { Planet.valueOf("PLUTO"); } catch (IllegalArgumentException e) { p("enum.badValueOf", e.getMessage()); }
		});
		c("enumCollections", () -> {
			EnumSet<Planet> s = EnumSet.of(Planet.EARTH, Planet.MERCURY);
			p("enumSet.order", s + " " + s.iterator().next() + " " + Arrays.toString(s.toArray()));
			p("enumSet.complement", EnumSet.complementOf(EnumSet.of(Planet.EARTH)) + " " + EnumSet.complementOf(EnumSet.copyOf(List.of(Planet.MERCURY))) + " " + EnumSet.complementOf(EnumSet.allOf(Planet.class)));
			p("enumSet.copyOf", EnumSet.copyOf(new ArrayList<>(List.of(Planet.EARTH, Planet.MERCURY, Planet.EARTH))) + " " + EnumSet.copyOf(EnumSet.of(Planet.EARTH)));
			p("enumSet.range", EnumSet.range(Planet.MERCURY, Planet.EARTH) + " " + EnumSet.range(Planet.EARTH, Planet.EARTH));
			try { EnumSet.range(Planet.EARTH, Planet.MERCURY); } catch (IllegalArgumentException e) { p("enumSet.badRange", e.getMessage()); }
			try { EnumSet.copyOf(new ArrayList<Planet>()); } catch (IllegalArgumentException e) { p("enumSet.emptyCopy", e.getMessage()); }
			EnumSet<Planet> m = EnumSet.noneOf(Planet.class);
			p("enumSet.mutate", m.add(Planet.EARTH) + " " + m.add(Planet.MERCURY) + " " + m.add(Planet.EARTH) + " " + m + " " + m.remove(Planet.EARTH) + " " + m.contains(Planet.MERCURY) + " " + m.contains(null) + " " + m.remove(null) + " " + m.size());
			try { m.add(null); } catch (NullPointerException e) { p("enumSet.addNull", "npe"); }
			EnumSet<Planet> cl = s.clone(); cl.clear();
			p("enumSet.clone", s + " " + cl + " " + cl.isEmpty() + " " + s.equals(EnumSet.allOf(Planet.class)) + " " + s.containsAll(List.of(Planet.MERCURY)));
			EnumMap<Planet, Integer> em = new EnumMap<>(Planet.class);
			em.put(Planet.EARTH, 3); em.put(Planet.MERCURY, 1); em.put(Planet.EARTH, 4);
			p("enumMap.order", em + " " + em.keySet() + " " + em.values() + " " + em.entrySet());
		});
		c("timeUnit", () -> {
			p("tu.conv", TimeUnit.HOURS.toMinutes(2) + " " + TimeUnit.MILLISECONDS.toHours(7_200_000L) + " " + TimeUnit.DAYS.toHours(3) + " " + TimeUnit.NANOSECONDS.toMicros(-1999) + " " + TimeUnit.SECONDS.toNanos(Long.MAX_VALUE / 10) + " " + TimeUnit.DAYS.toNanos(-Long.MAX_VALUE) + " " + TimeUnit.MICROSECONDS.toDays(Long.MAX_VALUE) + " " + TimeUnit.MINUTES.toSeconds(-5));
			p("tu.convert", TimeUnit.SECONDS.convert(90, TimeUnit.MINUTES) + " " + TimeUnit.MINUTES.convert(119, TimeUnit.SECONDS) + " " + TimeUnit.MILLISECONDS.convert(java.time.Duration.ofSeconds(-3, 500_000_000)) + " " + TimeUnit.NANOSECONDS.convert(java.time.Duration.ofDays(400_000)) + " " + TimeUnit.HOURS.convert(java.time.Duration.ofMinutes(179)) + " " + TimeUnit.MICROSECONDS.convert(java.time.Duration.ofNanos(-1500)));
			p("tu.chrono", TimeUnit.MICROSECONDS.toChronoUnit() + " " + TimeUnit.of(java.time.temporal.ChronoUnit.MILLIS) + " " + TimeUnit.valueOf("DAYS").ordinal() + " " + Arrays.toString(TimeUnit.values()));
			try { TimeUnit.of(java.time.temporal.ChronoUnit.HALF_DAYS); } catch (IllegalArgumentException e) { p("tu.badChrono", e.getMessage()); }
			try { TimeUnit.valueOf("WEEKS"); } catch (IllegalArgumentException e) { p("tu.badName", e.getMessage()); }
		});
		c("enumMapOps", () -> {
			EnumMap<Planet, String> em = new EnumMap<>(Planet.class);
			em.putIfAbsent(Planet.EARTH, "e"); em.computeIfAbsent(Planet.MERCURY, k -> "m"); em.merge(Planet.EARTH, "!", String::concat);
			p("enumMap.ops", em + " " + em.get(Planet.EARTH) + " " + em.get(null) + " " + em.containsKey(null) + " " + em.remove(null) + " " + em.size());
			EnumMap<Planet, String> copy = new EnumMap<>(em);
			Map<Planet, String> hm = new HashMap<>(); hm.put(Planet.EARTH, "x"); hm.put(Planet.MERCURY, "y");
			p("enumMap.copy", copy + " " + new EnumMap<>(hm) + " " + copy.equals(em) + " " + em.remove(Planet.MERCURY) + " " + em);
			try { new EnumMap<Planet, String>(new HashMap<Planet, String>()); } catch (IllegalArgumentException e) { p("enumMap.emptyCopy", e.getMessage()); }
			try { em.put(null, "z"); } catch (NullPointerException e) { p("enumMap.putNull", "npe"); }
			StringBuilder sb = new StringBuilder();
			copy.forEach((k, v) -> sb.append(k).append(':').append(v).append(' '));
			p("enumMap.forEach", sb.toString().trim());
		});
		c("sealed", () -> {
			p("sealed", area(new Circle(1)) + " " + area(new Square(2)) + " " + area(new Rect(2, 3)) + " " + area(new Rect(2, 2)));
			Object o = 42;
			String d = o instanceof Integer n && n > 40 ? "big" + n : "small";
			p("instanceofPattern", d);
			Object[] objs = {1, "s", 2.5, null, List.of()};
			StringBuilder sb = new StringBuilder();
			for (Object x : objs) {
				sb.append(switch (x) {
					case null -> "N";
					case Integer i when i > 0 -> "I";
					case Integer i -> "i";
					case String s -> "S" + s.length();
					case Double dd -> "D";
					default -> "?";
				});
			}
			p("switchPattern", sb);
			String str = "two";
			int v = switch (str) { case "one": yield 1; case "two": yield 2; default: yield 0; };
			p("switchString", v);
		});
		c("interfaces", () -> {
			p("iface", Greeter.plain().greet("bob") + " " + new AB().who());
			Dog d = new Dog();
			p("ctorOrder", d.speak() + " " + d.seenInInit + " " + d.late + " " + Animal.created());
			Outer o = new Outer();
			p("inner", o.new Inner().twice() + " " + new Outer.Nested().get());
			Object anon = new Object() { @Override public String toString() { return "anon"; } };
			p("anon", anon);
			int[] counter = {0};
			Runnable inc = () -> counter[0]++;
			for (int k = 0; k < 5; k++) inc.run();
			p("capture", counter[0]);
			Function<String, StringBuilder> ctor = StringBuilder::new;
			BiFunction<String, Integer, Character> charAt = String::charAt;
			Supplier<String> bound = "bound"::toUpperCase;
			p("methodRefs", ctor.apply("12") + " " + charAt.apply("xyz", 1) + " " + bound.get());
			var list = new ArrayList<Map<String, List<Integer>>>();
			list.add(Map.of("a", List.of(1)));
			p("var", list);
		});
		c("exceptions", () -> {
			List<String> log = new ArrayList<>();
			p("finally", fin(log) + " " + log);
			List<String> log2 = new ArrayList<>();
			try (Res a = new Res("a", log2); Res b = new Res("bad", log2)) {
				log2.add("body");
				throw new IllegalArgumentException("body-fail");
			} catch (Exception e) {
				p("twr", e.getClass().getSimpleName() + " " + e.getMessage() + " suppressed=" + Arrays.stream(e.getSuppressed()).map(Throwable::getMessage).toList() + " " + log2);
			}
			try {
				try { throw new IllegalStateException("inner"); } catch (IllegalStateException e) { throw new RuntimeException("outer", e); }
			} catch (RuntimeException e) {
				p("cause", e.getMessage() + " <- " + e.getCause().getMessage() + " " + e.getCause().getClass().getName());
			}
			try { Object x = "s"; Integer bad = (Integer) x; p("cce", bad); } catch (ClassCastException e) { p("cce", "caught"); }
			try { int[] arr = new int[2]; arr[2] = 1; } catch (ArrayIndexOutOfBoundsException e) { p("aioobe", e.getMessage()); }
			try { String sn = null; sn.length(); } catch (NullPointerException e) { p("npe", "caught"); }
			try { List.of(1).add(2); } catch (UnsupportedOperationException e) { p("immutable", "uoe"); }
			try { new ArrayList<>(List.of(1)).iterator().forEachRemaining(x -> { throw new IllegalStateException("in-lambda"); }); } catch (IllegalStateException e) { p("lambdaThrow", e.getMessage()); }
			try { Object[] oa = new String[1]; oa[0] = 1; } catch (ArrayStoreException e) { p("arrayStore", "caught"); }
			try { throw new Error("err"); } catch (Throwable t) { p("error", t.getMessage() + " " + (t instanceof Exception)); }
			p("recursion", depth(2000));
			try { "abc".substring(5); } catch (StringIndexOutOfBoundsException e) { p("sioobe", "caught"); }
			try { Iterator<Integer> it = new ArrayList<>(List.of(1, 2)).iterator(); List<Integer> lst = new ArrayList<>(List.of(1, 2)); for (Integer x : lst) { if (x == 1) lst.remove(x); } p("cme", "none"); } catch (ConcurrentModificationException e) { p("cme", "caught"); }
			try { Integer.parseInt("x1"); } catch (NumberFormatException e) { p("nfe", e.getMessage()); }
		});
		c("classKinds", () -> {
			Runnable anon = new Runnable() { public void run() {} };
			class LocalK { }
			Object lam = (Runnable) () -> {};
			Class<?>[] cs = { anon.getClass(), LocalK.class, Bag.class, Suite.class, String.class, int[].class, int.class, Map.Entry.class };
			StringBuilder sb = new StringBuilder();
			for (Class<?> k : cs) sb.append(k.isAnonymousClass() ? 'A' : '-').append(k.isLocalClass() ? 'L' : '-').append(k.isMemberClass() ? 'M' : '-').append('[').append(k.getSimpleName()).append("] ");
			p("ck.kinds", sb.toString() + (lam.getClass().isAnonymousClass() ? "lamAnon" : "lamNotAnon"));
			p("ck.enclMethod", anon.getClass().getEnclosingMethod().getName() + " " + LocalK.class.getEnclosingMethod().getName() + " " + Bag.class.getEnclosingMethod() + " " + LocalK.class.getEnclosingConstructor() + " " + anon.getClass().getEnclosingClass().getSimpleName());
			p("ck.enclCtor", new EnclosingProbe().kind.getEnclosingConstructor().getParameterCount() + " " + new EnclosingProbe().kind.getEnclosingMethod() + " " + new EnclosingProbe().kind.getDeclaringClass());
		});
		c("excTypes", () -> {
			p("ex.uri3", new java.net.URISyntaxException("a b", "Illegal character", 1).getMessage());
			p("ex.uri2", new java.net.URISyntaxException("x", "bad").getMessage() + " " + new java.net.URISyntaxException("x", "bad").getIndex());
			p("ex.invalidClass", new java.io.InvalidClassException("a.B", "no ctor").getMessage() + " | " + new java.io.InvalidClassException("plain").getMessage());
			p("ex.charset", new java.nio.charset.UnsupportedCharsetException("X-FOO").getMessage() + " " + new java.nio.charset.UnsupportedCharsetException("X-FOO").getCharsetName());
			IllegalStateException root = new IllegalStateException("root");
			p("ex.undeclared", new java.lang.reflect.UndeclaredThrowableException(root).getUndeclaredThrowable().getMessage() + " " + new java.lang.reflect.UndeclaredThrowableException(root).getMessage());
			p("ex.typeNotPresent", new TypeNotPresentException("a.Missing", null).getMessage());
			p("ex.fmtConv", new java.util.IllegalFormatConversionException('d', String.class).getMessage());
			p("ex.fmtUnknown", new java.util.UnknownFormatConversionException("q").getMessage());
			p("ex.fmtMissing", new java.util.MissingFormatArgumentException("%s").getMessage());
			p("ex.fmtPrec", new java.util.IllegalFormatPrecisionException(3).getMessage());
			p("ex.fmtFlags", new java.util.FormatFlagsConversionMismatchException("#", 'd').getMessage());
			p("ex.fsOne", new java.nio.file.NoSuchFileException("a.txt").getMessage() + " " + new java.nio.file.NoSuchFileException("a.txt").getFile());
			p("ex.fsThree", new java.nio.file.FileSystemException("a", "b", "busy").getMessage() + " | " + new java.nio.file.AccessDeniedException("a", null, "denied").getMessage());
			p("ex.fsReason", new java.nio.file.FileSystemException(null, null, "only").getMessage());
			try { throw new java.net.MalformedURLException("m"); } catch (java.io.IOException e) { p("ex.catchIo", e.getClass().getName() + " " + e.getMessage()); }
			try { throw new InternalError("ie"); } catch (VirtualMachineError e) { p("ex.catchVme", e.getClass().getName()); }
			try { throw new java.net.SocketTimeoutException("t"); } catch (java.io.InterruptedIOException e) { p("ex.catchTimeout", e.getClass().getSimpleName()); }
			try { throw new java.util.zip.ZipException("z"); } catch (java.io.IOException e) { p("ex.catchZip", e.getClass().getName()); }
			try { throw new java.nio.file.InvalidPathException("a\u0000b", "Nul character not allowed"); } catch (IllegalArgumentException e) { p("ex.invalidPath", e.getClass().getSimpleName()); }
			p("ex.hierarchy", (new CloneNotSupportedException() instanceof Exception) + " " + (new java.util.EmptyStackException() instanceof RuntimeException) + " " + (new java.nio.BufferOverflowException() instanceof RuntimeException) + " " + (new StackOverflowError() instanceof VirtualMachineError) + " " + (new java.nio.ReadOnlyBufferException() instanceof UnsupportedOperationException));
			p("ex.toString", new java.io.UTFDataFormatException("utf").toString() + " | " + new java.util.InputMismatchException().toString());
			p("ex.fmtFlagsDup", new java.util.DuplicateFormatFlagsException("-").getMessage() + " | " + new java.util.UnknownFormatFlagsException("q").getMessage() + " | " + new java.util.IllegalFormatFlagsException("-0").getMessage());
			p("ex.fmtWidth", new java.util.IllegalFormatWidthException(7).getMessage() + " | " + new java.util.MissingFormatWidthException("%-d").getMessage() + " | " + new java.util.IllegalFormatCodePointException(-2).getMessage());
			try { String.format("%q", 1); } catch (java.util.UnknownFormatConversionException e) { p("ex.fmtThrownConv", e.getConversion() + " | " + e.getMessage()); }
			try { String.format("%s %s", "a"); } catch (java.util.MissingFormatArgumentException e) { p("ex.fmtThrownArg", e.getFormatSpecifier() + " | " + e.getMessage()); }
			p("ex.ioobe", new IndexOutOfBoundsException(5).getMessage() + " | " + new IndexOutOfBoundsException(5L).getMessage() + " | " + new ArrayIndexOutOfBoundsException(-1).getMessage() + " | " + new StringIndexOutOfBoundsException(9).getMessage());
			p("ex.assert", new AssertionError(1.5).getMessage() + " " + new AssertionError(2.5f).getMessage() + " " + new AssertionError('x').getMessage() + " " + new AssertionError(true).getMessage() + " " + new AssertionError(7L).getMessage() + " " + new AssertionError((Object) null).getMessage());
			AssertionError ae = new AssertionError((Object) new IllegalStateException("inner"));
			p("ex.assertCause", ae.getMessage() + " | " + (ae.getCause() != null ? ae.getCause().getMessage() : "null"));
			p("ex.invalidPathMsg", new java.nio.file.InvalidPathException("a:b", "Illegal char", 1).getMessage() + " | " + new java.nio.file.InvalidPathException("a:b", "bad").getIndex());
			p("ex.uncheckedIo", new java.io.UncheckedIOException(new java.io.IOException("disk")).getMessage() + " | " + new java.io.UncheckedIOException("wrap", new java.io.IOException("disk")).getCause().getMessage());
			p("ex.malformed", new java.nio.charset.MalformedInputException(3).getMessage() + " " + new java.nio.charset.UnmappableCharacterException(2).getInputLength());
			p("ex.illformed", new java.util.IllformedLocaleException("bad tag", 4).getMessage() + " | " + new java.util.IllformedLocaleException("x").getErrorIndex() + " | " + new java.util.IllformedLocaleException((String) null).getMessage());
			p("ex.enumMissing", new EnumConstantNotPresentException(java.time.DayOfWeek.class, "FUNDAY").getMessage());
			p("ex.wrapCause", new java.io.IOError(new java.io.IOException("x")).getMessage() + " | " + new java.nio.file.DirectoryIteratorException(new java.io.IOException("y")).getMessage());
			p("ex.fsNoSuch3", new java.nio.file.NoSuchFileException("f", "g", "missing").getMessage() + " | " + new java.nio.file.FileAlreadyExistsException("f", null, "exists").getReason());
			p("ex.privileged", new java.security.PrivilegedActionException(new java.io.IOException("p")).toString() + " | " + new java.security.PrivilegedActionException(new java.io.IOException("p")).getMessage());
		});
		c("stack", () -> {
			p("st.probe", stackProbe());
			p("st.thread0", Thread.currentThread().getStackTrace()[0].getClassName() + "." + Thread.currentThread().getStackTrace()[0].getMethodName());
			p("st.thread2", callerOfHelper());
			p("st.kotlinWalk", kotlinStyleCaller());
			p("st.vmCast", vmCastTop());
			p("st.vmNpe", vmNpeTop());
			StackTraceElement top = makeSub().getStackTrace()[0];
			p("st.ctorTrim", top.getClassName() + "." + top.getMethodName());
			FastEx fx = new FastEx("f");
			fx.setStackTrace(new StackTraceElement[] { new StackTraceElement("a.B", "m", "B.java", 3) });
			fx.addSuppressed(new RuntimeException("s"));
			p("st.fast", fx.getStackTrace().length + " " + fx.getSuppressed().length);
			p("st.quiet", new QuietEx("q").getStackTrace().length);
			RuntimeException t = new RuntimeException("set");
			t.setStackTrace(new StackTraceElement[] { new StackTraceElement("a.B", "m", "B.java", 3), new StackTraceElement("c.D", "n", null, -1) });
			StackTraceElement[] got = t.getStackTrace();
			p("st.set", got.length + " " + got[0] + " " + got[1] + " copy=" + (got != t.getStackTrace()));
			try { t.setStackTrace(null); } catch (NullPointerException e) { p("st.setNull", "npe"); }
			try { t.setStackTrace(new StackTraceElement[] { null }); } catch (NullPointerException e) { p("st.setNullElem", e.getMessage()); }
			try { t.addSuppressed(t); } catch (IllegalArgumentException e) { p("st.selfSuppress", e.getMessage()); }
			try { t.addSuppressed(null); } catch (NullPointerException e) { p("st.nullSuppress", e.getMessage()); }
			StackTraceElement e1 = new StackTraceElement("a.B", "m", "B.java", 3), e2 = new StackTraceElement("a.B", "m", "B.java", 3);
			p("ste.eq", e1.equals(e2) + " " + (e1.hashCode() == e2.hashCode()) + " " + e1.equals(new StackTraceElement("a.B", "m", "B.java", 4)));
			boolean sawSuite = false;
			for (StackTraceElement el : new Exception().getStackTrace()) if (el.getClassName().equals("parity.Suite")) sawSuite = true;
			p("st.hasSuite", sawSuite);
		});
		c("labels", () -> {
			StringBuilder sb = new StringBuilder();
			outer:
			for (int i = 0; i < 4; i++) {
				for (int j = 0; j < 4; j++) {
					if (j == 2) continue outer;
					if (i == 3) break outer;
					sb.append(i).append(j).append(' ');
				}
			}
			p("labels", sb.toString().trim());
			int k = 0;
			do { k += 3; } while (k < 10);
			p("doWhile", k);
		});

		// ---- arrays & JDK collections ----
		c("arrays", () -> {
			int[] a = {5, 3, 9, 1, 7};
			Arrays.sort(a);
			p("arr.sort", Arrays.toString(a) + " " + Arrays.binarySearch(a, 7) + " " + Arrays.binarySearch(a, 4));
			int[] b = Arrays.copyOf(a, 7);
			int[] r = Arrays.copyOfRange(a, 1, 3);
			p("arr.copy", Arrays.toString(b) + " " + Arrays.toString(r) + " " + Arrays.equals(a, a.clone()) + " " + (a == a.clone()));
			int[][] grid = new int[3][4];
			grid[1][2] = 5;
			p("arr.deep", Arrays.deepToString(grid) + " " + grid[2].length + " " + Arrays.deepToString(new String[][] {{"a"}, {}}));
			int[] ov = {1, 2, 3, 4, 5};
			System.arraycopy(ov, 0, ov, 1, 4);
			p("arr.arraycopyOverlap", Arrays.toString(ov));
			Integer[] boxed = {3, 1, 2};
			Arrays.sort(boxed, Collections.reverseOrder());
			p("arr.sortCmp", Arrays.toString(boxed) + " " + Arrays.asList(boxed).indexOf(1));
			long[] la = new long[3]; Arrays.fill(la, 7L);
			boolean[] za = new boolean[2]; double[] da = new double[2]; char[] ca = new char[2]; String[] sa = new String[2];
			p("arr.defaults", Arrays.toString(la) + Arrays.toString(za) + Arrays.toString(da) + (int) ca[0] + Arrays.toString(sa));
			p("arr.class", a.getClass().getName() + " " + sa.getClass().getSimpleName() + " " + grid.getClass().getName() + " " + boxed.getClass().getComponentType().getName());
			byte[] bytes = {1, -1, 127};
			p("arr.bytes", Arrays.toString(bytes) + " " + Arrays.hashCode(bytes) + " " + (bytes[1] & 0xFF));
			List<Integer> asList = Arrays.asList(1, 2, 3);
			asList.set(0, 9);
			try { asList.add(4); } catch (UnsupportedOperationException e) { p("arr.asListAdd", "uoe " + asList); }
			char[] cs = "dcba".toCharArray(); Arrays.sort(cs);
			p("arr.chars", new String(cs) + " " + Arrays.stream(new double[] {1.5, 2.5}).sum());
			Object[] mixed = {1, "a"};
			p("arr.mixed", Arrays.asList(mixed) + " " + Arrays.equals(new Object[] {1, "a"}, mixed));
		});
		c("collections", () -> {
			TreeMap<Integer, String> tm = new TreeMap<>(Map.of(10, "a", 20, "b", 30, "c", 40, "d"));
			p("tree.nav", tm.floorKey(25) + " " + tm.ceilingEntry(25) + " " + tm.headMap(30) + " " + tm.tailMap(30, false) + " " + tm.descendingMap() + " " + tm.firstEntry() + " " + tm.pollLastEntry() + " " + tm.higherKey(40) + " " + tm.subMap(10, true, 30, true));
			TreeSet<String> ts = new TreeSet<>(Comparator.comparing(String::length).thenComparing(Comparator.naturalOrder()));
			ts.addAll(List.of("ccc", "a", "bb", "aa", "b"));
			p("tree.set", ts + " " + ts.first() + " " + ts.ceiling("ab") + " " + ts.headSet("bb") + " " + ts.descendingSet());
			ArrayDeque<Integer> dq = new ArrayDeque<>();
			dq.push(1); dq.addLast(2); dq.offerFirst(0); dq.add(3);
			p("deque", dq + " " + dq.peekFirst() + " " + dq.pollLast() + " " + dq.pop() + " " + dq);
			PriorityQueue<Integer> pq = new PriorityQueue<>(Comparator.reverseOrder());
			pq.addAll(List.of(4, 9, 1, 7));
			StringBuilder sb = new StringBuilder();
			while (!pq.isEmpty()) sb.append(pq.poll());
			p("pq", sb);
			List<Integer> lst = new ArrayList<>(List.of(3, 1, 4, 1, 5, 9, 2, 6));
			Collections.sort(lst);
			p("coll.sort", lst + " " + Collections.max(lst) + " " + Collections.min(lst, Comparator.reverseOrder()) + " " + Collections.frequency(lst, 1) + " " + Collections.nCopies(3, "x"));
			Collections.reverse(lst);
			p("coll.reverse", lst);
			Collections.shuffle(lst, new Random(42));
			p("coll.shuffleSeeded", lst);
			Collections.swap(lst, 0, 1); Collections.rotate(lst, 2);
			p("coll.swapRotate", lst);
			p("coll.unmod", tryAdd(Collections.unmodifiableList(lst)) + " " + Collections.emptyList() + " " + Collections.singletonList(5) + " " + Collections.singletonMap("k", "v"));
			List<Integer> rm = new ArrayList<>(List.of(5, 6, 7));
			rm.remove(Integer.valueOf(6)); rm.remove(0);
			p("list.removeOverload", rm);
			LinkedHashMap<String, Integer> lru = new LinkedHashMap<>(16, 0.75f, true) {
				@Override protected boolean removeEldestEntry(Map.Entry<String, Integer> e) { return size() > 3; }
			};
			lru.put("a", 1); lru.put("b", 2); lru.put("c", 3); lru.get("a"); lru.put("d", 4);
			p("lru", lru);
			LinkedHashSet<String> lhs = new LinkedHashSet<>(List.of("z", "y", "x", "y"));
			p("lhs", lhs + " " + new ArrayList<>(lhs).indexOf("x"));
			BitSet bs = new BitSet(); bs.set(1); bs.set(5, 8); bs.clear(6);
			p("bitset", bs + " " + bs.cardinality() + " " + bs.nextSetBit(2) + " " + bs.nextClearBit(5) + " " + bs.length());
			long[] words = {Long.MIN_VALUE | 5L, -3L, 0L};
			BitSet wide = BitSet.valueOf(words);
			words[0] = 0L;
			p("bitset.words", Arrays.toString(wide.toLongArray()) + " " + wide.hashCode() + " " + wide.size());
			p("bitset.bytes", Arrays.toString(wide.toByteArray()) + " " + BitSet.valueOf(wide.toByteArray()).equals(wide));
			java.nio.ByteBuffer bb = java.nio.ByteBuffer.wrap(new byte[] {42, -128, 1, 0, 9});
			bb.position(1).limit(4);
			p("bitset.byteBuffer", BitSet.valueOf(bb) + " " + bb.position() + " " + bb.limit());
			java.nio.LongBuffer lb = java.nio.LongBuffer.wrap(new long[] {42L, Long.MIN_VALUE, 7L, 0L, -1L});
			lb.position(1).limit(4);
			p("bitset.longBuffer", BitSet.valueOf(lb) + " " + lb.position() + " " + lb.limit());
			BitSet empty = BitSet.valueOf(new long[2]);
			p("bitset.empty", empty.size() + " " + empty.toByteArray().length + " " + empty.toLongArray().length);
			List<Integer> sub = new ArrayList<>(List.of(1, 2, 3, 4, 5));
			sub.subList(1, 3).clear();
			p("subList.clear", sub);
			Map<String, Integer> hm = new HashMap<>();
			for (String k : List.of("x", "y", "z")) hm.merge(k, 1, Integer::sum);
			hm.merge("x", 1, Integer::sum);
			p("hashmap.sorted", new TreeMap<>(hm) + " " + hm.size() + " " + hm.get("x") + " " + hm.containsKey(null));
			ListIterator<Integer> it = sub.listIterator();
			while (it.hasNext()) { int v = it.next(); if (v == 4) it.set(40); else if (v == 5) it.add(55); }
			p("listIterator.mutate", sub);
			p("list.of.contains", List.of(1, 2).contains(2) + " " + Set.of("a").contains("a") + " " + Map.of(1, 2).getOrDefault(3, 0) + " " + List.copyOf(sub) + " " + Map.entry("k", 1));
			Map<String, List<Integer>> multi = new TreeMap<>();
			multi.computeIfAbsent("a", k -> new ArrayList<>()).add(1);
			multi.computeIfAbsent("a", k -> new ArrayList<>()).add(2);
			p("computeIfAbsent.list", multi);
			IdentityHashMap<String, Integer> ihm = new IdentityHashMap<>();
			String k1 = new String("k"), k2 = new String("k");
			ihm.put(k1, 1); ihm.put(k2, 2);
			p("identityHashMap", ihm.size());
		});
		c("random", () -> {
			Random r = new Random(12345L);
			p("random", r.nextInt() + " " + r.nextInt(100) + " " + r.nextLong() + " " + r.nextDouble() + " " + r.nextFloat() + " " + r.nextBoolean() + " " + r.nextGaussian() + " " + r.nextInt(5, 10));
			byte[] rb = new byte[5]; new Random(7).nextBytes(rb);
			p("random.bytes", Arrays.toString(rb) + " " + new Random(99).ints(3, 0, 50).boxed().toList());
			p("uuid", UUID.nameUUIDFromBytes("steve".getBytes(java.nio.charset.StandardCharsets.UTF_8)) + " " + new UUID(1L, 2L) + " " + UUID.fromString("123e4567-e89b-12d3-a456-426614174000").getMostSignificantBits() + " " + new UUID(-1L, 5L).hashCode());
		});
		c("regex", () -> {
			Matcher m = Pattern.compile("(\\w+)@(\\w+)\\.com").matcher("mail a@b.com and c@d.com");
			StringBuilder sb = new StringBuilder();
			while (m.find()) sb.append(m.group(1)).append('|').append(m.group(2)).append('|').append(m.start()).append(';');
			p("regex.find", sb);
			Matcher n = Pattern.compile("(?<key>[a-z]+)=(?<val>\\d+)").matcher("x=1,yy=22");
			List<String> kv = new ArrayList<>();
			while (n.find()) kv.add(n.group("key") + ":" + n.group("val"));
			p("regex.named", kv);
			p("regex.flags", Pattern.compile("^ab", Pattern.CASE_INSENSITIVE | Pattern.MULTILINE).matcher("x\nAB").find() + " " + Pattern.matches("a*b", "aaab") + " " + Pattern.quote("a.b") + " " + "a.b".split(Pattern.quote(".")).length);
			p("regex.replace", Pattern.compile("(\\d)(\\d)").matcher("1234").replaceAll("$2$1") + " " + "Hello World".replaceAll("(?i)o", "0") + " " + Matcher.quoteReplacement("$1"));
			Matcher g = Pattern.compile("(a)(b)?").matcher("ac");
			p("regex.optionalGroup", g.find() + " " + g.group(2) + " " + g.groupCount() + " " + g.end());
			p("regex.lookaround", "price: 100 dollars 200".replaceAll("\\d+(?= dollars)", "N") + " " + Arrays.toString("camelCaseString".split("(?=[A-Z])")));
			p("regex.unicode", "naïve café".replaceAll("\\p{L}+", "w") + " " + "a1_".matches("\\w+"));
		});
		c("reflection", () -> {
			p("cls.names", new Bag<String>().getClass().getName() + " " + Bag.class.getSimpleName() + " " + Point.class.isRecord() + " " + Planet.class.isEnum() + " " + Planet.EARTH.getClass().isEnum() + " " + Shape.class.isInterface() + " " + int.class.getName() + " " + String[].class.getName());
			p("cls.assignable", Collection.class.isAssignableFrom(Bag.class) + " " + Number.class.isInstance(5) + " " + Object.class.isAssignableFrom(int.class) + " " + Comparable.class.isInstance("s") + " " + Bag.class.getSuperclass().getName() + " " + Arrays.toString(Bag.class.getInterfaces()));
			p("cls.forName", Class.forName("parity.Suite$Point").getSimpleName() + " " + Class.forName("java.util.ArrayList").getName());
			Point pt = new Point(4, 5);
			p("cls.recordComponents", Arrays.stream(Point.class.getRecordComponents()).map(rc -> rc.getName()).toList());
			p("cls.enumConstants", Arrays.toString(Planet.class.getEnumConstants()) + " " + pt.getClass().getEnclosingClass().getSimpleName());
		});
		c("atomics", () -> {
			AtomicInteger ai = new AtomicInteger(5);
			p("atomic", ai.incrementAndGet() + " " + ai.getAndAdd(3) + " " + ai.updateAndGet(x -> x * 2) + " " + ai.accumulateAndGet(4, Math::max) + " " + ai.compareAndSet(18, 1) + " " + ai.get());
			AtomicLong al = new AtomicLong(); al.addAndGet(1L << 40);
			AtomicReference<String> ar = new AtomicReference<>("a");
			ar.getAndUpdate(s -> s + "b");
			p("atomic2", al.get() + " " + ar.get() + " " + new AtomicBoolean(true).getAndSet(false));
			ConcurrentHashMap<String, Integer> chm = new ConcurrentHashMap<>();
			chm.put("a", 1); chm.compute("a", (k, v) -> v + 1); chm.putIfAbsent("b", 7);
			p("chm", new TreeMap<>(chm) + " " + chm.reduceValues(1, Integer::sum) + " " + chm.mappingCount());
			CompletableFuture<Integer> cf = CompletableFuture.completedFuture(20).thenApply(x -> x + 1).thenCombine(CompletableFuture.completedFuture(2), (x, y) -> x * y);
			p("cf", cf.join() + " " + cf.isDone() + " " + CompletableFuture.supplyAsync(() -> "async").thenApply(String::length).get(5, TimeUnit.SECONDS));
			CopyOnWriteArrayList<Integer> cow = new CopyOnWriteArrayList<>(List.of(1, 2, 3));
			for (Integer x : cow) cow.add(x * 10);
			p("cow", cow);
			LongAdder la = new LongAdder(); la.add(5); la.increment();
			p("longAdder", la.sum());
		});
		c("httpCookie", () -> {
			final java.net.HttpCookie a = new java.net.HttpCookie("SessionID", "abc");
			a.setDomain(".Example.COM");
			a.setPath("/app");
			final java.net.HttpCookie b = new java.net.HttpCookie("sessionid", "zzz");
			b.setDomain(".example.com");
			b.setPath("/app");
			final java.net.HttpCookie d = new java.net.HttpCookie("x", "1");
			p("httpCookie", a.hashCode() + "|" + b.hashCode() + "|" + d.hashCode() + "|" + a.equals(b) + "|" + a.equals(d) + "|" + a);
		});
		c("cookieParse", () -> {
			p("ck.p0", java.net.HttpCookie.parse("Set-Cookie: a=1; Path=/; Secure; HttpOnly"));
			final java.net.HttpCookie c0 = java.net.HttpCookie.parse("Set-Cookie: a=1; Path=/x").get(0);
			p("ck.p0v", c0.getVersion() + "|" + c0.getPath() + "|" + c0.getMaxAge() + "|" + c0);
			final java.net.HttpCookie c1 = java.net.HttpCookie.parse("Set-Cookie: b=\"q\"; Max-Age=60; Domain=Ex.COM").get(0);
			p("ck.p1v", c1.getVersion() + "|" + c1.getDomain() + "|" + c1.getMaxAge() + "|" + c1.getValue() + "|" + c1);
			p("ck.p2", java.net.HttpCookie.parse("Set-Cookie2: c=1; Version=1, d=2; Version=1"));
			final java.net.HttpCookie c3 = java.net.HttpCookie.parse("Set-Cookie: e=1; Max-Age=0").get(0);
			p("ck.p3", c3.hasExpired() + "|" + c3.getMaxAge());
		});
		c("cookieBad", () -> java.net.HttpCookie.parse("Set-Cookie: noeq"));
		c("cookieBadAge", () -> java.net.HttpCookie.parse("Set-Cookie: a=1; Max-Age=xx"));
		c("cookieMgr2", () -> {
			final java.net.CookieManager m = new java.net.CookieManager(null, java.net.CookiePolicy.ACCEPT_ALL);
			final java.net.URI u = java.net.URI.create("http://a.test/p/q");
			final java.util.Map<String, java.util.List<String>> h = new java.util.HashMap<>();
			h.put("Set-Cookie", java.util.Arrays.asList("s=1; Path=/p", "t=2; Path=/other", "u=3; Path=/; Secure"));
			m.put(u, h);
			p("ck.m2", m.get(u, new java.util.HashMap<>()));
			p("ck.m2s", m.get(java.net.URI.create("https://a.test/p/q"), new java.util.HashMap<>()));
			p("ck.m2n", m.getCookieStore().getCookies().size());
		});
		c("cookieMgr", () -> {
			final java.net.CookieManager m = new java.net.CookieManager();
			p("cookieMgr", m.get(java.net.URI.create("http://a.test/"), new java.util.HashMap<>()));
		});
		// Sockets: only what holds on every OS (unconnected state, closed checks, exception classes).
		c("sockNew", () -> {
			final java.net.Socket s = new java.net.Socket();
			p("sk.state", s.isConnected() + "," + s.isBound() + "," + s.isClosed() + "," + s.getPort() + "," + s.getLocalPort() + "," + s.getInetAddress() + "," + s);
			try { s.getInputStream(); } catch (java.io.IOException e) { p("sk.in", e.getClass().getName() + ": " + e.getMessage()); }
			try { s.connect(null); } catch (IllegalArgumentException e) { p("sk.null", e.getMessage()); }
			s.close();
			p("sk.closed", s.isClosed());
			try { s.getSoTimeout(); } catch (java.io.IOException e) { p("sk.closedOpt", e.getClass().getName() + ": " + e.getMessage()); }
		});
		c("sockRefused", () -> {
			try (java.net.Socket s = new java.net.Socket("127.0.0.1", 1)) { p("sk.refused", "connected " + s.isConnected()); }
			catch (java.net.ConnectException e) { p("sk.refused", e.getClass().getName()); }
		});
		c("sockServer", () -> {
			final java.net.ServerSocket ss = new java.net.ServerSocket();
			p("ss.state", ss.isBound() + "," + ss.isClosed() + "," + ss.getLocalPort() + "," + ss);
			try { ss.accept(); } catch (java.io.IOException e) { p("ss.accept", e.getClass().getName() + ": " + e.getMessage()); }
			ss.close();
			p("ss.closed", ss.isClosed());
		});
		c("sockChannel", () -> {
			final java.nio.channels.SocketChannel ch = java.nio.channels.SocketChannel.open();
			p("sc.state", ch.isConnected() + "," + ch.isOpen() + "," + ch.isBlocking() + "," + ch.isConnectionPending());
			try { ch.read(java.nio.ByteBuffer.allocate(4)); } catch (RuntimeException e) { p("sc.read", e.getClass().getName()); }
			try { ch.write(java.nio.ByteBuffer.allocate(4)); } catch (RuntimeException e) { p("sc.write", e.getClass().getName()); }
			ch.configureBlocking(false);
			p("sc.blocking", ch.isBlocking());
			ch.close();
			p("sc.open", ch.isOpen());
			try { ch.read(java.nio.ByteBuffer.allocate(4)); } catch (java.io.IOException e) { p("sc.readClosed", e.getClass().getName()); }
		});
		c("sockUnix", () -> {
			final java.net.UnixDomainSocketAddress a = java.net.UnixDomainSocketAddress.of("discord-ipc-0");
			p("ud.str", a + "," + a.equals(java.net.UnixDomainSocketAddress.of("discord-ipc-0")) + "," + (a.hashCode() == java.net.UnixDomainSocketAddress.of("discord-ipc-0").hashCode()));
			try (java.nio.channels.SocketChannel ch = java.nio.channels.SocketChannel.open(java.net.UnixDomainSocketAddress.of("no-such-dir-xyz/discord-ipc-0"))) { p("ud.open", "connected " + ch.isConnected()); }
			catch (java.io.IOException e) { p("ud.open", e instanceof java.net.SocketException); }
		});
		c("sockServerChannel", () -> {
			final java.nio.channels.ServerSocketChannel sc = java.nio.channels.ServerSocketChannel.open();
			p("ssc.state", sc.isOpen() + "," + sc.isBlocking());
			try { sc.accept(); } catch (RuntimeException e) { p("ssc.accept", e.getClass().getName()); }
			sc.close();
		});
		c("fmtConvD", () -> String.format("%d", "x"));
		c("fmtConvF", () -> String.format("%f", 3));
		c("fmtConvC", () -> String.format("%c", "s"));
		c("fmtConvX", () -> String.format("%X", 1.5));
		c("fmtConvA", () -> String.format("%a", new java.math.BigDecimal("1")));
		c("fmtConvB", () -> String.format("%d", true));
		c("fmtConvE", () -> String.format("%e", 'c'));
		c("fmtConvAtomic", () -> String.format("%d", new AtomicInteger(4)));
		c("fmtBigDec", () -> p("fmtBigDec", String.format("%.2f|%s|%10.3e|%.0f|%,.1f", new java.math.BigDecimal("1.005"), new java.math.BigDecimal("2.50"), new java.math.BigDecimal("12345.678"), new java.math.BigDecimal("2.5"), new java.math.BigDecimal("1234567.25"))));
		c("fmtOkTypes", () -> p("fmtOkTypes", String.format("%d %d %d %d %x %o %c %c %.1f %.1f", (byte) -3, (short) 7, 9L, new java.math.BigInteger("123456789012345678901"), (byte) -1, 8, 65, 'z', 1.25f, 2.75)));
		c("execMsg", () -> {
			FutureTask<Integer> ft = new FutureTask<>(() -> { throw new IllegalStateException("boom"); });
			ft.run();
			try { ft.get(); } catch (ExecutionException e) { p("exec.ft", e.getMessage() + " | " + e.getCause().getClass().getName()); }
			CompletableFuture<Integer> cf = new CompletableFuture<>();
			cf.completeExceptionally(new IllegalArgumentException("bad"));
			try { cf.get(); } catch (ExecutionException e) { p("exec.cf", e.getMessage() + " | " + e.getCause().getClass().getName()); }
			try { cf.join(); } catch (CompletionException e) { p("exec.cfJoin", e.getMessage() + " | " + e.getCause().getClass().getName()); }
			CompletableFuture<Integer> cf2 = CompletableFuture.completedFuture(1).thenApply(x -> { if (x > 0) throw new UnsupportedOperationException("nope"); return x; });
			try { cf2.join(); } catch (CompletionException e) { p("exec.cfApply", e.getMessage() + " | " + e.getCause().getClass().getName()); }
			ExecutorService es = Executors.newSingleThreadExecutor();
			Future<Integer> f = es.submit((Callable<Integer>) () -> { throw new ArithmeticException("div"); });
			try { f.get(); } catch (ExecutionException e) { p("exec.submit", e.getMessage() + " | " + e.getCause().getClass().getName()); }
			es.shutdown();
			p("exec.ctor", new ExecutionException(new RuntimeException("r")).getMessage() + " | " + new CompletionException(new Error()).getMessage() + " | " + new ExecutionException("m", null).getMessage());
			// an AbstractExecutorService subclass gets submit/invokeAll/invokeAny over its own execute
			List<String> ran = new ArrayList<>();
			AbstractExecutorService direct = new AbstractExecutorService() {
				private boolean down;
				@Override public void execute(Runnable r) { ran.add("x"); r.run(); }
				@Override public void shutdown() { down = true; }
				@Override public List<Runnable> shutdownNow() { down = true; return List.of(); }
				@Override public boolean isShutdown() { return down; }
				@Override public boolean isTerminated() { return down; }
				@Override public boolean awaitTermination(long t, TimeUnit u) { return true; }
			};
			try {
				Future<String> sf = direct.submit(() -> "called");
				Future<?> rf = direct.submit(() -> ran.add("r"));
				Future<Integer> vf = direct.submit(() -> ran.add("v"), 7);
				List<Future<Integer>> all = direct.invokeAll(List.of(() -> 1, () -> 2, () -> 3));
				int sum = 0;
				for (Future<Integer> af : all) sum += af.get();
				String any = direct.invokeAny(List.of(() -> { throw new IllegalStateException("first"); }, () -> "second"));
				Future<Integer> bad = direct.submit((Callable<Integer>) () -> { throw new ArithmeticException("aes"); });
				String badMsg;
				try { bad.get(); badMsg = "none"; } catch (ExecutionException e) { badMsg = e.getCause().getClass().getSimpleName() + ":" + e.getCause().getMessage(); }
				p("exec.aes", sf.get() + " " + rf.get() + " " + vf.get() + " " + sum + " " + any + " " + badMsg + " " + ran + " " + sf.isDone() + " " + (sf instanceof FutureTask));
			} catch (Exception e) { p("exec.aes", "threw " + e); }
			direct.shutdown();
			p("exec.aesDown", direct.isShutdown() + " " + direct.isTerminated());
		});
		c("classValue", () -> {
			int[] calls = {0};
			ClassValue<String> cv = new ClassValue<>() {
				@Override protected String computeValue(Class<?> type) { calls[0]++; return type.getSimpleName() + "#" + calls[0]; }
			};
			p("cv", cv.get(String.class) + " " + cv.get(Integer.class) + " " + cv.get(String.class) + " " + calls[0]);
			cv.remove(String.class);
			p("cv2", cv.get(String.class) + " " + calls[0] + " " + cv.get(int[].class));
		});
		c("cvNull", () -> new ClassValue<String>() { @Override protected String computeValue(Class<?> t) { return "x"; } }.get(null));
		c("syncQueue", () -> {
			SynchronousQueue<Integer> q = new SynchronousQueue<>();
			p("sq", q.offer(1) + " " + q.size() + " " + q.isEmpty() + " " + q.poll() + " " + q.peek() + " " + q.remainingCapacity() + " " + q + " " + q.iterator().hasNext() + " " + q.contains(1) + " " + q.toArray().length);
			ThreadPoolExecutor tpe = new ThreadPoolExecutor(0, 4, 1L, TimeUnit.SECONDS, new SynchronousQueue<>());
			Future<String> fs = tpe.submit(() -> "ran");
			p("sqTpe", fs.get(5, TimeUnit.SECONDS));
			tpe.shutdown();
		});
		c("sqAddFull", () -> new SynchronousQueue<String>().add("a"));
		c("sqOfferNull", () -> new SynchronousQueue<String>().offer(null));
		c("objects", () -> {
			p("objects", Objects.equals(null, null) + " " + Objects.requireNonNullElse(null, "d") + " " + Objects.toString(null, "z") + " " + Objects.isNull(null) + " " + Objects.hashCode(null) + " " + Objects.compare("a", "b", Comparator.naturalOrder()));
			try { Objects.requireNonNull(null, "must"); } catch (NullPointerException e) { p("objects.rnn", e.getMessage()); }
			p("objects.checkIndex", Objects.checkIndex(2, 3));
			StringJoiner sj = new StringJoiner(",", "{", "}");
			sj.setEmptyValue("EMPTY");
			p("joiner", sj + " " + sj.add("a").add("b") + " " + sj.length());
		});
		c("time", () -> {
			java.time.Duration d = java.time.Duration.ofSeconds(3725);
			p("duration", d + " " + d.toMinutes() + " " + d.plusMillis(500).toMillis() + " " + java.time.Duration.ofMillis(1500).getSeconds());
			java.time.LocalDate ld = java.time.LocalDate.of(2024, 2, 28).plusDays(2);
			p("localDate", ld + " " + ld.getDayOfWeek() + " " + ld.isLeapYear() + " " + java.time.LocalDate.of(2023, 12, 31).getDayOfYear());
			p("timeUnit", TimeUnit.MINUTES.toMillis(2) + " " + TimeUnit.MILLISECONDS.toSeconds(2500));
		});
		c("lazySpliterator", () -> {
			// A spliterator that catches what its consumer throws (ServiceLoader-style provider filtering):
			// stream operations run inside tryAdvance, so the throwing element is skipped.
			final List<String> src = List.of("a", "boom", "b", "c");
			Spliterator<String> guarded = new Spliterators.AbstractSpliterator<String>(Long.MAX_VALUE, 0) {
				int i = 0;
				public boolean tryAdvance(java.util.function.Consumer<? super String> action) {
					while (i < src.size()) {
						String v = src.get(i++);
						try { action.accept(v); return true; } catch (IllegalStateException e) { /* skip */ }
					}
					return false;
				}
			};
			p("spl.guarded", StreamSupport.stream(guarded, false).filter(v -> { if (v.equals("boom")) throw new IllegalStateException(v); return true; }).map(String::toUpperCase).collect(Collectors.joining(",")));
			final int[] pulled = {0};
			Iterator<Integer> naturals = new Iterator<Integer>() {
				int n = 0;
				public boolean hasNext() { return true; }
				public Integer next() { pulled[0]++; return n++; }
			};
			p("spl.infinite", StreamSupport.stream(Spliterators.spliteratorUnknownSize(naturals, Spliterator.ORDERED), false).filter(x -> x % 3 == 0).limit(4).toList() + " pulled=" + pulled[0]);
			pulled[0] = 0;
			Iterator<Integer> it2 = List.of(5, 8, 13, 21, 34).iterator();
			Iterator<Integer> counting = new Iterator<Integer>() {
				public boolean hasNext() { return it2.hasNext(); }
				public Integer next() { pulled[0]++; return it2.next(); }
			};
			p("spl.findFirst", StreamSupport.stream(Spliterators.spliterator(counting, 5, Spliterator.ORDERED), false).filter(x -> x > 7).findFirst().orElse(-1) + " pulled=" + pulled[0]);
			StringBuilder order = new StringBuilder();
			StreamSupport.stream(Spliterators.spliteratorUnknownSize(List.of(1, 2, 3).iterator(), 0), false)
				.peek(x -> order.append("p").append(x)).map(x -> x * 10).forEach(x -> order.append("f").append(x));
			p("spl.order", order);
			Spliterator<Integer> sized = Spliterators.spliterator(List.of(1, 2).iterator(), 2, Spliterator.ORDERED);
			p("spl.chars", sized.hasCharacteristics(Spliterator.SIZED) + " " + sized.getExactSizeIfKnown() + " " + Spliterators.spliteratorUnknownSize(List.of(1).iterator(), Spliterator.SIZED).getExactSizeIfKnown());
		});
		c("fileio", () -> {
			// Config writers: charset constructors truncate, a double close writes once, appends add only new text.
			final java.nio.charset.Charset U = java.nio.charset.StandardCharsets.UTF_8;
			final java.io.File dir = new java.io.File("parity-io");
			dir.mkdirs();
			final java.io.File f = new java.io.File(dir, "cfg.json");
			for (int round = 0; round < 2; round++) {
				java.io.FileWriter fw = new java.io.FileWriter(f, U);
				java.io.BufferedWriter bw = new java.io.BufferedWriter(fw);
				bw.write("{\"round\":" + round + "}");
				bw.flush();
				bw.close();
				fw.close();
			}
			p("io.fwCharset", new String(java.nio.file.Files.readAllBytes(f.toPath()), U));
			try (java.io.FileWriter fa = new java.io.FileWriter(f, true)) { fa.write("+a"); fa.flush(); fa.write("+b"); fa.flush(); }
			p("io.fwAppend", java.nio.file.Files.readString(f.toPath()));
			java.io.PrintWriter pw = new java.io.PrintWriter(new java.io.FileWriter(f, true));
			pw.print("+c");
			pw.close();
			p("io.pwAppend", java.nio.file.Files.readString(f.toPath()));
			try (java.io.FileWriter fs = new java.io.FileWriter(f.getPath(), U, true)) { fs.write("+d"); }
			p("io.fwPathCharsetAppend", java.nio.file.Files.readString(f.toPath()));
			java.io.FileWriter early = new java.io.FileWriter(f);
			p("io.fwTruncOnOpen", f.exists() + " " + f.length());
			early.write("e");
			early.close();
			p("io.fwAfterOpen", java.nio.file.Files.readString(f.toPath()));
			try (java.io.FileOutputStream fo = new java.io.FileOutputStream(f, false)) { fo.write(65); fo.flush(); fo.write(66); }
			p("io.fos", java.nio.file.Files.readString(f.toPath()));
			try (java.io.FileOutputStream fo = new java.io.FileOutputStream(f, true)) { fo.write(67); }
			p("io.fosAppend", java.nio.file.Files.readString(f.toPath()));
			final java.nio.file.Path log = dir.toPath().resolve("log.txt");
			java.nio.file.Files.writeString(log, "x");
			java.nio.file.Files.writeString(log, "y", java.nio.file.StandardOpenOption.APPEND);
			java.nio.file.Files.writeString(log, "z", U, java.nio.file.StandardOpenOption.CREATE, java.nio.file.StandardOpenOption.APPEND);
			p("io.writeStringAppend", java.nio.file.Files.readString(log));
			java.nio.file.Files.write(log, List.of("l1", "l2"));
			p("io.writeLines", java.nio.file.Files.readString(log).replace("\r\n", "\n").replace("\n", "|"));
			java.nio.file.Files.write(log, List.of("l3"), U, java.nio.file.StandardOpenOption.APPEND);
			p("io.writeLinesAppend", java.nio.file.Files.readString(log).replace("\r\n", "\n").replace("\n", "|"));
			java.nio.file.Files.write(log, "b!".getBytes(U), java.nio.file.StandardOpenOption.APPEND);
			p("io.writeBytesAppend", java.nio.file.Files.readString(log).replace("\r\n", "\n").replace("\n", "|"));
			try (java.io.BufferedWriter w = java.nio.file.Files.newBufferedWriter(log, java.nio.file.StandardOpenOption.APPEND)) { w.write("tail"); }
			p("io.nbwAppend", java.nio.file.Files.readString(log).replace("\r\n", "\n").replace("\n", "|"));
			try (java.io.BufferedWriter w = java.nio.file.Files.newBufferedWriter(log, U)) { w.write("fresh"); w.flush(); w.write("!"); }
			p("io.nbwTrunc", java.nio.file.Files.readString(log));
			try (java.io.OutputStream os = java.nio.file.Files.newOutputStream(log, java.nio.file.StandardOpenOption.APPEND)) { os.write("?".getBytes(U)); }
			p("io.nosAppend", java.nio.file.Files.readString(log));
			try (java.io.Writer w = new java.io.OutputStreamWriter(new java.io.FileOutputStream(f), U)) { w.write("osw"); w.flush(); w.write("!"); }
			p("io.osw", java.nio.file.Files.readString(f.toPath()));
			try { java.nio.file.Files.writeString(log, "q", java.nio.file.StandardOpenOption.CREATE_NEW); p("io.createNew", "no-throw"); }
			catch (java.nio.file.FileAlreadyExistsException e) { p("io.createNew", "exists"); }
			try { java.nio.file.Files.writeString(dir.toPath().resolve("nope.txt"), "q", java.nio.file.StandardOpenOption.WRITE); p("io.noCreate", "no-throw"); }
			catch (java.nio.file.NoSuchFileException e) { p("io.noCreate", "nsfe"); }
			p("io.noCreateExists", java.nio.file.Files.exists(dir.toPath().resolve("nope.txt")));
		});
		c("filemove", () -> {
			final java.nio.file.Path d = java.nio.file.Paths.get("parity-mv");
			java.nio.file.Files.createDirectories(d);
			final java.nio.file.Path a = d.resolve("a.txt"), b = d.resolve("b.txt"), tmp = d.resolve("b.txt.tmp");
			java.nio.file.Files.writeString(a, "A");
			java.nio.file.Files.writeString(b, "B");
			try { java.nio.file.Files.move(a, b); p("mv.noReplace", "moved"); } catch (java.nio.file.FileAlreadyExistsException e) { p("mv.noReplace", "exists"); }
			java.nio.file.Files.writeString(tmp, "T");
			java.nio.file.Files.move(tmp, b, java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
			p("mv.atomicReplace", java.nio.file.Files.readString(b) + " " + java.nio.file.Files.exists(tmp));
			try { java.nio.file.Files.move(d.resolve("missing"), b, java.nio.file.StandardCopyOption.REPLACE_EXISTING); p("mv.missing", "moved"); } catch (java.nio.file.NoSuchFileException e) { p("mv.missing", "nsfe"); }
			try { java.nio.file.Files.copy(a, b); p("cp.noReplace", "copied"); } catch (java.nio.file.FileAlreadyExistsException e) { p("cp.noReplace", "exists"); }
			java.nio.file.Files.copy(a, b, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
			p("cp.replace", java.nio.file.Files.readString(b) + " " + java.nio.file.Files.readString(a));
			try { java.nio.file.Files.copy(d.resolve("missing"), b, java.nio.file.StandardCopyOption.REPLACE_EXISTING); p("cp.missing", "copied"); } catch (java.nio.file.NoSuchFileException e) { p("cp.missing", "nsfe"); }
			final java.nio.file.Path sub = d.resolve("sub");
			java.nio.file.Files.createDirectories(sub.resolve("deep"));
			java.nio.file.Files.writeString(sub.resolve("deep").resolve("x.txt"), "X");
			final java.nio.file.Path sub2 = d.resolve("sub2");
			java.nio.file.Files.move(sub, sub2);
			p("mv.dir", java.nio.file.Files.exists(sub) + " " + java.nio.file.Files.readString(sub2.resolve("deep").resolve("x.txt")) + " " + java.nio.file.Files.isDirectory(sub2.resolve("deep")));
			final java.io.File fa = a.toFile(), fc = d.resolve("c.txt").toFile();
			p("file.renameTo", fa.renameTo(fc) + " " + fa.exists() + " " + java.nio.file.Files.readString(fc.toPath()));
			p("file.renameMissing", new java.io.File("parity-mv", "zzz").renameTo(new java.io.File("parity-mv", "yyy")));
			try { java.nio.file.Files.delete(d.resolve("nothing")); p("rm.missing", "deleted"); } catch (java.nio.file.NoSuchFileException e) { p("rm.missing", "nsfe"); }
			try { java.nio.file.Files.delete(sub2); p("rm.nonEmpty", "deleted"); } catch (java.nio.file.DirectoryNotEmptyException e) { p("rm.nonEmpty", "dne"); }
			p("rm.nonEmptyKept", java.nio.file.Files.exists(sub2.resolve("deep").resolve("x.txt")));
			p("rm.fileDeleteDir", new java.io.File("parity-mv", "sub2").delete() + " " + java.nio.file.Files.isDirectory(sub2));
			p("rm.ifExists", java.nio.file.Files.deleteIfExists(d.resolve("nothing")) + " " + java.nio.file.Files.deleteIfExists(fc.toPath()) + " " + java.nio.file.Files.exists(fc.toPath()));
		});
		c("printStreams", () -> {
			final java.io.File pf = new java.io.File("parity-io", "ps.txt");
			new java.io.File("parity-io").mkdirs();
			java.io.PrintStream ps = new java.io.PrintStream(pf, "UTF-8");
			ps.print("a=");
			ps.print(1);
			ps.write('!');
			ps.close();
			p("ps.file", java.nio.file.Files.readString(pf.toPath()));
			final StringBuilder sink = new StringBuilder();
			java.io.PrintStream ps2 = new java.io.PrintStream(new java.io.OutputStream() {
				@Override public void write(int b) { sink.append((char) (b & 0xff)); }
			}, true, "UTF-8");
			ps2.print("x");
			ps2.write(new byte[] {'y', 'z'}, 0, 2);
			ps2.flush();
			p("ps.custom", sink);
			final StringBuilder sink3 = new StringBuilder();
			java.io.BufferedOutputStream bos = new java.io.BufferedOutputStream(new java.io.OutputStream() {
				@Override public void write(int b) { sink3.append((char) b); }
				@Override public void write(byte[] b, int off, int len) { sink3.append('[').append(new String(b, off, len, java.nio.charset.StandardCharsets.UTF_8)).append(']'); }
				@Override public void flush() { sink3.append('F'); }
				@Override public void close() { sink3.append('C'); }
			}, 4);
			bos.write('a');
			bos.write("bc".getBytes(java.nio.charset.StandardCharsets.UTF_8));
			bos.write("defgh".getBytes(java.nio.charset.StandardCharsets.UTF_8));
			bos.write('i');
			bos.close();
			p("bos.chunks", sink3);
			final StringBuilder sink4 = new StringBuilder();
			java.io.FilterOutputStream fos = new java.io.FilterOutputStream(new java.io.OutputStream() {
				@Override public void write(int b) { sink4.append((char) b); }
				@Override public void write(byte[] b, int off, int len) { sink4.append("<arr>"); }
				@Override public void close() { sink4.append('C'); }
			});
			fos.write("jk".getBytes(java.nio.charset.StandardCharsets.UTF_8));
			fos.close();
			p("filter.perByte", sink4);
		});
		c("writerSubclass", () -> {
			final StringBuilder sink = new StringBuilder();
			java.io.Writer w = new java.io.Writer() {
				@Override public void write(char[] cbuf, int off, int len) { sink.append('[').append(cbuf, off, len).append(']'); }
				@Override public void flush() { sink.append('F'); }
				@Override public void close() { sink.append('C'); }
			};
			w.write("ab");
			w.write('c');
			w.write("xyz", 1, 2);
			w.write(new char[] {'m', 'n'});
			w.append("q").append('r').append("stuv", 1, 3);
			java.io.PrintWriter pw = new java.io.PrintWriter(w);
			pw.print("p");
			pw.print(7);
			pw.flush();
			pw.close();
			p("wsub", sink);
			final StringBuilder sink2 = new StringBuilder();
			java.io.BufferedWriter bw = new java.io.BufferedWriter(new java.io.Writer() {
				@Override public void write(char[] cbuf, int off, int len) { sink2.append('<').append(cbuf, off, len).append('>'); }
				@Override public void flush() { sink2.append('F'); }
				@Override public void close() { sink2.append('C'); }
			});
			bw.write("one");
			bw.write("two");
			bw.flush();
			bw.write("3");
			bw.close();
			p("wsub.buffered", sink2);
		});
		c("streamSubclass", () -> {
			final StringBuilder sink = new StringBuilder();
			java.io.OutputStream os = new java.io.OutputStream() {
				@Override public void write(int b) { sink.append((char) (b & 0xff)); }
				@Override public void flush() { sink.append('F'); }
				@Override public void close() { sink.append('C'); }
			};
			os.write("hi".getBytes(java.nio.charset.StandardCharsets.UTF_8));
			os.write(new byte[] {'x', 'y', 'z'}, 1, 1);
			java.io.Writer w = new java.io.OutputStreamWriter(os, java.nio.charset.StandardCharsets.UTF_8);
			w.write("\u00e9!");
			w.flush();
			w.close();
			p("ossub", sink);
		});
		c("streamRead", () -> {
			final java.nio.charset.Charset U = java.nio.charset.StandardCharsets.UTF_8;
			final byte[] src = "alpha\r\nbeta\ngamma\u00e9".getBytes(U);
			final int[] reads = {0};
			java.io.InputStream in = new java.io.InputStream() {
				int i = 0;
				@Override public int read() { reads[0]++; return i < src.length ? (src[i++] & 0xff) : -1; }
			};
			java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(in, U));
			p("rd.lines", br.readLine() + "|" + br.readLine() + "|" + br.readLine() + "|" + br.readLine() + " " + (reads[0] > 0));
			java.io.InputStream in2 = new java.io.InputStream() {
				int i = 0;
				@Override public int read() { return i < 5 ? 'a' + i++ : -1; }
			};
			byte[] two = new byte[2];
			int n2 = in2.read(two);
			p("rd.subclassRead", n2 + " " + new String(two, U) + " " + new String(in2.readAllBytes(), U) + " " + in2.read());
			java.io.ByteArrayOutputStream sink = new java.io.ByteArrayOutputStream();
			long moved = new java.io.ByteArrayInputStream(src).transferTo(sink);
			p("rd.transferTo", moved + " " + sink.size());
			java.io.Reader r = new java.io.Reader() {
				final String text = "one\ntwo";
				int pos = 0;
				@Override public int read(char[] cbuf, int off, int len) { if (pos >= text.length()) return -1; int k = Math.min(len, 2); k = Math.min(k, text.length() - pos); text.getChars(pos, pos + k, cbuf, off); pos += k; return k; }
				@Override public void close() { }
			};
			java.io.BufferedReader br2 = new java.io.BufferedReader(r);
			p("rd.readerSubclass", br2.lines().collect(Collectors.joining(",")));
			new java.io.File("parity-io").mkdirs();
			final java.nio.file.Path crlf = java.nio.file.Paths.get("parity-io", "crlf.txt");
			java.nio.file.Files.write(crlf, "x1\r\nx2\r\n\r\nx3".getBytes(U));
			p("rd.readAllLines", java.nio.file.Files.readAllLines(crlf));
			try (Stream<String> ls = java.nio.file.Files.lines(crlf)) { p("rd.filesLines", ls.collect(Collectors.toList())); }
			try (java.io.BufferedReader nb = java.nio.file.Files.newBufferedReader(crlf, U)) { p("rd.newBufferedReader", nb.readLine() + "|" + nb.read() + "|" + nb.readLine()); }
			try (java.io.FileReader fr = new java.io.FileReader(crlf.toFile(), U)) { char[] cb = new char[4]; int k = fr.read(cb); p("rd.fileReader", k + " " + new String(cb, 0, k).replace("\r", "R").replace("\n", "N")); }
			java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			try (java.io.DataOutputStream dos = new java.io.DataOutputStream(bo)) { dos.writeInt(-2); dos.writeUTF("h\u00e9"); dos.writeLong(1L << 40); dos.writeDouble(1.5); dos.writeBoolean(true); dos.writeShort(-3); }
			try (java.io.DataInputStream dis = new java.io.DataInputStream(new java.io.ByteArrayInputStream(bo.toByteArray()))) {
				p("rd.data", dis.readInt() + " " + dis.readUTF() + " " + dis.readLong() + " " + dis.readDouble() + " " + dis.readBoolean() + " " + dis.readShort() + " " + dis.read() + " " + bo.size());
			}
			java.io.ByteArrayOutputStream gz = new java.io.ByteArrayOutputStream();
			try (java.util.zip.GZIPOutputStream go = new java.util.zip.GZIPOutputStream(gz)) { go.write("zipped text zipped text".getBytes(U)); }
			try (java.util.zip.GZIPInputStream gi = new java.util.zip.GZIPInputStream(new java.io.ByteArrayInputStream(gz.toByteArray()))) { p("rd.gzip", new String(gi.readAllBytes(), U)); }
			Properties props = new Properties();
			props.setProperty("k", "v w");
			props.setProperty("n\u00e9", "1:2");
			java.io.StringWriter psw = new java.io.StringWriter();
			props.store(psw, null);
			Properties back = new Properties();
			back.load(new java.io.StringReader(psw.toString()));
			p("rd.properties", new TreeMap<>(back) + " " + psw.toString().lines().filter(l -> !l.startsWith("#")).sorted().collect(Collectors.joining(";")));
		});
		c("lineEdges", () -> {
			final java.nio.charset.Charset U = java.nio.charset.StandardCharsets.UTF_8;
			new java.io.File("parity-io").mkdirs();
			final java.nio.file.Path tl = java.nio.file.Paths.get("parity-io", "trail.txt");
			java.nio.file.Files.write(tl, "a\nb\n".getBytes(U));
			p("le.trailing", java.nio.file.Files.readAllLines(tl) + " " + java.nio.file.Files.readAllLines(tl).size());
			final java.nio.file.Path cr = java.nio.file.Paths.get("parity-io", "cr.txt");
			java.nio.file.Files.write(cr, "p\rq\r\n\rz".getBytes(U));
			p("le.loneCR", java.nio.file.Files.readAllLines(cr).toString().replace("\r", "R"));
			final java.nio.file.Path empty = java.nio.file.Paths.get("parity-io", "empty.txt");
			java.nio.file.Files.write(empty, new byte[0]);
			p("le.empty", java.nio.file.Files.readAllLines(empty).size());
			java.io.Reader split = new java.io.Reader() {
				final String text = "l1\r\nl2\rl3\n";
				int pos = 0;
				@Override public int read(char[] cbuf, int off, int len) { if (pos >= text.length()) return -1; cbuf[off] = text.charAt(pos++); return 1; }
				@Override public void close() { }
			};
			java.io.BufferedReader sb = new java.io.BufferedReader(split);
			p("le.splitCRLF", sb.readLine() + "|" + sb.readLine() + "|" + sb.readLine() + "|" + sb.readLine());
			java.io.BufferedReader rr = new java.io.BufferedReader(new java.io.StringReader("ab\ncd"));
			char[] cb = new char[3];
			int k = rr.read(cb, 0, 3);
			p("le.brRead", k + ":" + new String(cb, 0, k).replace("\n", "N") + " " + rr.ready() + " " + rr.readLine() + " " + rr.readLine() + " " + rr.read());
			java.io.BufferedReader sk = new java.io.BufferedReader(new java.io.StringReader("0123456789"));
			p("le.brSkip", sk.skip(4) + " " + (char) sk.read() + " " + sk.skip(100) + " " + sk.read());
			java.io.StringWriter sw = new java.io.StringWriter();
			sw.write("hello");
			sw.getBuffer().setLength(0);
			sw.write("x");
			sw.getBuffer().append('y');
			p("le.swBuffer", sw.toString() + " " + sw.getBuffer().length());
			java.io.CharArrayWriter caw = new java.io.CharArrayWriter();
			caw.write("abc");
			caw.write('d');
			caw.append("ef").append('g');
			java.io.StringWriter to = new java.io.StringWriter();
			caw.writeTo(to);
			int sz = caw.size();
			caw.reset();
			caw.write("z");
			p("le.charArrayWriter", to + " " + sz + " " + new String(caw.toCharArray()) + " " + caw.size());
			java.io.ByteArrayInputStream bis = new java.io.ByteArrayInputStream("0123456789".getBytes(U));
			long sk1 = bis.skip(3);
			bis.mark(0);
			int b1 = bis.read();
			bis.reset();
			p("le.baisMark", sk1 + " " + (char) b1 + " " + (char) bis.read() + " " + bis.available() + " " + bis.skip(100) + " " + bis.read() + " " + bis.markSupported());
			java.io.InputStream cnt = new java.io.InputStream() {
				int i = 0;
				@Override public int read() { return i < 10 ? i++ : -1; }
			};
			p("le.isSkip", cnt.skip(4) + " " + cnt.read() + " " + cnt.markSupported());
			java.io.Reader rsub = new java.io.Reader() {
				final String text = "copy me";
				int pos = 0;
				@Override public int read(char[] cbuf, int off, int len) { if (pos >= text.length()) return -1; int n = Math.min(len, 3); n = Math.min(n, text.length() - pos); text.getChars(pos, pos + n, cbuf, off); pos += n; return n; }
				@Override public void close() { }
			};
			java.io.StringWriter tw = new java.io.StringWriter();
			try { p("le.readerTransfer", rsub.transferTo(tw) + " " + tw); } catch (java.io.IOException e) { p("le.readerTransfer", "IOE"); }
			Properties pl = new Properties();
			pl.load(new java.io.StringReader("# c\n! bang\n  sp = spaced value  \ncont = one \\\n    two\nesc\\ key=a\\=b\\:c\nuni=\\u00e9\ncolon:val\nws val2\nempty\n"));
			p("le.propsLoad", new TreeMap<>(pl).toString());
			Properties ps = new Properties();
			ps.setProperty(" lead", " x");
			ps.setProperty("a=b", "c:d#e!f");
			ps.setProperty("tab", "t\tn\nr\r");
			ps.setProperty("u", "\u00e9\u4e2d");
			java.io.StringWriter psw = new java.io.StringWriter();
			ps.store(psw, "multi\nline");
			java.io.ByteArrayOutputStream pbo = new java.io.ByteArrayOutputStream();
			ps.store(pbo, null);
			String wtxt = psw.toString().lines().filter(l -> !l.startsWith("#Mon") && !l.startsWith("#Tue") && !l.startsWith("#Wed") && !l.startsWith("#Thu") && !l.startsWith("#Fri") && !l.startsWith("#Sat") && !l.startsWith("#Sun")).sorted().collect(Collectors.joining(";"));
			String btxt = new String(pbo.toByteArray(), java.nio.charset.StandardCharsets.ISO_8859_1).lines().filter(l -> !l.startsWith("#")).sorted().collect(Collectors.joining(";"));
			Properties pb = new Properties();
			pb.load(new java.io.ByteArrayInputStream(pbo.toByteArray()));
			p("le.propsStore", wtxt + " | " + btxt + " | " + new TreeMap<>(pb).toString().replace("\t", "T").replace("\n", "N").replace("\r", "R"));
		});
		c("jdkGaps", () -> {
			final java.nio.charset.Charset U = java.nio.charset.StandardCharsets.UTF_8;
			java.util.StringTokenizer st = new java.util.StringTokenizer("a, b,,c", ", ");
			StringBuilder sb = new StringBuilder().append(st.countTokens()).append(':');
			while (st.hasMoreTokens()) sb.append(st.nextToken()).append('|');
			p("gap.tokenizer", sb);
			java.util.StringTokenizer st2 = new java.util.StringTokenizer("x=1;y=2", "=;", true);
			StringBuilder sb2 = new StringBuilder();
			while (st2.hasMoreElements()) sb2.append(st2.nextElement()).append(' ');
			p("gap.tokenizerDelims", sb2.toString() + st2.countTokens());
			java.util.StringTokenizer st3 = new java.util.StringTokenizer("k1=v1 k2=v2");
			p("gap.tokenizerSwitch", st3.nextToken("=") + "/" + st3.nextToken(" =") + "/" + st3.nextToken() + "/" + st3.hasMoreTokens());
			try { new java.util.StringTokenizer(" \t").nextToken(); p("gap.tokenizerEmpty", "no"); } catch (java.util.NoSuchElementException e) { p("gap.tokenizerEmpty", "NSEE"); }
			final java.nio.file.Path root = java.nio.file.Paths.get("parity-io", "walk");
			final String rs = root.toString();
			java.nio.file.Files.createDirectories(root.resolve("a").resolve("b"));
			java.nio.file.Files.createDirectories(root.resolve("skip").resolve("deep"));
			java.nio.file.Files.writeString(root.resolve("a").resolve("f1.txt"), "1");
			java.nio.file.Files.writeString(root.resolve("a").resolve("b").resolve("f2.txt"), "22");
			java.nio.file.Files.writeString(root.resolve("skip").resolve("deep").resolve("f3.txt"), "333");
			java.nio.file.Files.writeString(root.resolve("top.txt"), "t");
			final java.util.function.Function<java.nio.file.Path, String> rel = x -> x.toString().substring(rs.length()).replace('\\', '/');
			final java.util.List<String> ev = new java.util.ArrayList<>();
			java.nio.file.Files.walkFileTree(root, new java.nio.file.SimpleFileVisitor<java.nio.file.Path>() {
				@Override public java.nio.file.FileVisitResult preVisitDirectory(java.nio.file.Path d, java.nio.file.attribute.BasicFileAttributes a) { ev.add("pre:" + rel.apply(d)); return d.endsWith("skip") ? java.nio.file.FileVisitResult.SKIP_SUBTREE : java.nio.file.FileVisitResult.CONTINUE; }
				@Override public java.nio.file.FileVisitResult visitFile(java.nio.file.Path f, java.nio.file.attribute.BasicFileAttributes a) { ev.add("file:" + rel.apply(f) + ":" + a.size()); return java.nio.file.FileVisitResult.CONTINUE; }
				@Override public java.nio.file.FileVisitResult postVisitDirectory(java.nio.file.Path d, java.io.IOException e) { ev.add("post:" + rel.apply(d) + ":" + e); return java.nio.file.FileVisitResult.CONTINUE; }
			});
			java.util.Collections.sort(ev);
			p("gap.walk", ev);
			final java.util.List<String> ev2 = new java.util.ArrayList<>();
			java.nio.file.Files.walkFileTree(root, java.util.Collections.emptySet(), 1, new java.nio.file.SimpleFileVisitor<java.nio.file.Path>() {
				@Override public java.nio.file.FileVisitResult visitFile(java.nio.file.Path f, java.nio.file.attribute.BasicFileAttributes a) { ev2.add(rel.apply(f) + (a.isDirectory() ? "/" : "")); return java.nio.file.FileVisitResult.CONTINUE; }
			});
			java.util.Collections.sort(ev2);
			p("gap.walkDepth1", ev2);
			final int[] n3 = {0};
			java.nio.file.Files.walkFileTree(root, new java.nio.file.SimpleFileVisitor<java.nio.file.Path>() {
				@Override public java.nio.file.FileVisitResult preVisitDirectory(java.nio.file.Path d, java.nio.file.attribute.BasicFileAttributes a) { n3[0]++; return java.nio.file.FileVisitResult.TERMINATE; }
				@Override public java.nio.file.FileVisitResult visitFile(java.nio.file.Path f, java.nio.file.attribute.BasicFileAttributes a) { n3[0] += 100; return java.nio.file.FileVisitResult.CONTINUE; }
			});
			final String[] fail = {""};
			java.nio.file.Files.walkFileTree(java.nio.file.Paths.get("parity-io", "nope"), new java.nio.file.SimpleFileVisitor<java.nio.file.Path>() {
				@Override public java.nio.file.FileVisitResult visitFileFailed(java.nio.file.Path f, java.io.IOException e) { fail[0] = e.getClass().getSimpleName(); return java.nio.file.FileVisitResult.CONTINUE; }
			});
			p("gap.walkStop", n3[0] + " " + fail[0]);
			java.time.LocalDateTime ldt = java.time.LocalDateTime.of(java.time.LocalDate.of(2024, 2, 29), java.time.LocalTime.of(13, 45, 7, 123000000));
			p("gap.ldtOf", ldt.getYear() + "-" + ldt.getMonthValue() + "-" + ldt.getDayOfMonth() + " " + ldt.getHour() + ":" + ldt.getMinute() + ":" + ldt.getSecond() + "." + ldt.getNano() + " " + ldt.getDayOfWeek());
			java.time.LocalDateTime l7 = java.time.LocalDateTime.of(2023, 12, 31, 23, 59, 58, 5);
			p("gap.ldtOf7", l7.getYear() + " " + l7.getDayOfYear() + " " + l7.getSecond() + " " + l7.getNano());
			try { java.time.LocalDateTime.of(2023, 2, 29, 0, 0, 0, 0); p("gap.ldtBad", "ok"); } catch (java.time.DateTimeException e) { p("gap.ldtBad", e.getMessage()); }
			try { java.time.LocalDateTime.of(2023, 4, 31, 0, 0, 0, 0); p("gap.ldtBad2", "ok"); } catch (java.time.DateTimeException e) { p("gap.ldtBad2", e.getMessage()); }
			java.time.LocalDateTime nu = java.time.LocalDateTime.now(java.time.ZoneOffset.UTC), nl = java.time.LocalDateTime.now();
			int offMin = java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000;
			p("gap.ldtNowZone", (((nl.getHour() * 60 + nl.getMinute()) - (nu.getHour() * 60 + nu.getMinute()) - offMin) % 1440 + 1440) % 1440 <= 1);
			java.util.Calendar cal = java.util.Calendar.getInstance();
			cal.setLenient(false);
			boolean lenient = cal.isLenient();
			cal.clear();
			p("gap.calendar", lenient + " " + cal.get(java.util.Calendar.YEAR) + " " + cal.get(java.util.Calendar.MONTH) + " " + cal.get(java.util.Calendar.DAY_OF_MONTH) + " " + (cal.getTimeZone() != null));
			java.text.SimpleDateFormat sdf = new java.text.SimpleDateFormat("yyyy-MM-dd");
			sdf.setLenient(false);
			p("gap.sdfLenient", sdf.isLenient());
			java.io.File tf = java.io.File.createTempFile("par", ".x", new java.io.File("parity-io"));
			p("gap.tempFile", tf.exists() + " " + tf.getName().startsWith("par") + " " + tf.getName().endsWith(".x") + " " + tf.length());
			try { java.io.File.createTempFile("ab", null); p("gap.tempShort", "ok"); } catch (IllegalArgumentException e) { p("gap.tempShort", e.getMessage()); }
			p("gap.mtime", tf.setLastModified(1700000000000L) + " " + tf.lastModified() + " " + new java.io.File("parity-io", "missing.bin").lastModified() + " " + new java.io.File("parity-io", "missing.bin").setLastModified(5L));
			try { Runtime.getRuntime().exec(new String[]{"definitely-not-a-program-xyz"}); p("gap.exec", "ran"); } catch (java.io.IOException e) { p("gap.exec", e.getMessage().startsWith("Cannot run program \"definitely-not-a-program-xyz\"")); }
			try { new ProcessBuilder().command("definitely-not-a-program-xyz", "a").redirectErrorStream(true).start(); p("gap.pb", "ran"); } catch (java.io.IOException e) { p("gap.pb", e.getMessage().startsWith("Cannot run program \"definitely-not-a-program-xyz\"")); }
			try { new ProcessBuilder().start(); p("gap.pbEmpty", "ran"); } catch (Exception e) { p("gap.pbEmpty", e.getClass().getSimpleName()); }
			try { System.loadLibrary("definitely_missing_lib_xyz"); p("gap.loadLib", "loaded"); } catch (UnsatisfiedLinkError e) { p("gap.loadLib", e.getMessage().startsWith("no definitely_missing_lib_xyz in java.library.path")); }
			try { System.load("relative.so"); p("gap.load", "loaded"); } catch (UnsatisfiedLinkError e) { p("gap.load", e.getMessage()); }
			p("gap.sysIn", (System.in != null) + " " + System.mapLibraryName("foo").contains("foo"));
			Object[] d1 = {1, new int[]{1, 2}, new Object[]{"x", new long[]{3L}}, null};
			Object[] d2 = {1, new int[]{1, 2}, new Object[]{"x", new long[]{3L}}, null};
			Object[] d3 = {1, new int[]{1, 3}, new Object[]{"x", new long[]{3L}}, null};
			p("gap.deepEquals", java.util.Arrays.deepEquals(d1, d2) + " " + java.util.Arrays.deepEquals(d1, d3) + " " + java.util.Arrays.deepEquals(new Object[]{new double[]{0.0}}, new Object[]{new double[]{-0.0}}) + " " + java.util.Arrays.deepEquals(new Object[]{new int[]{1}}, new Object[]{new long[]{1}}));
			p("gap.collList", java.util.Collections.list(java.util.Collections.enumeration(java.util.List.of("p", "q"))) + " " + java.util.Collections.disjoint(java.util.List.of(1, 2), java.util.Set.of(3, 4)) + " " + java.util.Collections.disjoint(java.util.List.of(1, 2), java.util.List.of(2)));
			long[] la = new long[2];
			java.lang.reflect.Array.setInt(la, 1, 7);
			int[] ia = new int[1];
			java.lang.reflect.Array.setChar(ia, 0, 'A');
			String bad;
			try { java.lang.reflect.Array.setLong(new int[1], 0, 1L); bad = "ok"; } catch (IllegalArgumentException e) { bad = "IAE"; }
			String oob;
			try { java.lang.reflect.Array.setInt(new int[1], 3, 1); oob = "ok"; } catch (ArrayIndexOutOfBoundsException e) { oob = "AIOOBE"; }
			p("gap.reflectArray", la[1] + " " + ia[0] + " " + bad + " " + oob);
			p("gap.reverseBytes", Short.reverseBytes((short) 0x1234) + " " + Short.reverseBytes((short) -2));
			Properties base = new Properties();
			base.setProperty("b", "1");
			Properties pr = new Properties(base);
			pr.setProperty("a", "2");
			@SuppressWarnings("unchecked") java.util.List<String> names = java.util.Collections.list((java.util.Enumeration<String>) pr.propertyNames());
			java.util.Collections.sort(names);
			p("gap.propertyNames", names);
			java.util.concurrent.ConcurrentHashMap<String, Integer> chm = new java.util.concurrent.ConcurrentHashMap<>();
			chm.put("k", 1);
			p("gap.chmKeys", java.util.Collections.list(chm.keys()) + " " + java.util.Collections.list(chm.elements()));
			Thread th = new Thread(() -> { });
			int pr0 = th.getPriority();
			th.setPriority(Thread.MAX_PRIORITY);
			p("gap.priority", pr0 + " " + th.getPriority());
			java.io.ByteArrayOutputStream b1 = new java.io.ByteArrayOutputStream();
			b1.write(new byte[]{1, 2, 3}, 0, 3);
			java.io.ByteArrayOutputStream b2 = new java.io.ByteArrayOutputStream();
			b1.writeTo(b2);
			p("gap.writeTo", b2.size());
			java.io.DataInputStream din = new java.io.DataInputStream(new java.io.ByteArrayInputStream("one\r\ntwo\rthree".getBytes(U)));
			@SuppressWarnings("deprecation") String dl = din.readLine() + "|" + din.readLine() + "|" + din.readLine() + "|" + din.readLine();
			p("gap.dinReadLine", dl);
			p("gap.uriResolve", java.net.URI.create("http://a/b/c/d").resolve(java.net.URI.create("../e")));
			p("gap.genericMt", java.lang.invoke.MethodType.genericMethodType(2).parameterCount() + " " + java.lang.invoke.MethodType.genericMethodType(1, true).parameterCount() + " " + java.lang.invoke.MethodType.genericMethodType(0).returnType().getName());
			p("gap.csContains", U.contains(java.nio.charset.StandardCharsets.US_ASCII) + " " + java.nio.charset.StandardCharsets.US_ASCII.contains(U) + " " + java.nio.charset.StandardCharsets.ISO_8859_1.contains(java.nio.charset.StandardCharsets.US_ASCII));
			p("gap.encMax", U.newEncoder().maxBytesPerChar() + " " + java.nio.charset.StandardCharsets.ISO_8859_1.newEncoder().maxBytesPerChar() + " " + java.nio.charset.StandardCharsets.UTF_16.newEncoder().maxBytesPerChar());
			java.util.Formatter fm = new java.util.Formatter(new StringBuilder());
			fm.format("%s=%d", "x", 5).format(";%.2f", 1.5);
			p("gap.formatter", fm.toString());
			p("gap.currency", java.util.Currency.getInstance("EUR").getCurrencyCode() + " " + java.util.Currency.getInstance("JPY").getDefaultFractionDigits() + " " + java.util.Currency.getInstance(java.util.Locale.US).getSymbol(java.util.Locale.US));
			java.sql.Timestamp ts = java.sql.Timestamp.valueOf("2024-03-05 06:07:08.12");
			p("gap.timestamp", ts + " " + ts.getNanos() + " " + ts.toLocalDateTime().getNano() + " " + java.sql.Timestamp.valueOf(java.time.LocalDateTime.of(2020, 1, 2, 3, 4, 5)));
			p("gap.sqlDate", java.sql.Date.valueOf("2021-07-04") + " " + java.sql.Date.valueOf("2021-07-04").toLocalDate().getDayOfMonth() + " " + java.sql.Time.valueOf("09:08:07"));
			Thread.UncaughtExceptionHandler ueh = (t, e) -> { };
			java.util.stream.BaseStream<Integer, ?> bs = java.util.stream.Stream.of(4, 5);
			p("gap.ifaces", (ueh != null) + " " + bs.iterator().next() + " " + java.nio.file.StandardWatchEventKinds.ENTRY_MODIFY.name() + " " + java.util.EventListener.class.isInterface());
			java.util.logging.LogRecord lr = new java.util.logging.LogRecord(java.util.logging.Level.WARNING, "msg {0}");
			lr.setLoggerName("lg");
			lr.setParameters(new Object[]{"p"});
			p("gap.logRecord", lr.getLevel() + " " + lr.getMessage() + " " + lr.getLoggerName() + " " + lr.getParameters().length + " " + (lr.getMillis() > 0));
			java.text.Format fmt = new java.text.DecimalFormat("0.00");
			p("gap.format", fmt.format(3.14159) + " " + (fmt instanceof java.text.Format));
		});
		c("observable", () -> {
			final StringBuilder log = new StringBuilder();
			final ObsHolder h = new ObsHolder();
			java.util.Observer a = (o, arg) -> log.append("a:").append(arg).append(o == h).append(' ');
			java.util.Observer b = (o, arg) -> log.append("b:").append(arg).append(' ');
			h.addObserver(a); h.addObserver(b); h.addObserver(a);
			h.notifyObservers("skip");
			h.mark(); boolean ch = h.hasChanged(); h.notifyObservers("x");
			h.mark(); h.deleteObserver(b); h.notifyObservers();
			p("obs", log.toString().trim() + " " + ch + " " + h.hasChanged() + " " + h.countObservers());
			try { h.addObserver(null); } catch (NullPointerException e) { p("obs.npe", String.valueOf(e.getMessage())); }
		});
		c("zoneOffset", () -> {
			p("zo.of", java.time.ZoneOffset.ofHoursMinutes(-5, -30) + " " + java.time.ZoneOffset.ofTotalSeconds(3661) + " " + java.time.ZoneOffset.of("+0530") + " " + java.time.ZoneOffset.of("-8") + " " + java.time.ZoneOffset.of("Z") + " " + java.time.ZoneOffset.ofHours(0) + " " + java.time.ZoneOffset.of("+01:02:03").getTotalSeconds());
			p("zo.cmp", Integer.signum(java.time.ZoneOffset.ofHours(2).compareTo(java.time.ZoneOffset.ofHours(-3))) + " " + java.time.ZoneOffset.ofHours(2).equals(java.time.ZoneOffset.of("+02:00")) + " " + java.time.ZoneOffset.ofHours(2).hashCode() + " " + java.time.ZoneOffset.MAX + " " + java.time.ZoneOffset.MIN + " " + java.time.ZoneOffset.UTC.getId());
			try { java.time.ZoneOffset.ofHours(19); } catch (java.time.DateTimeException e) { p("zo.range", e.getMessage()); }
			try { java.time.ZoneOffset.of("+5:30"); } catch (java.time.DateTimeException e) { p("zo.bad", e.getMessage()); }
			try { java.time.ZoneOffset.ofHoursMinutes(2, -30); } catch (java.time.DateTimeException e) { p("zo.sign", e.getMessage()); }
		});
		c("offsetDateTime", () -> {
			java.time.OffsetDateTime o = java.time.OffsetDateTime.of(2024, 2, 29, 13, 45, 30, 123000000, java.time.ZoneOffset.ofHours(2));
			p("odt.of", o + " " + o.getDayOfWeek() + " " + o.getDayOfYear() + " " + o.getMonth() + " " + o.getYear() + "/" + o.getMonthValue() + "/" + o.getDayOfMonth() + " " + o.getHour() + ":" + o.getMinute() + ":" + o.getSecond());
			p("odt.epoch", o.toEpochSecond() + " " + o.toInstant() + " " + o.getOffset() + " " + o.getNano());
			p("odt.plus", o.plusDays(1) + " " + o.plusHours(11) + " " + o.minusMinutes(46) + " " + o.plusSeconds(30) + " " + o.plusWeeks(1));
			p("odt.offset", o.withOffsetSameInstant(java.time.ZoneOffset.UTC) + " " + o.withOffsetSameLocal(java.time.ZoneOffset.ofHoursMinutes(-5, -30)));
			java.time.OffsetDateTime q = java.time.OffsetDateTime.parse("2021-06-01T10:00:00-05:30");
			p("odt.parse", q + " " + q.getOffset() + " " + q.toEpochSecond() + " " + java.time.OffsetDateTime.parse("2021-06-01T10:00Z"));
			p("odt.cmp", o.isBefore(q) + " " + o.isAfter(q) + " " + o.isEqual(o.withOffsetSameInstant(java.time.ZoneOffset.UTC)) + " " + o.equals(o.withOffsetSameInstant(java.time.ZoneOffset.UTC)) + " " + Integer.signum(o.compareTo(q)));
			p("odt.local", o.toLocalDate() + " " + o.toLocalTime() + " " + o.toLocalDateTime());
			p("odt.ofLdt", java.time.OffsetDateTime.of(java.time.LocalDateTime.of(2020, 1, 1, 0, 0), java.time.ZoneOffset.ofHours(-8)) + " " + java.time.OffsetDateTime.of(java.time.LocalDate.of(2019, 12, 31), java.time.LocalTime.of(23, 59, 59), java.time.ZoneOffset.UTC));
			p("odt.fmt", o.format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
			java.time.OffsetDateTime n = java.time.OffsetDateTime.now();
			p("odt.now", (Math.abs(n.toEpochSecond() - System.currentTimeMillis() / 1000L) < 5) + " " + (java.time.OffsetDateTime.now(java.time.ZoneOffset.ofHours(3)).getOffset()));
		});
		c("textFormat", () -> {
			p("decimalFormat", new java.text.DecimalFormat("#,##0.00").format(1234567.891) + " " + new java.text.DecimalFormat("0.#").format(2.0) + " " + new java.text.DecimalFormat("00.000").format(3.14159));
			p("stringFormatLocale", String.format(Locale.ROOT, "%.3f", 1.0005) + " " + String.format(Locale.ROOT, "%08.2f", -3.5) + " " + String.format("%h", "hi") + " " + String.format("%10.4s|", "abcdefg"));
		});
		c("hashing", () -> {
			byte[] fox = "The quick brown fox jumps over the lazy dog".getBytes(java.nio.charset.StandardCharsets.UTF_8);
			StringBuilder sb = new StringBuilder();
			for (String alg : new String[] {"MD5", "SHA-1", "SHA-224", "SHA-256", "SHA-384", "SHA-512", "SHA3-256", "sha-256"}) {
				java.security.MessageDigest md = java.security.MessageDigest.getInstance(alg);
				md.update(fox, 0, 10);
				md.update(fox[10]);
				md.update(java.nio.ByteBuffer.wrap(fox, 11, fox.length - 11));
				sb.append(alg).append(':').append(hex(md.digest())).append(' ').append(md.getDigestLength()).append(' ').append(md.getAlgorithm()).append(' ');
			}
			p("hash.md", sb.toString().trim());
			p("hash.mdEmpty", hex(java.security.MessageDigest.getInstance("MD5").digest()) + " " + hex(java.security.MessageDigest.getInstance("SHA-256").digest(new byte[0])));
			try { java.security.MessageDigest.getInstance("NOPE-1"); p("hash.noAlg", "none"); } catch (java.security.NoSuchAlgorithmException e) { p("hash.noAlg", e.getMessage()); }
			p("hash.isEqual", java.security.MessageDigest.isEqual(new byte[] {1, 2}, new byte[] {1, 2}) + " " + java.security.MessageDigest.isEqual(new byte[] {1}, new byte[] {2}));
			p("hash.uuid", UUID.nameUUIDFromBytes("OfflinePlayer:Steve".getBytes(java.nio.charset.StandardCharsets.UTF_8)) + " " + UUID.nameUUIDFromBytes(new byte[0]).version());
		});
		c("checksums", () -> {
			byte[] fox = "The quick brown fox jumps over the lazy dog".getBytes(java.nio.charset.StandardCharsets.UTF_8);
			java.util.zip.CRC32 crc = new java.util.zip.CRC32(); crc.update(fox); crc.update(7);
			java.util.zip.Adler32 ad = new java.util.zip.Adler32(); ad.update(fox, 4, 20);
			java.util.zip.CRC32C cc = new java.util.zip.CRC32C(); cc.update(fox);
			p("hash.checksums", crc.getValue() + " " + ad.getValue() + " " + cc.getValue());
		});
		c("hmac", () -> {
			byte[] fox = "The quick brown fox jumps over the lazy dog".getBytes(java.nio.charset.StandardCharsets.UTF_8);
			javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
			mac.init(new javax.crypto.spec.SecretKeySpec("key".getBytes(java.nio.charset.StandardCharsets.UTF_8), "HmacSHA256"));
			p("hash.hmac", hex(mac.doFinal(fox)) + " " + mac.getMacLength() + " " + mac.getAlgorithm());
		});
		c("base64", () -> {
			byte[] data = new byte[] {0, -1, 62, 63, -2, 100, 1};
			p("b64.enc", Base64.getEncoder().encodeToString(data) + " " + Base64.getUrlEncoder().encodeToString(data) + " " + Base64.getUrlEncoder().withoutPadding().encodeToString(data) + " " + Base64.getMimeEncoder().encodeToString(new byte[60]).length());
			p("b64.dec", Arrays.toString(Base64.getDecoder().decode("AP8+P/5kAQ==")) + " " + Arrays.toString(Base64.getUrlDecoder().decode("AP8-P_5kAQ")) + " " + new String(Base64.getMimeDecoder().decode("aGVs\r\nbG8="), java.nio.charset.StandardCharsets.UTF_8));
			try { Base64.getDecoder().decode("@@@"); p("b64.bad", "none"); } catch (IllegalArgumentException e) { p("b64.bad", e.getMessage()); }
		});
		c("hexFormat", () -> {
			byte[] data = new byte[] {0, -1, 62, 63, -2, 100, 1};
			p("hexFormat", java.util.HexFormat.of().formatHex(data) + " " + java.util.HexFormat.ofDelimiter(":").withUpperCase().formatHex(new byte[] {10, -86}) + " " + Arrays.toString(java.util.HexFormat.of().parseHex("0aff")) + " " + java.util.HexFormat.of().toHexDigits((byte) 0x3c));
			p("fmtByteHex", String.format("%02x %02X %x %o", (byte) -3, (byte) 10, (short) -1, (byte) -1));
		});
		return new ArrayList<>(OUT);
	}

	private static String hex(byte[] b) {
		StringBuilder sb = new StringBuilder();
		for (byte x : b) sb.append(Integer.toHexString((x & 0xff) | 0x100).substring(1));
		return sb.toString();
	}

	private static String tryAdd(List<Integer> l) {
		try { l.add(1); return "added"; } catch (UnsupportedOperationException e) { return "uoe"; }
	}

	private static String tryDiv(int a, int b) {
		try { return String.valueOf(a / b); } catch (ArithmeticException e) { return "AE:" + e.getMessage(); }
	}

	private static String tryExact(IntSupplier s) {
		try { return String.valueOf(s.getAsInt()); } catch (ArithmeticException e) { return "AE:" + e.getMessage(); }
	}

	public static void main(String[] args) {
		for (String line : run()) System.out.println(line);
	}
	static final class ObsHolder extends java.util.Observable {
		@SuppressWarnings("deprecation")
		void mark() { setChanged(); }
	}
}
