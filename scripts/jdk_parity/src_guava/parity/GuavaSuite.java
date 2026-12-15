package parity;

import com.google.common.base.CaseFormat;
import com.google.common.cache.Cache;
import com.google.common.cache.CacheBuilder;
import com.google.common.cache.CacheLoader;
import com.google.common.cache.LoadingCache;
import com.google.common.cache.RemovalListener;
import com.google.common.util.concurrent.UncheckedExecutionException;
import com.google.common.base.Joiner;
import com.google.common.base.MoreObjects;
import com.google.common.base.Preconditions;
import com.google.common.base.Splitter;
import com.google.common.base.Strings;
import com.google.common.base.Supplier;
import com.google.common.base.Suppliers;
import com.google.common.collect.ArrayListMultimap;
import com.google.common.collect.BiMap;
import com.google.common.collect.ComparisonChain;
import com.google.common.collect.HashBasedTable;
import com.google.common.collect.HashBiMap;
import com.google.common.collect.HashMultiset;
import com.google.common.collect.ImmutableList;
import com.google.common.collect.ImmutableMap;
import com.google.common.collect.ImmutableSet;
import com.google.common.collect.ImmutableSortedMap;
import com.google.common.collect.Iterables;
import com.google.common.collect.Iterators;
import com.google.common.collect.LinkedHashMultimap;
import com.google.common.collect.Lists;
import com.google.common.collect.Maps;
import com.google.common.collect.Multimap;
import com.google.common.collect.Multiset;
import com.google.common.collect.Ordering;
import com.google.common.collect.Range;
import com.google.common.collect.Sets;
import com.google.common.collect.Table;
import com.google.common.collect.TreeMultimap;
import com.google.common.hash.Funnels;
import com.google.common.hash.HashCode;
import com.google.common.hash.Hasher;
import com.google.common.hash.Hashing;
import com.google.common.primitives.Doubles;
import com.google.common.primitives.Ints;
import com.google.common.primitives.Longs;
import com.google.common.reflect.TypeToken;
import java.lang.reflect.Type;
import java.lang.reflect.TypeVariable;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Consumer;

/**
 * Guava half of the differential parity suite. Mods reach Guava through the bridge facade, so
 * every line here must match what the real Guava 33.6 prints on a JVM. Avoids hash-ordered output.
 */
public final class GuavaSuite {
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

	public static List<String> run(final Consumer<String> sink) {
		live = sink;
		try {
			return run();
		} finally {
			live = null;
		}
	}

	private interface Pair<K, V> {}
	private static class Container<T> implements Pair<Integer, T> {
		List<T> values;
		Map<T, List<T>> index;
		T[] array;
		List<? extends T> upper;
	}
	private static class Box<T> extends Container<List<T>> {}
	private static final class Names extends Container<String> {}
	private static final class Foreign<T> {}

	private static void types() {
		c("g.token.optional", () -> {
			TypeToken<?> wrapped = new TypeToken<Optional<Integer>>() {};
			p("g.token.optional", wrapped.resolveType(Optional.class.getTypeParameters()[0]).getType().getTypeName());
		});
		c("g.token.direct", () -> {
			TypeVariable<?> t = Container.class.getTypeParameters()[0];
			TypeToken<?> a = new TypeToken<Container<String>>() {};
			TypeToken<?> b = new TypeToken<Container<Long>>() {};
			p("g.token.direct", a.resolveType(t).getType() == String.class);
			p("g.token.distinct", b.resolveType(t).getType() == Long.class && a.resolveType(t).getType() == String.class);
			TypeVariable<?> other = Foreign.class.getTypeParameters()[0];
			p("g.token.unrelated", a.resolveType(other).getType().equals(other));
			p("g.token.unchanged", a.resolveType(Double.class).getType() == Double.class);
		});
		c("g.token.parent", () -> {
			TypeToken<?> names = TypeToken.of(Names.class);
			p("g.token.parent", names.resolveType(Container.class.getTypeParameters()[0]).getType() == String.class);
			p("g.token.array", names.resolveType(Container.class.getDeclaredField("array").getGenericType()).getType() == String[].class);
			TypeVariable<?>[] pair = Pair.class.getTypeParameters();
			p("g.token.interface", names.resolveType(pair[0]).getType() == Integer.class && names.resolveType(pair[1]).getType() == String.class);
			for (String field : new String[]{"values", "index", "upper"}) {
				Type t = Container.class.getDeclaredField(field).getGenericType();
				p("g.token." + field, names.resolveType(t).getType().getTypeName());
			}
		});
		c("g.token.multilevel", () -> {
			TypeToken<?> context = new TypeToken<Box<Long>>() {};
			Type t = Pair.class.getTypeParameters()[1];
			p("g.token.multilevel", context.resolveType(t).getType().getTypeName());
			p("g.token.genericArray", context.resolveType(Container.class.getDeclaredField("array").getGenericType()).getType().getTypeName());
		});
	}

	public static List<String> run() {
		OUT.clear();
		types();
		final String fox = "The quick brown fox jumps over the lazy dog";
		c("g.m32", () -> p("g.hash.m32", Hashing.murmur3_32_fixed().hashString(fox, StandardCharsets.UTF_8) + " " + Hashing.murmur3_32_fixed(42).hashInt(7).asInt() + " " + Hashing.murmur3_32_fixed().hashLong(1L << 40)));
		c("g.m128", () -> p("g.hash.m128", Hashing.murmur3_128().hashString(fox, StandardCharsets.UTF_8) + " " + Hashing.murmur3_128(9).hashBytes(new byte[] {1, 2, 3}).asLong() + " " + Hashing.murmur3_128().bits()));
		c("g.md", () -> p("g.hash.md", Hashing.md5().hashString(fox, StandardCharsets.UTF_8) + " " + Hashing.sha256().hashBytes(new byte[0]) + " " + Hashing.sha512().hashInt(5).asInt() + " " + Hashing.sha1().bits()));
		c("g.crc", () -> p("g.hash.crc", Hashing.crc32().hashString(fox, StandardCharsets.UTF_8) + " " + Hashing.crc32c().hashBytes(fox.getBytes(StandardCharsets.UTF_8)).asInt() + " " + Hashing.adler32().hashUnencodedChars("hi").padToLong()));
		c("g.sip", () -> p("g.hash.sip", Hashing.sipHash24().hashString(fox, StandardCharsets.UTF_8) + " " + Hashing.sipHash24(1L, 2L).hashLong(3L).asLong()));
		c("g.hasher", () -> {
			Hasher h = Hashing.murmur3_128().newHasher();
			h.putInt(1).putLong(2L).putBoolean(true).putChar('x').putDouble(1.5).putFloat(2.5f).putShort((short) 3).putByte((byte) -1)
				.putString("é", StandardCharsets.UTF_8).putUnencodedChars("ab").putBytes(new byte[] {9, 8, 7}, 1, 2);
			p("g.hash.hasher", h.hash());
		});
		c("g.code", () -> {
			HashCode hc = HashCode.fromString("0a0b0c0d0e0f1011");
			p("g.hash.code", hc.asInt() + " " + hc.asLong() + " " + hc.bits() + " " + HashCode.fromInt(0x01020304) + " " + HashCode.fromLong(5L).padToLong() + " " + HashCode.fromBytes(new byte[] {1, 2}).hashCode() + " " + hc.equals(HashCode.fromString("0a0b0c0d0e0f1011")));
		});
		c("g.asLong", () -> HashCode.fromInt(1).asLong());
		c("g.consistent", () -> p("g.hash.consistent", Hashing.consistentHash(12345L, 100) + " " + Hashing.consistentHash(-7L, 3) + " " + Hashing.consistentHash(HashCode.fromLong(99L), 1000)));
		c("g.combine", () -> p("g.hash.combine", Hashing.combineOrdered(List.of(HashCode.fromInt(1), HashCode.fromInt(2))) + " " + Hashing.combineUnordered(List.of(HashCode.fromInt(1), HashCode.fromInt(2)))));
		c("g.funnel", () -> p("g.hash.funnel", Hashing.sha256().hashObject(List.of("a", "bc"), Funnels.sequentialFunnel(Funnels.stringFunnel(StandardCharsets.UTF_8)))));
		c("g.hfString", () -> p("g.hash.toString", Hashing.murmur3_32_fixed(3) + " " + Hashing.md5() + " " + Hashing.crc32() + " " + Hashing.murmur3_128()));

		c("g.immList", () -> {
			ImmutableList<String> l = ImmutableList.of("b", "a", "c");
			ImmutableList<String> b = ImmutableList.<String>builder().add("x").addAll(l).add("y", "z").build();
			p("g.immList", l + " " + b + " " + b.reverse() + " " + b.subList(1, 3) + " " + b.indexOf("c") + " " + ImmutableList.copyOf(new String[] {"q"}) + " " + ImmutableList.sortedCopyOf(l));
		});
		c("g.immListAdd", () -> ImmutableList.of(1).add(2));
		c("g.immListNull", () -> ImmutableList.of("a", null));
		c("g.immListSingleNull", () -> ImmutableList.of((String) null));
		c("g.immListArrayNull", () -> ImmutableList.copyOf(new String[] {"a", "b", null}));
		c("g.immListBuilderNull", () -> ImmutableList.<String>builder().add((String) null));
		c("g.immListBuilderNulls", () -> ImmutableList.<String>builder().add("ok", null));
		c("g.immMapKeyNull", () -> ImmutableMap.of(null, "v"));
		c("g.immMapValueNull", () -> ImmutableMap.builder().put("k", null));
		c("g.immMap", () -> {
			ImmutableMap<String, Integer> m = ImmutableMap.of("z", 1, "a", 2, "m", 3);
			ImmutableMap<String, Integer> b = ImmutableMap.<String, Integer>builder().put("k", 9).putAll(m).buildOrThrow();
			p("g.immMap", m + " " + b + " " + b.keySet() + " " + b.values() + " " + b.entrySet() + " " + m.get("a") + " " + m.getOrDefault("q", -1) + " " + ImmutableSortedMap.copyOf(m));
		});
		c("g.immMapDup", () -> ImmutableMap.builder().put("a", 1).put("a", 2).buildOrThrow());
		c("g.immSet", () -> {
			ImmutableSet<Integer> s = ImmutableSet.of(5, 3, 5, 1);
			p("g.immSet", s + " " + s.size() + " " + s.contains(3) + " " + ImmutableSet.copyOf(Arrays.asList(4, 4, 2)) + " " + s.asList().get(1));
		});
		c("g.lists", () -> {
			List<Integer> l = Lists.newArrayList(1, 2, 3, 4, 5);
			p("g.lists", l + " " + Lists.reverse(l) + " " + Lists.partition(l, 2) + " " + Lists.transform(l, i -> i * 10) + " " + Lists.newArrayList(Iterators.forArray(7, 8)) + " " + Lists.charactersOf("hey"));
		});
		c("g.maps", () -> {
			TreeMap<String, Integer> t = Maps.newTreeMap();
			t.put("b", 2);
			t.put("a", 1);
			Map<String, Integer> lm = Maps.newLinkedHashMap();
			lm.put("x", 1);
			lm.put("y", 2);
			p("g.maps", t + " " + lm + " " + Maps.transformValues(lm, v -> v * 3) + " " + Maps.filterKeys(lm, k -> k.equals("y")) + " " + Maps.uniqueIndex(List.of("aa", "b"), String::length) + " " + Maps.immutableEntry("k", 1));
		});
		c("g.sets", () -> {
			p("g.sets", Sets.newTreeSet(List.of(3, 1, 2)) + " " + Sets.newLinkedHashSet(List.of("q", "w", "q")) + " " + Sets.union(ImmutableSet.of(1, 2), ImmutableSet.of(2, 3)) + " " + Sets.intersection(ImmutableSet.of(1, 2, 3), ImmutableSet.of(2, 3, 4)) + " " + Sets.difference(ImmutableSet.of(1, 2, 3), ImmutableSet.of(2)));
		});
		c("g.multimap", () -> {
			Multimap<String, Integer> mm = ArrayListMultimap.create();
			mm.put("a", 1);
			mm.put("a", 2);
			mm.put("b", 3);
			mm.put("a", 1);
			LinkedHashMultimap<String, Integer> lh = LinkedHashMultimap.create();
			lh.put("z", 1);
			lh.put("y", 2);
			lh.put("z", 3);
			lh.put("z", 1);
			TreeMultimap<String, Integer> tm = TreeMultimap.create();
			tm.put("b", 2);
			tm.put("a", 5);
			tm.put("a", 4);
			p("g.multimap", mm.get("a") + " " + mm.size() + " " + mm.containsEntry("b", 3) + " " + mm.get("zz") + " " + lh + " " + lh.keySet() + " " + tm + " " + tm.asMap() + " " + mm.removeAll("a") + " " + mm.size());
		});
		c("g.bimap", () -> {
			BiMap<String, Integer> bm = HashBiMap.create();
			bm.put("one", 1);
			bm.put("two", 2);
			p("g.bimap", bm.get("one") + " " + bm.inverse().get(2) + " " + bm.size() + " " + bm.containsValue(2));
		});
		c("g.bimapDup", () -> {
			BiMap<String, Integer> bm = HashBiMap.create();
			bm.put("one", 1);
			bm.put("uno", 1);
		});
		c("g.table", () -> {
			Table<String, String, Integer> t = HashBasedTable.create();
			t.put("r1", "c1", 1);
			t.put("r1", "c2", 2);
			t.put("r2", "c1", 3);
			p("g.table", t.get("r1", "c2") + " " + t.size() + " " + t.contains("r2", "c1") + " " + new TreeMap<>(t.row("r1")) + " " + new TreeMap<>(t.column("c1")) + " " + t.containsRow("r3"));
		});
		c("g.multiset", () -> {
			Multiset<String> ms = HashMultiset.create();
			ms.add("a");
			ms.add("a", 3);
			ms.add("b");
			ms.remove("a");
			p("g.multiset", ms.count("a") + " " + ms.count("b") + " " + ms.size() + " " + ms.elementSet().size() + " " + ms.setCount("b", 5) + " " + ms.count("b"));
		});
		c("g.joiner", () -> {
			p("g.joiner", Joiner.on(", ").join(List.of(1, 2, 3)) + "|" + Joiner.on('-').skipNulls().join("a", null, "b") + "|" + Joiner.on(";").useForNull("N").join(Arrays.asList("x", null)) + "|" + Joiner.on("&").withKeyValueSeparator("=").join(ImmutableMap.of("k", 1, "j", 2)));
		});
		c("g.joinerNull", () -> Joiner.on(",").join(Arrays.asList("a", null)));
		c("g.splitter", () -> {
			p("g.splitter", Splitter.on(',').trimResults().omitEmptyStrings().splitToList(" a, ,b ,c,,") + " " + Splitter.on("::").limit(2).splitToList("a::b::c") + " " + Splitter.fixedLength(3).splitToList("abcdefgh") + " " + Splitter.on('&').withKeyValueSeparator('=').split("a=1&b=2") + " " + Splitter.onPattern("\\d+").splitToList("a1b22c"));
		});
		c("g.strings", () -> {
			p("g.strings", Strings.isNullOrEmpty("") + " " + Strings.nullToEmpty(null) + "|" + Strings.emptyToNull("") + " " + Strings.padStart("7", 3, '0') + " " + Strings.padEnd("ab", 4, '.') + " " + Strings.repeat("xy", 3) + " " + Strings.commonPrefix("foobar", "fooz") + " " + Strings.lenientFormat("%s+%s=%s", 1, 2) );
		});
		c("g.precond", () -> Preconditions.checkArgument(false, "bad %s value %s", "x", 7));
		c("g.precondState", () -> Preconditions.checkState(false, "state %s", 1.5));
		c("g.precondNull", () -> Preconditions.checkNotNull(null, "thing %s missing", "t"));
		c("g.precondIdx", () -> Preconditions.checkElementIndex(5, 3, "slot"));
		c("g.precondPos", () -> Preconditions.checkPositionIndexes(2, 1, 4));
		c("g.toStringHelper", () -> {
			p("g.toStringHelper", MoreObjects.toStringHelper("Thing").add("a", 1).add("b", (Object) null).omitNullValues().add("c", "z").addValue(9).toString() + " " + MoreObjects.toStringHelper(GuavaSuite.class).add("x", 2.5) + " " + MoreObjects.firstNonNull(null, "fb"));
		});
		c("g.objects", () -> {
			p("g.objects", com.google.common.base.Objects.equal(null, null) + " " + com.google.common.base.Objects.hashCode("a", 1, null) + " " + com.google.common.base.Optional.fromNullable(null).or("d") + " " + com.google.common.base.Optional.of(3) + " " + com.google.common.base.Optional.absent());
		});
		c("g.primitives", () -> {
			p("g.primitives", Ints.constrainToRange(15, 0, 10) + " " + Ints.tryParse("12x") + " " + Ints.tryParse("-42") + " " + Ints.asList(3, 1, 2) + " " + Ints.max(4, 9, 2) + " " + Ints.join("|", 1, 2) + " " + Longs.tryParse("9000000000") + " " + Doubles.tryParse("1e3") + " " + Ints.saturatedCast(1L << 40) + " " + Ints.checkedCast(7L) + " " + Arrays.toString(Ints.toByteArray(0x01020304)) + " " + Ints.fromByteArray(new byte[] {0, 0, 1, 0}) + " " + Longs.hashCode(1L << 33));
		});
		c("g.checkedCast", () -> Ints.checkedCast(1L << 40));
		c("g.iterables", () -> {
			List<Integer> l = List.of(4, 5, 6, 7);
			p("g.iterables", Iterables.getFirst(l, -1) + " " + Iterables.getLast(l) + " " + Iterables.size(l) + " " + Iterables.limit(l, 2) + " " + Iterables.skip(l, 3) + " " + Iterables.concat(l, List.of(8)) + " " + Iterables.filter(l, i -> i % 2 == 0) + " " + Iterables.any(l, i -> i > 6) + " " + Iterables.find(l, i -> i > 4) + " " + Iterables.toString(l) + " " + Iterables.getOnlyElement(List.of("solo")));
		});
		c("g.onlyElement", () -> Iterables.getOnlyElement(List.of(1, 2)));
		c("g.ordering", () -> {
			Ordering<String> byLen = Ordering.natural().onResultOf(String::length);
			p("g.ordering", Ordering.natural().sortedCopy(List.of(3, 1, 2)) + " " + Ordering.natural().reverse().sortedCopy(List.of(3, 1, 2)) + " " + byLen.compound(Ordering.natural()).sortedCopy(List.of("bb", "a", "ab")) + " " + Ordering.natural().max(4, 8) + " " + Ordering.natural().nullsFirst().sortedCopy(Arrays.asList(2, null, 1)) + " " + Ordering.natural().greatestOf(List.of(5, 9, 1, 7), 2) + " " + Ordering.natural().isOrdered(List.of(1, 2, 2)));
		});
		c("g.comparisonChain", () -> {
			p("g.comparisonChain", ComparisonChain.start().compare(1, 1).compare("b", "a").result() + " " + ComparisonChain.start().compare(1, 2).compare("a", "b").result() + " " + ComparisonChain.start().compareFalseFirst(true, false).result());
		});
		c("g.range", () -> {
			Range<Integer> r = Range.closedOpen(1, 5);
			p("g.range", r + " " + r.contains(5) + " " + r.contains(1) + " " + Range.atLeast(3) + " " + Range.closed(1, 3).span(Range.open(5, 7)) + " " + Range.closed(1, 5).intersection(Range.closed(3, 9)) + " " + r.isConnected(Range.closed(5, 6)) + " " + Range.all());
		});
		c("g.caseFormat", () -> {
			p("g.caseFormat", CaseFormat.UPPER_UNDERSCORE.to(CaseFormat.LOWER_CAMEL, "HELLO_BIG_WORLD") + " " + CaseFormat.LOWER_CAMEL.to(CaseFormat.LOWER_UNDERSCORE, "someValueX") + " " + CaseFormat.LOWER_HYPHEN.to(CaseFormat.UPPER_CAMEL, "my-mod-id"));
		});
		c("g.cacheLru", () -> {
			List<String> ev = new ArrayList<>();
			Cache<String, Integer> cache = CacheBuilder.newBuilder().maximumSize(2).concurrencyLevel(1)
				.removalListener((RemovalListener<String, Integer>) n -> ev.add(n.getKey() + "=" + n.getValue() + ":" + n.getCause() + ":" + n.wasEvicted())).build();
			cache.put("a", 1);
			cache.put("b", 2);
			cache.getIfPresent("a");
			cache.put("c", 3);
			cache.put("a", 10);
			cache.invalidate("c");
			cache.invalidate("zz");
			p("g.cache.lru", ev + " " + cache.size() + " " + new TreeMap<>(cache.asMap()));
			cache.invalidateAll();
			p("g.cache.all", ev.size() + " " + ev.get(ev.size() - 1) + " " + cache.size());
		});
		c("g.cacheLoad", () -> {
			LoadingCache<Integer, String> lc = CacheBuilder.newBuilder().build(CacheLoader.from(k -> "v" + k));
			p("g.cache.load", lc.getUnchecked(1) + " " + lc.get(2) + " " + lc.size() + " " + lc.getIfPresent(3) + " " + lc.asMap().containsKey(1) + " " + lc.get(4, () -> "nope") + " " + cache2());
		});
		c("g.cacheNull", () -> CacheBuilder.newBuilder().build(CacheLoader.from((Integer k) -> (String) null)).getUnchecked(1));
		c("g.cacheCallNull", () -> CacheBuilder.newBuilder().<Integer, String>build().get(1, () -> null));
		c("g.cacheThrow", () -> {
			LoadingCache<Integer, String> lc = CacheBuilder.newBuilder().build(new CacheLoader<Integer, String>() {
				@Override public String load(Integer k) throws Exception {
					if (k == 1) throw new java.io.IOException("io" + k);
					if (k == 3) throw new AssertionError("as" + k);
					throw new IllegalStateException("st" + k);
				}
			});
			try { lc.get(1); } catch (java.util.concurrent.ExecutionException e) { p("g.cache.exec", e.getMessage() + " | " + e.getCause().getClass().getName()); }
			try { lc.getUnchecked(1); } catch (UncheckedExecutionException e) { p("g.cache.unchk", e.getMessage() + " | " + e.getCause().getClass().getName()); }
			try { lc.get(2); } catch (Exception e) { p("g.cache.rt", e.getClass().getName() + " " + e.getMessage() + " | " + e.getCause().getClass().getName()); }
			try { lc.getUnchecked(3); } catch (Error e) { p("g.cache.err", e.getClass().getName() + " " + e.getMessage() + " | " + e.getCause().getClass().getName()); }
			p("g.cache.notCached", lc.size());
		});
		c("g.suppliers", () -> {
			int[] calls = {0};
			Supplier<Integer> s = Suppliers.memoize(() -> ++calls[0]);
			p("g.suppliers", s.get() + " " + s.get() + " " + calls[0] + " " + Suppliers.ofInstance("i").get());
		});
		return new ArrayList<>(OUT);
	}

	static String cache2() {
		Cache<String, String> c = CacheBuilder.newBuilder().build();
		try {
			return c.get("k", () -> "made") + c.get("k", () -> "again") + c.size();
		} catch (java.util.concurrent.ExecutionException e) {
			return "exec";
		}
	}

	public static void main(final String[] args) {
		for (String line : run()) System.out.println(line);
	}
}
