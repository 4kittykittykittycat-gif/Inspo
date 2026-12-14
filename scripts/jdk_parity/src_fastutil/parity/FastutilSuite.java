package parity;

import it.unimi.dsi.fastutil.Hash;
import it.unimi.dsi.fastutil.HashCommon;
import it.unimi.dsi.fastutil.Pair;
import it.unimi.dsi.fastutil.booleans.BooleanConsumer;
import it.unimi.dsi.fastutil.ints.AbstractIntCollection;
import it.unimi.dsi.fastutil.ints.AbstractIntIterator;
import it.unimi.dsi.fastutil.ints.Int2IntMap;
import it.unimi.dsi.fastutil.ints.Int2IntOpenHashMap;
import it.unimi.dsi.fastutil.ints.Int2ObjectAVLTreeMap;
import it.unimi.dsi.fastutil.ints.Int2ObjectMap;
import it.unimi.dsi.fastutil.ints.Int2ObjectMaps;
import it.unimi.dsi.fastutil.ints.Int2ObjectOpenHashMap;
import it.unimi.dsi.fastutil.ints.Int2ObjectRBTreeMap;
import it.unimi.dsi.fastutil.ints.Int2ObjectSortedMap;
import it.unimi.dsi.fastutil.ints.IntArrayFIFOQueue;
import it.unimi.dsi.fastutil.ints.IntArrayList;
import it.unimi.dsi.fastutil.ints.IntArrays;
import it.unimi.dsi.fastutil.ints.IntComparator;
import it.unimi.dsi.fastutil.ints.IntConsumer;
import it.unimi.dsi.fastutil.ints.IntIntPair;
import it.unimi.dsi.fastutil.ints.IntIterator;
import it.unimi.dsi.fastutil.ints.IntList;
import it.unimi.dsi.fastutil.ints.IntLists;
import it.unimi.dsi.fastutil.ints.IntOpenHashSet;
import it.unimi.dsi.fastutil.ints.IntRBTreeSet;
import it.unimi.dsi.fastutil.ints.IntSet;
import it.unimi.dsi.fastutil.ints.IntSets;
import it.unimi.dsi.fastutil.longs.AbstractLongIterator;
import it.unimi.dsi.fastutil.longs.AbstractLongSet;
import it.unimi.dsi.fastutil.longs.Long2IntOpenHashMap;
import it.unimi.dsi.fastutil.longs.Long2LongOpenHashMap;
import it.unimi.dsi.fastutil.longs.Long2ObjectMap;
import it.unimi.dsi.fastutil.longs.Long2ObjectOpenHashMap;
import it.unimi.dsi.fastutil.longs.LongArrayList;
import it.unimi.dsi.fastutil.longs.LongHeapPriorityQueue;
import it.unimi.dsi.fastutil.longs.LongIterator;
import it.unimi.dsi.fastutil.longs.LongOpenHashSet;
import it.unimi.dsi.fastutil.longs.LongSet;
import it.unimi.dsi.fastutil.objects.AbstractObjectCollection;
import it.unimi.dsi.fastutil.objects.AbstractObjectIterator;
import it.unimi.dsi.fastutil.objects.AbstractObjectSet;
import it.unimi.dsi.fastutil.objects.Object2BooleanOpenHashMap;
import it.unimi.dsi.fastutil.objects.Object2IntArrayMap;
import it.unimi.dsi.fastutil.objects.Object2IntLinkedOpenHashMap;
import it.unimi.dsi.fastutil.objects.Object2IntMap;
import it.unimi.dsi.fastutil.objects.Object2IntOpenHashMap;
import it.unimi.dsi.fastutil.objects.Object2LongOpenHashMap;
import it.unimi.dsi.fastutil.objects.Object2ObjectArrayMap;
import it.unimi.dsi.fastutil.objects.Object2ObjectLinkedOpenHashMap;
import it.unimi.dsi.fastutil.objects.Object2ObjectOpenCustomHashMap;
import it.unimi.dsi.fastutil.objects.Object2ObjectOpenHashMap;
import it.unimi.dsi.fastutil.objects.ObjectArrayFIFOQueue;
import it.unimi.dsi.fastutil.objects.ObjectArrayList;
import it.unimi.dsi.fastutil.objects.ObjectArrays;
import it.unimi.dsi.fastutil.objects.ObjectHeapPriorityQueue;
import it.unimi.dsi.fastutil.objects.ObjectIntPair;
import it.unimi.dsi.fastutil.objects.ObjectIterator;
import it.unimi.dsi.fastutil.objects.ObjectLinkedOpenHashSet;
import it.unimi.dsi.fastutil.objects.ObjectList;
import it.unimi.dsi.fastutil.objects.ObjectLists;
import it.unimi.dsi.fastutil.objects.ObjectOpenCustomHashSet;
import it.unimi.dsi.fastutil.objects.ObjectOpenHashSet;
import it.unimi.dsi.fastutil.objects.ObjectRBTreeSet;
import it.unimi.dsi.fastutil.objects.Reference2IntOpenHashMap;
import it.unimi.dsi.fastutil.objects.Reference2ObjectOpenHashMap;
import it.unimi.dsi.fastutil.objects.ReferenceArrayList;
import it.unimi.dsi.fastutil.objects.ReferenceOpenHashSet;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Consumer;

/**
 * fastutil half of the differential parity suite: the collections mods use most (counted over the
 * mod corpus) and the interfaces and abstract classes mods implement or extend. The bridge provides
 * fastutil; every line must match what the real fastutil jar (the version the game ships) prints on
 * a JVM. Hash containers iterate in an order the contract leaves open, so their contents are
 * printed sorted; linked, sorted and array-backed containers print in their own order.
 */
public final class FastutilSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + v);
	}

	private interface Check {
		void run() throws Throwable;
	}

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName());
		}
	}

	public static List<String> run(final Consumer<String> sink) {
		live = sink;
		try {
			return run();
		} finally {
			live = null;
		}
	}

	private static String sorted(final Collection<?> c) {
		final List<String> l = new ArrayList<>();
		for (Object o : c) l.add(String.valueOf(o));
		l.sort(null);
		return l.toString();
	}

	private static String sortedMap(final Map<?, ?> m) {
		final TreeMap<String, String> t = new TreeMap<>();
		for (Map.Entry<?, ?> e : m.entrySet()) t.put(String.valueOf(e.getKey()), String.valueOf(e.getValue()));
		return t.toString();
	}

	// ---- types mods write against fastutil ----

	/** Implements the interface directly: only hasNext and nextInt. */
	static final class Countdown implements IntIterator {
		private int n;

		Countdown(final int n) {
			this.n = n;
		}

		@Override
		public boolean hasNext() {
			return n > 0;
		}

		@Override
		public int nextInt() {
			if (n <= 0) throw new NoSuchElementException();
			return n--;
		}
	}

	static final class LongRange extends AbstractLongIterator {
		private long cur;
		private final long end;

		LongRange(final long from, final long end) {
			this.cur = from;
			this.end = end;
		}

		@Override
		public boolean hasNext() {
			return cur < end;
		}

		@Override
		public long nextLong() {
			if (cur >= end) throw new NoSuchElementException();
			return cur++;
		}
	}

	static final class DirectLongs implements LongIterator {
		private int i;
		private final long[] a;

		DirectLongs(final long... a) {
			this.a = a;
		}

		@Override
		public boolean hasNext() {
			return i < a.length;
		}

		@Override
		public long nextLong() {
			return a[i++];
		}
	}

	static final class IntRange extends AbstractIntIterator {
		private int cur;
		private final int end;

		IntRange(final int from, final int end) {
			this.cur = from;
			this.end = end;
		}

		@Override
		public boolean hasNext() {
			return cur < end;
		}

		@Override
		public int nextInt() {
			return cur++;
		}
	}

	static final class Letters extends AbstractObjectIterator<String> {
		private int i;
		private final String s;

		Letters(final String s) {
			this.s = s;
		}

		@Override
		public boolean hasNext() {
			return i < s.length();
		}

		@Override
		public String next() {
			if (i >= s.length()) throw new NoSuchElementException();
			return String.valueOf(s.charAt(i++));
		}
	}

	static final class Evens extends AbstractIntCollection {
		private final int n;

		Evens(final int n) {
			this.n = n;
		}

		@Override
		public IntIterator iterator() {
			return new IntIterator() {
				int k;

				@Override
				public boolean hasNext() {
					return k < n;
				}

				@Override
				public int nextInt() {
					return 2 * k++;
				}
			};
		}

		@Override
		public int size() {
			return n;
		}
	}

	static final class Words extends AbstractObjectCollection<String> {
		private final String[] w;

		Words(final String... w) {
			this.w = w;
		}

		@Override
		public ObjectIterator<String> iterator() {
			return new Letters2(w);
		}

		@Override
		public int size() {
			return w.length;
		}
	}

	static final class Letters2 extends AbstractObjectIterator<String> {
		private int i;
		private final String[] w;

		Letters2(final String[] w) {
			this.w = w;
		}

		@Override
		public boolean hasNext() {
			return i < w.length;
		}

		@Override
		public String next() {
			return w[i++];
		}
	}

	static final class Pair2Set extends AbstractObjectSet<String> {
		private final String a;
		private final String b;

		Pair2Set(final String a, final String b) {
			this.a = a;
			this.b = b;
		}

		@Override
		public ObjectIterator<String> iterator() {
			return new Letters2(new String[] { a, b });
		}

		@Override
		public int size() {
			return 2;
		}
	}

	static final class SmallLongs extends AbstractLongSet {
		private final LongArrayList backing = new LongArrayList();

		@Override
		public boolean add(final long k) {
			if (backing.contains(k)) return false;
			backing.add(k);
			return true;
		}

		@Override
		public boolean remove(final long k) {
			return backing.rem(k);
		}

		@Override
		public LongIterator iterator() {
			return backing.iterator();
		}

		@Override
		public int size() {
			return backing.size();
		}
	}

	/** A list subclass that upper-cases what add receives. */
	static final class Shouting extends ObjectArrayList<String> {
		@Override
		public boolean add(final String s) {
			return super.add(s.toUpperCase());
		}
	}

	static final class CountingRefs extends ReferenceArrayList<Object> {
		int gets;

		@Override
		public Object get(final int i) {
			gets++;
			return super.get(i);
		}
	}

	static final class Ci implements Hash.Strategy<String> {
		@Override
		public int hashCode(final String s) {
			return s == null ? 0 : s.toLowerCase().hashCode();
		}

		@Override
		public boolean equals(final String a, final String b) {
			return a == null ? b == null : b != null && a.equalsIgnoreCase(b);
		}
	}

	static final class MinFirst extends LongHeapPriorityQueue {
		int enqueued;

		@Override
		public void enqueue(final long x) {
			enqueued++;
			super.enqueue(x);
		}
	}

	public static List<String> run() {
		OUT.clear();

		// ---- iterators mods implement ----
		c("it.countdownNext", () -> {
			final Countdown it = new Countdown(3);
			final Iterator<Integer> boxed = it;
			p("it.countdownNext", boxed.next() + " " + it.nextInt() + " " + it.hasNext());
		});
		c("it.countdownForEach", () -> {
			final StringBuilder b = new StringBuilder();
			new Countdown(4).forEachRemaining((IntConsumer) v -> b.append(v).append(','));
			p("it.countdownForEach", b);
		});
		c("it.countdownForEachBoxed", () -> {
			final List<Integer> got = new ArrayList<>();
			final Iterator<Integer> it = new Countdown(3);
			it.forEachRemaining(got::add);
			p("it.countdownForEachBoxed", got);
		});
		c("it.countdownSkip", () -> {
			final Countdown it = new Countdown(5);
			p("it.countdownSkip", it.skip(2) + " " + it.nextInt() + " " + it.skip(10) + " " + it.hasNext());
		});
		c("it.countdownSkipNeg", () -> p("it.countdownSkipNeg", new Countdown(2).skip(-1)));
		c("it.longRange", () -> {
			final LongRange r = new LongRange(5, 9);
			final Iterator<Long> boxed = r;
			p("it.longRange", boxed.next() + " " + r.nextLong() + " " + r.skip(1) + " " + r.nextLong() + " " + r.hasNext());
		});
		c("it.longRangeForEach", () -> {
			final long[] sum = { 0 };
			new LongRange(1, 5).forEachRemaining((java.util.function.LongConsumer) v -> sum[0] += v);
			p("it.longRangeForEach", sum[0]);
		});
		c("it.directLongs", () -> {
			final DirectLongs d = new DirectLongs(7L, 1L << 40, -3L);
			final List<Long> got = new ArrayList<>();
			d.forEachRemaining((Consumer<Long>) got::add);
			p("it.directLongs", got);
		});
		c("it.directLongsNext", () -> {
			final Iterator<Long> d = new DirectLongs(42L, 43L);
			p("it.directLongsNext", d.next() + " " + d.next().getClass().getSimpleName() + " " + d.hasNext());
		});
		c("it.intRange", () -> {
			final IntRange r = new IntRange(0, 6);
			final StringBuilder b = new StringBuilder();
			while (r.hasNext()) b.append(r.next());
			p("it.intRange", b);
		});
		c("it.letters", () -> {
			final Letters l = new Letters("abcde");
			p("it.letters", l.next() + " " + l.skip(2) + " " + l.next() + " " + l.hasNext());
		});
		c("it.lettersForEach", () -> {
			final StringBuilder b = new StringBuilder();
			new Letters("xyz").forEachRemaining(b::append);
			p("it.lettersForEach", b);
		});

		// ---- abstract collections mods extend ----
		c("col.evens", () -> {
			final Evens e = new Evens(4);
			p("col.evens", e + " " + e.size() + " " + e.contains(4) + " " + e.contains(5) + " " + Arrays.toString(e.toIntArray()) + " " + e.isEmpty());
		});
		c("col.evensBoxedContains", () -> {
			final Collection<Integer> e = new Evens(3);
			p("col.evensBoxedContains", e.contains(Integer.valueOf(2)) + " " + e.contains(null) + " " + e.containsAll(List.of(0, 4)));
		});
		c("col.evensAdd", () -> p("col.evensAdd", new Evens(1).add(3)));
		c("col.evensStream", () -> p("col.evensStream", new Evens(5).intStream().sum() + " " + new Evens(3).stream().map(String::valueOf).reduce("", String::concat)));
		c("col.words", () -> {
			final Words w = new Words("b", "a", "c");
			p("col.words", w + " " + w.contains("a") + " " + Arrays.toString(w.toArray()) + " " + Arrays.toString(w.toArray(new String[0])));
		});
		c("col.pairSet", () -> {
			final Pair2Set s = new Pair2Set("x", "y");
			p("col.pairSet", s.equals(new java.util.HashSet<>(List.of("y", "x"))) + " " + (s.hashCode() == ("x".hashCode() + "y".hashCode())) + " " + s.contains("y"));
		});
		c("col.smallLongs", () -> {
			final SmallLongs s = new SmallLongs();
			s.add(3);
			s.add(9);
			s.add(3);
			final LongSet as = s;
			p("col.smallLongs", s.size() + " " + as.contains(9L) + " " + s.rem(3) + " " + s.size() + " " + s.equals(LongOpenHashSet.of(9L)) + " " + s);
		});

		// ---- subclassed lists ----
		c("list.shouting", () -> {
			final Shouting s = new Shouting();
			s.add("a");
			s.add(0, "b");
			p("list.shouting", s + " " + s.size() + " " + s.get(1));
		});
		c("list.countingRefs", () -> {
			final CountingRefs r = new CountingRefs();
			r.add("p");
			r.add("q");
			final Object first = r.get(0);
			p("list.countingRefs", first + " " + r.gets + " " + r.size() + " " + r.indexOf("q"));
		});

		// ---- ObjectArrayList ----
		c("oal.basic", () -> {
			final ObjectArrayList<String> l = new ObjectArrayList<>();
			l.add("c");
			l.add("a");
			l.add("b");
			l.sort(null);
			p("oal.basic", l + " " + l.size() + " " + l.indexOf("b") + " " + l.remove(0) + " " + l);
		});
		c("oal.wrap", () -> {
			final String[] a = { "x", "y", "z" };
			final ObjectArrayList<String> l = ObjectArrayList.wrap(a);
			l.set(1, "Y");
			p("oal.wrap", a[1] + " " + l.size() + " " + l.elements().length);
		});
		c("oal.of", () -> p("oal.of", ObjectArrayList.of("p", "q") + " " + new ObjectArrayList<>(List.of(1, 2, 3)).subList(1, 3)));
		c("oal.sizeGrow", () -> {
			final ObjectArrayList<String> l = new ObjectArrayList<>();
			l.size(3);
			p("oal.sizeGrow", l + " " + l.size());
		});
		c("oal.removeIf", () -> {
			final ObjectArrayList<Integer> l = new ObjectArrayList<>(List.of(1, 2, 3, 4, 5));
			l.removeIf(x -> x % 2 == 0);
			p("oal.removeIf", l);
		});
		c("oal.listIterator", () -> {
			final ObjectArrayList<String> l = ObjectArrayList.of("a", "b", "c");
			final ListIterator2 r = new ListIterator2(l);
			p("oal.listIterator", r.run());
		});
		c("oal.equalsHash", () -> {
			final ObjectArrayList<String> l = ObjectArrayList.of("a", "b");
			p("oal.equalsHash", l.equals(List.of("a", "b")) + " " + (l.hashCode() == List.of("a", "b").hashCode()) + " " + l.equals(ObjectArrayList.of("b", "a")));
		});
		c("oal.getOob", () -> p("oal.getOob", new ObjectArrayList<String>().get(0)));
		c("oal.unstableSort", () -> {
			final ObjectArrayList<String> l = ObjectArrayList.of("bb", "a", "ccc");
			l.unstableSort(Comparator.comparingInt(String::length));
			p("oal.unstableSort", l);
		});
		c("ral.identity", () -> {
			final ReferenceArrayList<String> l = new ReferenceArrayList<>();
			final String a = new String("k");
			l.add(a);
			p("ral.identity", l.contains(a) + " " + l.contains(new String("k")) + " " + l.indexOf(new String("k")));
		});

		// ---- IntArrayList / LongArrayList ----
		c("ial.basic", () -> {
			final IntArrayList l = new IntArrayList();
			l.add(5);
			l.add(1);
			l.add(3);
			p("ial.basic", l + " " + l.getInt(0) + " " + l.indexOf(3) + " " + l.removeInt(1) + " " + l + " " + l.rem(5) + " " + l);
		});
		c("ial.sort", () -> {
			final IntArrayList l = IntArrayList.of(4, -2, 9, 0);
			l.sort(null);
			final IntArrayList r = IntArrayList.of(4, -2, 9, 0);
			r.sort((IntComparator) (a, b) -> Integer.compare(b, a));
			p("ial.sort", l + " " + r);
		});
		c("ial.toArray", () -> p("ial.toArray", Arrays.toString(IntArrayList.of(1, 2, 3).toIntArray()) + " " + IntArrayList.wrap(new int[] { 7, 8, 9 }, 2)));
		c("ial.boxed", () -> {
			final List<Integer> l = new IntArrayList(List.of(3, 1, 2));
			l.add(4);
			p("ial.boxed", l.get(0).getClass().getSimpleName() + " " + l.contains(4) + " " + l.remove(Integer.valueOf(1)) + " " + l);
		});
		c("ial.forEach", () -> {
			final StringBuilder b = new StringBuilder();
			IntArrayList.of(9, 8, 7).forEach((IntConsumer) v -> b.append(v));
			p("ial.forEach", b);
		});
		c("ial.iterator", () -> {
			final IntIterator it = IntArrayList.of(1, 2, 3).iterator();
			p("ial.iterator", it.nextInt() + " " + it.skip(1) + " " + it.nextInt() + " " + it.hasNext());
		});
		c("ial.removeOob", () -> p("ial.removeOob", new IntArrayList().removeInt(0)));
		c("ial.equals", () -> p("ial.equals", IntArrayList.of(1, 2).equals(List.of(1, 2)) + " " + IntArrayList.of(1, 2).hashCode() + " " + IntArrayList.of(1, 2).compareTo(IntArrayList.of(1, 3))));
		c("lal.basic", () -> {
			final LongArrayList l = new LongArrayList();
			l.add(1L << 33);
			l.add(-1L);
			p("lal.basic", l + " " + l.getLong(0) + " " + l.contains(-1L) + " " + Arrays.toString(l.toLongArray()));
		});
		c("ilists", () -> p("ilists", IntLists.emptyList() + " " + IntLists.singleton(4) + " " + IntList.of(1, 2, 3).size()));
		c("ilists.immutableAdd", () -> p("ilists.immutableAdd", IntList.of(1).add(2)));

		// ---- Int2ObjectOpenHashMap ----
		c("i2o.basic", () -> {
			final Int2ObjectOpenHashMap<String> m = new Int2ObjectOpenHashMap<>();
			m.put(1, "a");
			m.put(2, "b");
			p("i2o.basic", m.get(1) + " " + m.get(3) + " " + m.containsKey(2) + " " + m.size() + " " + m.remove(1) + " " + m.size() + " " + m.put(2, "B"));
		});
		c("i2o.default", () -> {
			final Int2ObjectOpenHashMap<String> m = new Int2ObjectOpenHashMap<>();
			m.defaultReturnValue("none");
			p("i2o.default", m.get(5) + " " + m.defaultReturnValue() + " " + m.getOrDefault(5, "x"));
		});
		c("i2o.compute", () -> {
			final Int2ObjectOpenHashMap<List<String>> m = new Int2ObjectOpenHashMap<>();
			m.computeIfAbsent(3, k -> new ArrayList<>()).add("x");
			m.computeIfAbsent(3, k -> new ArrayList<>()).add("y");
			p("i2o.compute", m.get(3) + " " + m.size());
		});
		c("i2o.entries", () -> {
			final Int2ObjectOpenHashMap<String> m = new Int2ObjectOpenHashMap<>();
			for (int i = 0; i < 5; i++) m.put(i * 7, "v" + i);
			final TreeMap<Integer, String> t = new TreeMap<>();
			for (Int2ObjectMap.Entry<String> e : m.int2ObjectEntrySet()) t.put(e.getIntKey(), e.getValue());
			final TreeMap<Integer, String> f = new TreeMap<>();
			final ObjectIterator<Int2ObjectMap.Entry<String>> it = Int2ObjectMaps.fastIterator(m);
			while (it.hasNext()) {
				final Int2ObjectMap.Entry<String> e = it.next();
				f.put(e.getIntKey(), e.getValue());
			}
			p("i2o.entries", t + " " + t.equals(f));
		});
		c("i2o.keys", () -> {
			final Int2ObjectOpenHashMap<String> m = new Int2ObjectOpenHashMap<>();
			m.put(3, "c");
			m.put(1, "a");
			final int[] keys = m.keySet().toIntArray();
			Arrays.sort(keys);
			p("i2o.keys", Arrays.toString(keys) + " " + sorted(m.values()) + " " + m.keySet().contains(3));
		});
		c("i2o.toString", () -> {
			final Int2ObjectOpenHashMap<String> m = new Int2ObjectOpenHashMap<>();
			m.put(4, "d");
			p("i2o.toString", m + " " + new Int2ObjectOpenHashMap<String>());
		});
		c("i2o.forEach", () -> {
			final Int2ObjectOpenHashMap<String> m = new Int2ObjectOpenHashMap<>();
			m.put(1, "x");
			m.put(2, "y");
			final TreeMap<Integer, String> t = new TreeMap<>();
			m.forEach((k, v) -> t.put(k, v));
			p("i2o.forEach", t);
		});
		c("i2o.merge", () -> {
			final Int2ObjectOpenHashMap<String> m = new Int2ObjectOpenHashMap<>();
			m.merge(1, "a", String::concat);
			m.merge(1, "b", String::concat);
			p("i2o.merge", m.get(1) + " " + m.putIfAbsent(1, "z") + " " + m.putIfAbsent(2, "z") + " " + m.get(2));
		});
		c("i2o.emptyMap", () -> p("i2o.emptyMap", Int2ObjectMaps.emptyMap().size() + " " + Int2ObjectMaps.emptyMap().get(1)));

		// ---- Object2IntOpenHashMap ----
		c("o2i.basic", () -> {
			final Object2IntOpenHashMap<String> m = new Object2IntOpenHashMap<>();
			m.put("a", 1);
			p("o2i.basic", m.getInt("a") + " " + m.getInt("b") + " " + m.addTo("a", 5) + " " + m.getInt("a") + " " + m.addTo("c", 2) + " " + m.getInt("c"));
		});
		c("o2i.default", () -> {
			final Object2IntOpenHashMap<String> m = new Object2IntOpenHashMap<>();
			m.defaultReturnValue(-1);
			p("o2i.default", m.getInt("x") + " " + m.addTo("x", 1) + " " + m.getInt("x") + " " + m.removeInt("x") + " " + m.removeInt("x"));
		});
		c("o2i.entries", () -> {
			final Object2IntOpenHashMap<String> m = new Object2IntOpenHashMap<>();
			m.put("p", 3);
			m.put("q", 4);
			final TreeMap<String, Integer> t = new TreeMap<>();
			for (Object2IntMap.Entry<String> e : m.object2IntEntrySet()) t.put(e.getKey(), e.getIntValue());
			p("o2i.entries", t + " " + m.containsValue(4) + " " + m.values().intStream().sum());
		});
		c("o2i.merge", () -> {
			final Object2IntOpenHashMap<String> m = new Object2IntOpenHashMap<>();
			m.mergeInt("k", 2, Integer::sum);
			m.mergeInt("k", 3, Integer::sum);
			p("o2i.merge", m.getInt("k") + " " + m.computeIfAbsent("n", (String s) -> s.length() * 10) + " " + m.getOrDefault("zz", 9));
		});
		c("o2i.boxedGet", () -> {
			final Object2IntOpenHashMap<String> m = new Object2IntOpenHashMap<>();
			m.put("a", 7);
			final Map<String, Integer> b = m;
			p("o2i.boxedGet", b.get("a") + " " + b.get("missing") + " " + b.containsKey("a"));
		});
		c("o2i.toString", () -> {
			final Object2IntOpenHashMap<String> m = new Object2IntOpenHashMap<>();
			m.put("z", 26);
			p("o2i.toString", m);
		});
		c("o2i.linked", () -> {
			final Object2IntLinkedOpenHashMap<String> m = new Object2IntLinkedOpenHashMap<>();
			m.put("c", 3);
			m.put("a", 1);
			m.put("b", 2);
			p("o2i.linked", m + " " + m.firstKey() + " " + m.lastKey());
		});
		c("o2i.arrayMap", () -> {
			final Object2IntArrayMap<String> m = new Object2IntArrayMap<>();
			m.put("y", 1);
			m.put("x", 2);
			p("o2i.arrayMap", m + " " + m.getInt("x"));
		});

		// ---- other maps ----
		c("l2o.basic", () -> {
			final Long2ObjectOpenHashMap<String> m = new Long2ObjectOpenHashMap<>();
			m.put(1L << 40, "far");
			m.put(-5L, "neg");
			final TreeMap<Long, String> t = new TreeMap<>();
			for (Long2ObjectMap.Entry<String> e : m.long2ObjectEntrySet()) t.put(e.getLongKey(), e.getValue());
			p("l2o.basic", m.get(1L << 40) + " " + m.get(0L) + " " + t + " " + m.remove(-5L) + " " + m.size());
		});
		c("l2o.keyIterator", () -> {
			final Long2ObjectOpenHashMap<String> m = new Long2ObjectOpenHashMap<>();
			m.put(9L, "n");
			final LongIterator it = m.keySet().iterator();
			p("l2o.keyIterator", it.nextLong() + " " + it.hasNext());
		});
		c("i2i.basic", () -> {
			final Int2IntOpenHashMap m = new Int2IntOpenHashMap();
			m.put(1, 10);
			m.addTo(1, 5);
			m.addTo(2, 1);
			m.defaultReturnValue(-1);
			p("i2i.basic", m.get(1) + " " + m.get(2) + " " + m.get(3) + " " + m.getOrDefault(3, 0) + " " + m.remove(1) + " " + m.size());
		});
		c("i2i.entries", () -> {
			final Int2IntOpenHashMap m = new Int2IntOpenHashMap();
			m.put(2, 4);
			m.put(3, 9);
			int s = 0;
			for (Int2IntMap.Entry e : m.int2IntEntrySet()) s += e.getIntKey() * e.getIntValue();
			p("i2i.entries", s + " " + m);
		});
		c("l2l.basic", () -> {
			final Long2LongOpenHashMap m = new Long2LongOpenHashMap();
			m.put(1L, 100L);
			m.addTo(1L, 1L);
			p("l2l.basic", m.get(1L) + " " + m.get(2L) + " " + m.containsKey(1L));
		});
		c("l2i.basic", () -> {
			final Long2IntOpenHashMap m = new Long2IntOpenHashMap();
			m.put(5L, 1);
			m.defaultReturnValue(-7);
			p("l2i.basic", m.get(5L) + " " + m.get(6L) + " " + m.addTo(5L, 2) + " " + m.get(5L));
		});
		c("o2l.basic", () -> {
			final Object2LongOpenHashMap<String> m = new Object2LongOpenHashMap<>();
			m.put("t", 1L << 35);
			p("o2l.basic", m.getLong("t") + " " + m.getLong("u") + " " + m.addTo("t", 1L) + " " + m.getLong("t"));
		});
		c("o2b.basic", () -> {
			final Object2BooleanOpenHashMap<String> m = new Object2BooleanOpenHashMap<>();
			m.put("on", true);
			m.defaultReturnValue(true);
			p("o2b.basic", m.getBoolean("on") + " " + m.getBoolean("off") + " " + m.size() + " " + m.removeBoolean("on") + " " + m.size());
		});
		c("o2o.basic", () -> {
			final Object2ObjectOpenHashMap<String, String> m = new Object2ObjectOpenHashMap<>();
			m.put("k", "v");
			m.defaultReturnValue("d");
			p("o2o.basic", m.get("k") + " " + m.get("x") + " " + m.getOrDefault("x", "g") + " " + m.containsKey("x") + " " + sortedMap(m));
		});
		c("o2o.linked", () -> {
			final Object2ObjectLinkedOpenHashMap<String, Integer> m = new Object2ObjectLinkedOpenHashMap<>();
			m.put("b", 2);
			m.put("a", 1);
			m.put("c", 3);
			m.putAndMoveToFirst("c", 30);
			m.getAndMoveToLast("b");
			p("o2o.linked", m + " " + m.firstKey() + " " + m.lastKey() + " " + m.removeFirst() + " " + m);
		});
		c("o2o.arrayMap", () -> {
			final Object2ObjectArrayMap<String, String> m = new Object2ObjectArrayMap<>();
			m.put("2", "two");
			m.put("1", "one");
			m.put("2", "TWO");
			p("o2o.arrayMap", m + " " + m.size());
		});
		c("o2o.custom", () -> {
			final Object2ObjectOpenCustomHashMap<String, Integer> m = new Object2ObjectOpenCustomHashMap<>(new Ci());
			m.put("Hello", 1);
			m.put("HELLO", 2);
			p("o2o.custom", m.size() + " " + m.get("hello") + " " + m.containsKey("hElLo") + " " + m.keySet().iterator().next());
		});
		c("r2o.identity", () -> {
			final Reference2ObjectOpenHashMap<String, String> m = new Reference2ObjectOpenHashMap<>();
			final String k = new String("key");
			m.put(k, "v");
			p("r2o.identity", m.get(k) + " " + m.get(new String("key")) + " " + m.containsKey(k) + " " + m.size());
		});
		c("r2i.identity", () -> {
			final Reference2IntOpenHashMap<Object> m = new Reference2IntOpenHashMap<>();
			final Object k = new Object();
			m.put(k, 4);
			p("r2i.identity", m.getInt(k) + " " + m.getInt(new Object()) + " " + m.size());
		});

		// ---- sorted maps ----
		c("i2oRb.order", () -> {
			final Int2ObjectRBTreeMap<String> m = new Int2ObjectRBTreeMap<>();
			m.put(5, "e");
			m.put(1, "a");
			m.put(3, "c");
			p("i2oRb.order", m + " " + m.firstIntKey() + " " + m.lastIntKey() + " " + m.headMap(3) + " " + m.tailMap(3) + " " + m.subMap(2, 6));
		});
		c("i2oAvl.order", () -> {
			final Int2ObjectSortedMap<String> m = new Int2ObjectAVLTreeMap<>();
			m.put(-1, "n");
			m.put(10, "t");
			p("i2oAvl.order", m.keySet() + " " + m.values() + " " + m.firstIntKey());
		});
		c("i2oRb.emptyFirst", () -> p("i2oRb.emptyFirst", new Int2ObjectRBTreeMap<String>().firstIntKey()));

		// ---- sets ----
		c("ios.basic", () -> {
			final IntOpenHashSet s = new IntOpenHashSet();
			s.add(3);
			s.add(1);
			s.add(3);
			final int[] a = s.toIntArray();
			Arrays.sort(a);
			p("ios.basic", s.size() + " " + s.contains(1) + " " + s.remove(1) + " " + s.remove(1) + " " + Arrays.toString(a));
		});
		c("ios.of", () -> p("ios.of", IntSet.of(4, 5).size() + " " + IntSets.emptySet() + " " + IntSets.singleton(2)));
		c("ios.unmodifiable", () -> p("ios.unmodifiable", IntSets.unmodifiable(new IntOpenHashSet(new int[] { 1 })).add(2)));
		c("los.basic", () -> {
			final LongOpenHashSet s = new LongOpenHashSet();
			s.add(1L << 50);
			s.add(2L);
			final long[] a = s.toLongArray();
			Arrays.sort(a);
			p("los.basic", Arrays.toString(a) + " " + s.contains(2L) + " " + s.contains(3L));
		});
		c("los.iterator", () -> {
			final LongOpenHashSet s = new LongOpenHashSet();
			s.add(11L);
			final LongIterator it = s.iterator();
			final long v = it.nextLong();
			it.remove();
			p("los.iterator", v + " " + s.isEmpty());
		});
		c("oos.basic", () -> {
			final ObjectOpenHashSet<String> s = new ObjectOpenHashSet<>(List.of("b", "a"));
			s.add("c");
			p("oos.basic", sorted(s) + " " + s.contains("a") + " " + s.remove("a") + " " + s.size());
		});
		c("oos.custom", () -> {
			final ObjectOpenCustomHashSet<String> s = new ObjectOpenCustomHashSet<>(new Ci());
			s.add("Abc");
			s.add("aBC");
			p("oos.custom", s.size() + " " + s.contains("ABC") + " " + s.iterator().next());
		});
		c("rs.identity", () -> {
			final ReferenceOpenHashSet<String> s = new ReferenceOpenHashSet<>();
			final String a = new String("same");
			s.add(a);
			s.add(new String("same"));
			p("rs.identity", s.size() + " " + s.contains(a));
		});
		c("ols.order", () -> {
			final ObjectLinkedOpenHashSet<String> s = new ObjectLinkedOpenHashSet<>();
			s.add("b");
			s.add("a");
			s.add("c");
			s.addAndMoveToFirst("c");
			p("ols.order", s + " " + s.first() + " " + s.last() + " " + s.removeFirst() + " " + s.removeLast() + " " + s);
		});
		c("ols.emptyFirst", () -> p("ols.emptyFirst", new ObjectLinkedOpenHashSet<String>().first()));
		c("irb.order", () -> {
			final IntRBTreeSet s = new IntRBTreeSet(new int[] { 5, 1, 4 });
			p("irb.order", s + " " + s.firstInt() + " " + s.lastInt() + " " + s.headSet(4) + " " + s.tailSet(4));
		});
		c("orb.order", () -> {
			final ObjectRBTreeSet<String> s = new ObjectRBTreeSet<>(Comparator.reverseOrder());
			s.add("a");
			s.add("c");
			s.add("b");
			p("orb.order", s + " " + s.first());
		});

		// ---- queues ----
		c("ififo.basic", () -> {
			final IntArrayFIFOQueue q = new IntArrayFIFOQueue();
			q.enqueue(1);
			q.enqueue(2);
			q.enqueueFirst(0);
			p("ififo.basic", q.size() + " " + q.firstInt() + " " + q.lastInt() + " " + q.dequeueInt() + " " + q.dequeueLastInt() + " " + q.size());
		});
		c("ififo.empty", () -> p("ififo.empty", new IntArrayFIFOQueue().dequeueInt()));
		c("ofifo.basic", () -> {
			final ObjectArrayFIFOQueue<String> q = new ObjectArrayFIFOQueue<>();
			q.enqueue("a");
			q.enqueue("b");
			p("ofifo.basic", q.first() + " " + q.dequeue() + " " + q.size() + " " + q.isEmpty());
		});
		c("lheap.basic", () -> {
			final MinFirst q = new MinFirst();
			q.enqueue(5);
			q.enqueue(1);
			q.enqueue(3);
			p("lheap.basic", q.firstLong() + " " + q.dequeueLong() + " " + q.dequeueLong() + " " + q.size() + " " + q.enqueued);
		});
		c("oheap.cmp", () -> {
			final ObjectHeapPriorityQueue<String> q = new ObjectHeapPriorityQueue<>(Comparator.comparingInt(String::length));
			q.enqueue("ccc");
			q.enqueue("a");
			q.enqueue("bb");
			p("oheap.cmp", q.dequeue() + " " + q.dequeue() + " " + q.first() + " " + q.size());
		});

		// ---- helpers and pairs ----
		c("hc.mix", () -> p("hc.mix", HashCommon.mix(1) + " " + HashCommon.mix(-123456789) + " " + HashCommon.mix(1L) + " " + HashCommon.mix(Long.MIN_VALUE)));
		c("hc.sizes", () -> p("hc.sizes", HashCommon.arraySize(10, 0.75f) + " " + HashCommon.nextPowerOfTwo(17) + " " + HashCommon.nextPowerOfTwo(1L << 33) + " " + HashCommon.maxFill(16, 0.75f) + " " + HashCommon.murmurHash3(42) + " " + HashCommon.murmurHash3(42L)));
		c("arr.sort", () -> {
			final int[] a = { 3, -1, 2 };
			IntArrays.quickSort(a);
			final Integer[] o = { 3, 1, 2 };
			ObjectArrays.quickSort(o, Comparator.reverseOrder());
			p("arr.sort", Arrays.toString(a) + " " + Arrays.toString(o) + " " + ObjectArrays.EMPTY_ARRAY.length + " " + IntArrays.EMPTY_ARRAY.length);
		});
		c("pair.basic", () -> {
			final IntIntPair ip = IntIntPair.of(1, 2);
			final ObjectIntPair<String> op = ObjectIntPair.of("k", 3);
			final Pair<String, Integer> pp = Pair.of("l", 4);
			p("pair.basic", ip.leftInt() + " " + ip.rightInt() + " " + op.left() + " " + op.rightInt() + " " + pp.left() + " " + pp.right() + " " + pp.first() + " " + pp.second() + " " + ip + " " + pp + " " + ip.equals(IntIntPair.of(1, 2)));
		});
		c("bool.consumer", () -> {
			final StringBuilder b = new StringBuilder();
			final BooleanConsumer bc = v -> b.append(v ? 'T' : 'F');
			bc.accept(true);
			bc.accept(false);
			final Consumer<Boolean> boxed = bc;
			boxed.accept(Boolean.TRUE);
			p("bool.consumer", b);
		});
		c("int.consumerAndThen", () -> {
			final StringBuilder b = new StringBuilder();
			final IntConsumer a = v -> b.append('a').append(v);
			final IntConsumer both = a.andThen((IntConsumer) v -> b.append('b').append(v));
			both.accept(5);
			p("int.consumerAndThen", b);
		});
		c("int.comparator", () -> {
			final IntComparator cmp = (x, y) -> Integer.compare(y, x);
			final Comparator<Integer> boxed = cmp;
			p("int.comparator", cmp.compare(1, 2) + " " + boxed.compare(1, 2) + " " + cmp.reversed().compare(1, 2));
		});
		c("olists", () -> {
			final ObjectList<String> u = ObjectLists.unmodifiable(ObjectArrayList.of("x"));
			p("olists", ObjectLists.emptyList() + " " + ObjectLists.singleton("s") + " " + u.get(0));
		});
		c("olists.unmodifiableAdd", () -> p("olists.unmodifiableAdd", ObjectLists.unmodifiable(ObjectArrayList.of("x")).add("y")));
		return OUT;
	}

	/** Walks a list iterator both ways and edits through it. */
	static final class ListIterator2 {
		private final ObjectArrayList<String> l;

		ListIterator2(final ObjectArrayList<String> l) {
			this.l = l;
		}

		String run() {
			final java.util.ListIterator<String> it = l.listIterator(1);
			final StringBuilder b = new StringBuilder();
			b.append(it.next()).append(it.nextIndex()).append(it.previous()).append(it.previousIndex());
			it.set("B");
			it.add("n");
			b.append(' ').append(l);
			return b.toString();
		}
	}

	public static void main(final String[] args) {
		for (String line : run()) System.out.println(line);
	}
}
