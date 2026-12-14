// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.DataInput;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.Reader;
import java.io.StringReader;
import java.io.UncheckedIOException;
import java.net.URI;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.Collection;
import java.util.ConcurrentModificationException;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.OptionalDouble;
import java.util.OptionalInt;
import java.util.OptionalLong;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;
import java.util.stream.BaseStream;
import org.teavm.classlib.impl.Trampoline;
import org.teavm.jso.JSObject;

/**
 * Values of JDK and library types. JavaScript has its own version of these classes, so such a value does not cross
 * as it is: JavaScript reads what is in it and builds its own, and the other way round through the methods here.
 * Methods that build one return the engine's reference.
 */
public final class ValueExports {
	private ValueExports() {
	}

	// Optionals.

	public static JSObject x_optional(JSObject value) {
		return Ref.out(Optional.ofNullable(Ref.in(value)));
	}

	public static JSObject x_optionalInt(int present, int value) {
		return Ref.out(present != 0 ? OptionalInt.of(value) : OptionalInt.empty());
	}

	public static JSObject x_optionalLong(int present, long value) {
		return Ref.out(present != 0 ? OptionalLong.of(value) : OptionalLong.empty());
	}

	public static JSObject x_optionalDouble(int present, double value) {
		return Ref.out(present != 0 ? OptionalDouble.of(value) : OptionalDouble.empty());
	}

	/** What any of them holds, as JavaScript takes it, or null. */
	public static JSObject x_held(JSObject optional) {
		Object o = Ref.in(optional);
		Object held = null;
		if (o instanceof Optional) {
			held = ((Optional<?>) o).orElse(null);
		} else if (o instanceof OptionalInt) {
			held = ((OptionalInt) o).isPresent() ? ((OptionalInt) o).getAsInt() : null;
		} else if (o instanceof OptionalLong) {
			held = ((OptionalLong) o).isPresent() ? ((OptionalLong) o).getAsLong() : null;
		} else if (o instanceof OptionalDouble) {
			held = ((OptionalDouble) o).isPresent() ? ((OptionalDouble) o).getAsDouble() : null;
		}
		return H.js(held);
	}

	// UUIDs.

	public static JSObject x_uuid(long high, long low) {
		return Ref.out(new UUID(high, low));
	}

	public static long x_uuidHigh(JSObject uuid) {
		return ((UUID) Ref.in(uuid)).getMostSignificantBits();
	}

	public static long x_uuidLow(JSObject uuid) {
		return ((UUID) Ref.in(uuid)).getLeastSignificantBits();
	}

	// Keep the full signed second and the normalized fractional second.
	// ISO parsers disagree on negative fractions such as PT-0.001S.
	public static JSObject x_time(int kind, long seconds, int nanos) {
		return switch (kind) {
			case EngineExports.DURATION -> Ref.out(Duration.ofSeconds(seconds, nanos));
			case EngineExports.INSTANT -> Ref.out(Instant.ofEpochSecond(seconds, nanos));
			default -> throw new IllegalArgumentException("Expected a Duration or Instant");
		};
	}

	public static long x_timeSeconds(JSObject time) {
		Object value = Ref.in(time);
		return value instanceof Duration d ? d.getSeconds() : ((Instant) value).getEpochSecond();
	}

	public static int x_timeNanos(JSObject time) {
		Object value = Ref.in(time);
		return value instanceof Duration d ? d.getNano() : ((Instant) value).getNano();
	}

	// Values that are what their text says. x_text reads them.

	public static JSObject x_parse(int kind, JSObject text) {
		String s = Ref.inS(text);
		return Ref.out(switch (kind) {
			case EngineExports.PATH -> Path.of(s);
			case EngineExports.FILE -> new File(s);
			case EngineExports.URI -> URI.create(s);
			case EngineExports.PATTERN -> Pattern.compile(s);
			case EngineExports.LOCALE -> locale(s.replace('-', '_'));
			case EngineExports.HASH_CODE, EngineExports.LAZY_NUMBER -> LibraryExports.parse(kind, s);
			case EngineExports.BIG_INTEGER -> new java.math.BigInteger(s);
			case EngineExports.BIG_DECIMAL -> new java.math.BigDecimal(s);
			case EngineExports.CHARSET -> java.nio.charset.Charset.forName(s);
			default -> null;
		});
	}

	private static Locale locale(String text) {
		int at = text.indexOf('_');
		return at < 0 ? new Locale(text) : new Locale(text.substring(0, at), text.substring(at + 1));
	}

	public static JSObject x_pattern(JSObject text, int flags) {
		return Ref.out(Pattern.compile(Ref.inS(text), flags));
	}

	public static int x_patternFlags(JSObject pattern) {
		return ((Pattern) Ref.in(pattern)).flags();
	}

	// Collections as the exact class a signature asks for. The elements come as an engine list, set or map.

	@SuppressWarnings({"unchecked", "rawtypes"})
	public static JSObject x_collect(int kind, JSObject elements) {
		Object from = Ref.in(elements);
		return Ref.out(switch (kind) {
			case 0 -> new ArrayList<>((Collection<?>) from);
			case 1, 2, 3 -> LibraryExports.collect(kind, from);
			case 4 -> new LinkedHashSet<>((Collection<?>) from);
			case 5 -> new LinkedHashMap<>((Map<?, ?>) from);
			case 6 -> new TreeSet<>((Collection<?>) from);
			case 7 -> new TreeMap<>((Map<?, ?>) from);
			case 8 -> EnumSet.copyOf((Collection) from);
			case 9 -> new EnumMap((Map) from);
			case 10 -> new ArrayDeque<>((Collection<?>) from);
			case 11 -> List.copyOf((Collection<?>) from);
			default -> null;
		});
	}

	/** The empty enum set or map of an enum class. */
	@SuppressWarnings({"unchecked", "rawtypes"})
	public static JSObject x_noneOf(int map, JSObject cls) {
		Class type = (Class) Ref.in(cls);
		return Ref.out(map != 0 ? new EnumMap(type) : EnumSet.noneOf(type));
	}

	/** The enum class an EnumSet is for. An empty set only tells through the constants it lacks. */
	@SuppressWarnings({"unchecked", "rawtypes"})
	public static JSObject x_enumType(JSObject set) {
		EnumSet held = (EnumSet) Ref.in(set);
		EnumSet known = held.isEmpty() ? EnumSet.complementOf(held) : held;
		return known.isEmpty() ? null : Ref.out(H.enumOf((Enum) known.iterator().next()));
	}

	public static JSObject x_bitSet(JSObject words) {
		return Ref.out(BitSet.valueOf((long[]) Ref.in(words)));
	}

	public static JSObject x_bits(JSObject set) {
		return Ref.out(((BitSet) Ref.in(set)).toLongArray());
	}

	// Streams.

	/** A stream over an engine collection: L of objects, I, J or D of its boxed numbers. */
	@SuppressWarnings("unchecked")
	public static JSObject x_stream(int kind, JSObject elements) {
		Collection<?> from = (Collection<?>) Ref.in(elements);
		return Ref.out(switch (kind) {
			case 'I' -> ((Collection<Number>) from).stream().mapToInt(Number::intValue);
			case 'J' -> ((Collection<Number>) from).stream().mapToLong(Number::longValue);
			case 'D' -> ((Collection<Number>) from).stream().mapToDouble(Number::doubleValue);
			default -> from.stream();
		});
	}

	/** An iterator over any stream or iterable, for JavaScript. */
	public static JSObject x_iterator(JSObject source) {
		Object o = Ref.in(source);
		Iterator<?> iterator = o instanceof BaseStream ? ((BaseStream<?, ?>) o).iterator() : ((Iterable<?>) o).iterator();
		return Ref.out(iterator);
	}

	public static int x_hasNext(JSObject iterator) {
		return ((Iterator<?>) Ref.in(iterator)).hasNext() ? 1 : 0;
	}

	public static JSObject x_next(JSObject iterator) {
		return H.js(((Iterator<?>) Ref.in(iterator)).next());
	}

	// Futures.

	public static JSObject x_future() {
		return Ref.out(new CompletableFuture<>());
	}

	@SuppressWarnings("unchecked")
	public static void x_complete(JSObject future, JSObject value) {
		((CompletableFuture<Object>) Ref.in(future)).complete(Ref.in(value));
	}

	public static void x_fail(JSObject future, JSObject error) {
		((CompletableFuture<?>) Ref.in(future)).completeExceptionally((Throwable) Ref.in(error));
	}

	/** Passes the result to JavaScript, at once if it is there already. */
	public static void x_whenDone(JSObject future, JSObject waiting) {
		((CompletionStage<?>) Ref.in(future)).whenComplete((value, error) -> {
			Throwable cause = error instanceof CompletionException && error.getCause() != null ? error.getCause() : error;
			Host.done(waiting, H.js(value), H.js(cause));
		});
	}

	/** Works off what the engine has queued until the future is done, and says whether it is. */
	public static int x_drain(JSObject future) {
		CompletableFuture<?> waited = ((CompletionStage<?>) Ref.in(future)).toCompletableFuture();
		Trampoline.drainUntilDone(waited::isDone);
		return waited.isDone() ? 1 : 0;
	}

	public static JSObject x_thread() {
		return Ref.out(Thread.currentThread());
	}

	// Streams of bytes and characters: read to the end and passed as a whole.

	public static JSObject x_input(JSObject bytes) {
		return Ref.out(new DataInputStream(new ByteArrayInputStream((byte[]) Ref.in(bytes))));
	}

	public static JSObject x_reader(JSObject text) {
		return Ref.out(new BufferedReader(new StringReader(Ref.inS(text))));
	}

	// The same, read through the mod's own object: what the game leaves unread stays in the mod's stream.

	public static JSObject x_inputOf(JSObject js) {
		return Ref.out(new DataInputStream(new WebInput(js)));
	}

	public static JSObject x_readerOf(JSObject js, int lines) {
		return Ref.out(lines != 0 ? new WebLineReader(js) : new WebReader(js));
	}

	public static JSObject x_output(JSObject js) {
		return Ref.out(new DataOutputStream(new WebOutput(js)));
	}

	public static JSObject x_readBytes(JSObject input) throws IOException {
		Object o = Ref.in(input);
		if (o instanceof InputStream) {
			return Ref.out(((InputStream) o).readAllBytes());
		}
		return Ref.out(((InputStream) (DataInput) o).readAllBytes());
	}

	public static JSObject x_readText(JSObject reader) throws IOException {
		Reader from = (Reader) Ref.in(reader);
		StringBuilder text = new StringBuilder();
		char[] part = new char[4096];
		for (int count; (count = from.read(part, 0, part.length)) > 0;) {
			text.append(part, 0, count);
		}
		return Ref.outS(text.toString());
	}

	// Classes.

	public static JSObject x_modClass(JSObject js, JSObject name, JSObject parent, int flags) {
		Class<?> cls = Made.cls(new WebClass(js, Ref.inS(name), (Class<?>) Ref.in(parent), flags));
		return Ref.out(cls);
	}

	/** Classes of the JDK that have no number in the table, by their descriptor. */
	public static JSObject x_jdkClass(JSObject name) {
		return Ref.out(switch (Ref.inS(name)) {
			case "I" -> int.class;
			case "J" -> long.class;
			case "F" -> float.class;
			case "D" -> double.class;
			case "Z" -> boolean.class;
			case "B" -> byte.class;
			case "S" -> short.class;
			case "C" -> char.class;
			case "V" -> void.class;
			case "Ljava/lang/String;" -> String.class;
			case "Ljava/lang/Integer;" -> Integer.class;
			case "Ljava/lang/Long;" -> Long.class;
			case "Ljava/lang/Float;" -> Float.class;
			case "Ljava/lang/Double;" -> Double.class;
			case "Ljava/lang/Boolean;" -> Boolean.class;
			case "Ljava/lang/Byte;" -> Byte.class;
			case "Ljava/lang/Short;" -> Short.class;
			case "Ljava/lang/Character;" -> Character.class;
			case "Ljava/lang/Number;" -> Number.class;
			case "Ljava/lang/Enum;" -> Enum.class;
			case "Ljava/lang/Record;" -> Record.class;
			case "Ljava/lang/Class;" -> Class.class;
			case "Ljava/lang/Throwable;" -> Throwable.class;
			case "Ljava/util/Optional;" -> Optional.class;
			case "Ljava/util/UUID;" -> UUID.class;
			case "Ljava/lang/Thread;" -> Thread.class;
			case "Ljava/math/BigInteger;" -> java.math.BigInteger.class;
			case "Ljava/math/BigDecimal;" -> java.math.BigDecimal.class;
			case "Ljava/nio/Buffer;" -> java.nio.Buffer.class;
			case "Ljava/nio/ByteBuffer;" -> java.nio.ByteBuffer.class;
			case "Ljava/nio/CharBuffer;" -> java.nio.CharBuffer.class;
			case "Ljava/nio/ShortBuffer;" -> java.nio.ShortBuffer.class;
			case "Ljava/nio/IntBuffer;" -> java.nio.IntBuffer.class;
			case "Ljava/nio/LongBuffer;" -> java.nio.LongBuffer.class;
			case "Ljava/nio/FloatBuffer;" -> java.nio.FloatBuffer.class;
			case "Ljava/nio/DoubleBuffer;" -> java.nio.DoubleBuffer.class;
			case "Ljava/nio/file/Path;" -> Path.class;
			case "Ljava/util/regex/Pattern;" -> Pattern.class;
			case "Ljava/util/Locale;" -> Locale.class;
			case "Ljava/util/BitSet;" -> BitSet.class;
			case "Ljava/util/EnumSet;" -> EnumSet.class;
			case "Ljava/util/AbstractList;" -> java.util.AbstractList.class;
			case "Ljava/util/AbstractMap;" -> java.util.AbstractMap.class;
			case "Ljava/util/AbstractSet;" -> java.util.AbstractSet.class;
			case "Ljava/util/AbstractCollection;" -> java.util.AbstractCollection.class;
			case "Ljava/util/RandomAccess;" -> java.util.RandomAccess.class;
			case "Ljava/util/concurrent/CompletableFuture;" -> CompletableFuture.class;
			case "Lnet/minecraft/client/web/engine/WebAny;" -> WebAny.class;
			default -> Object.class;
		});
	}

	/** The class of arrays of this class. */
	public static JSObject x_arrayClass(JSObject item) {
		return Ref.out(java.lang.reflect.Array.newInstance((Class<?>) Ref.in(item), 0).getClass());
	}

	public static JSObject x_itemClass(JSObject array) {
		return Ref.out(((Class<?>) Ref.in(array)).getComponentType());
	}

	public static JSObject x_classOf(JSObject reference) {
		return Ref.out(H.classOf(Ref.in(reference)));
	}

	public static int x_is(JSObject cls, JSObject reference) {
		return ((Class<?>) Ref.in(cls)).isInstance(Ref.in(reference)) ? 1 : 0;
	}

	public static JSObject x_newObjects(JSObject item, int length) {
		return Ref.out(java.lang.reflect.Array.newInstance((Class<?>) Ref.in(item), length));
	}

	// Enums.

	public static JSObject x_constant(JSObject js, JSObject name, int ordinal, JSObject cls) {
		return Ref.out(Made.constant(Ref.inS(name), ordinal, js, (WebPeerClass) Ref.in(cls)));
	}

	public static int x_ordinal(JSObject constant) {
		return ((Enum<?>) Ref.in(constant)).ordinal();
	}

	public static JSObject x_name(JSObject constant) {
		return Ref.outS(((Enum<?>) Ref.in(constant)).name());
	}

	// Exceptions.

	/** An exception of the JDK class with this number, or a WebError for a mod's own. */
	public static JSObject x_exception(int kind, JSObject text, JSObject cause, JSObject js, JSObject cls) {
		String message = Ref.inS(text);
		Throwable error = switch (kind) {
			case 0 -> new RuntimeException(message);
			case 1 -> new IllegalArgumentException(message);
			case 2 -> new IllegalStateException(message);
			case 3 -> new NullPointerException(message);
			case 4 -> new UnsupportedOperationException(message);
			case 5 -> new IndexOutOfBoundsException(message);
			case 6 -> new ClassCastException(message);
			case 7 -> new NumberFormatException(message);
			case 8 -> new NoSuchElementException(message);
			case 9 -> new ConcurrentModificationException(message);
			case 10 -> new ArithmeticException(message);
			case 11 -> new IOException(message);
			case 12 -> new FileNotFoundException(message);
			case 13 -> new NoSuchFileException(message);
			case 14 -> new UncheckedIOException(message, Ref.in(cause) instanceof IOException ? (IOException) Ref.in(cause) : new IOException(message));
			case 15 -> new TimeoutException(message);
			case 16 -> new InterruptedException(message);
			case 17 -> new ExecutionException(message, (Throwable) Ref.in(cause));
			case 18 -> new CompletionException(message, (Throwable) Ref.in(cause));
			case 19 -> new CancellationException(message);
			case 20 -> new Exception(message);
			case 21 -> new Error(message);
			case 22 -> new StackOverflowError();
			case 23 -> new OutOfMemoryError(message);
			case 24 -> new AssertionError(message);
			case 25 -> new ClassNotFoundException(message);
			case 26 -> new NoClassDefFoundError(message);
			case 27, 28 -> LibraryExports.error(kind, message);
			default -> new WebError(message, js, (WebPeerClass) Ref.in(cls));
		};
		if (cause != null && kind != 14 && kind != 17 && kind != 18 && error.getCause() == null) {
			error.initCause((Throwable) Ref.in(cause));
		}
		return Ref.out(error);
	}

	public static JSObject x_message(JSObject error) {
		return Ref.outS(((Throwable) Ref.in(error)).getMessage());
	}

	/** The exception's cause, as JavaScript takes it. */
	public static JSObject x_cause(JSObject error) {
		return H.js(((Throwable) Ref.in(error)).getCause());
	}

	/** The number x_exception builds the same class from; 0 for any other RuntimeException, 20 and 21 for the rest. */
	public static int x_errorKind(JSObject error) {
		Object e = Ref.in(error);
		if (e instanceof RuntimeException) {
			return e instanceof NumberFormatException ? 7 : e instanceof IllegalArgumentException ? 1 : e instanceof CancellationException ? 19
				: e instanceof IllegalStateException ? 2 : e instanceof NullPointerException ? 3 : e instanceof UnsupportedOperationException ? 4
				: e instanceof IndexOutOfBoundsException ? 5 : e instanceof ClassCastException ? 6 : e instanceof NoSuchElementException ? 8
				: e instanceof ConcurrentModificationException ? 9 : e instanceof ArithmeticException ? 10 : e instanceof UncheckedIOException ? 14
				: e instanceof CompletionException ? 18 : LibraryExports.errorKind(e);
		}
		if (e instanceof Error) {
			return e instanceof StackOverflowError ? 22 : e instanceof OutOfMemoryError ? 23 : e instanceof AssertionError ? 24
				: e instanceof NoClassDefFoundError ? 26 : 21;
		}
		return e instanceof FileNotFoundException ? 12 : e instanceof NoSuchFileException ? 13 : e instanceof IOException ? 11
			: e instanceof TimeoutException ? 15 : e instanceof InterruptedException ? 16 : e instanceof ExecutionException ? 17
			: e instanceof ClassNotFoundException ? 25 : 20;
	}
}
