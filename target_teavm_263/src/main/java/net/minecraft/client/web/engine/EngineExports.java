// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.util.Collection;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.teavm.jso.JSObject;

/**
 * What JavaScript needs beside the numbered entries: class numbers, strings, boxes, arrays and exceptions.
 * Exported under their own names by EngineTablePlugin. The x_ prefix marks them.
 */
public final class EngineExports {
	private EngineExports() {
	}

	// Kinds of objects that have no class number of their own.
	static final int NULL = -1;
	static final int STRING = -2;
	static final int INTEGER = -3;
	static final int LONG = -4;
	static final int FLOAT = -5;
	static final int DOUBLE = -6;
	static final int BOOLEAN = -7;
	static final int CHARACTER = -8;
	static final int BYTE = -9;
	static final int SHORT = -10;
	static final int LIST = -11;
	static final int MAP = -12;
	static final int COLLECTION = -13;
	static final int OPTIONAL = -14;
	static final int ENTRY = -15;
	static final int ITERATOR = -16;
	static final int THROWABLE = -17;
	static final int ARRAY = -18;
	static final int CLASS = -19;
	static final int SET = -20;
	static final int OPTIONAL_INT = -21;
	static final int OPTIONAL_LONG = -22;
	static final int OPTIONAL_DOUBLE = -23;
	static final int UUID = -24;
	static final int PROFILE = -25;
	static final int FUTURE = -26;
	static final int STREAM = -27;
	static final int INT_STREAM = -28;
	static final int LONG_STREAM = -29;
	static final int DOUBLE_STREAM = -30;
	static final int BIT_SET = -31;
	static final int INPUT = -32;
	static final int READER = -33;
	static final int PATH = -34;
	static final int FILE = -35;
	static final int URI = -36;
	static final int PATTERN = -37;
	static final int DURATION = -38;
	static final int INSTANT = -39;
	static final int LOCALE = -40;
	static final int HASH_CODE = -41;
	static final int ENUM = -42;
	static final int LAZY_NUMBER = -43;
	static final int BIG_INTEGER = -44;
	static final int BIG_DECIMAL = -45;
	static final int CHARSET = -46;
	static final int THREAD = -47;
	static final int BUFFER = -48;
	static final int OTHER = -99;

	public static void x_replace(int id, int on) {
		H.setReplaced(id, on != 0);
	}

	public static int x_taken() {
		return H.taken;
	}

	public static void x_flag(int cls, int on) {
		F.set(cls, on != 0);
	}

	public static JSObject x_peerClass(int expected) {
		return Ref.out(new WebPeerClass(expected));
	}

	public static void x_peerAdd(JSObject cls, int id) {
		((WebPeerClass) Ref.in(cls)).add(id);
	}

	public static void x_peerItf(JSObject cls, int itf) {
		((WebPeerClass) Ref.in(cls)).add(WebPeerClass.ofInterface(itf));
	}

	/** The engine object for a JavaScript object whose class extends no engine class. */
	public static JSObject x_peer(JSObject js, JSObject cls) {
		return Ref.out(new WebPeer(js, (WebPeerClass) Ref.in(cls)));
	}

	/** What the engine passes to JavaScript for this object. */
	public static JSObject x_js(JSObject reference) {
		return H.js(Ref.in(reference));
	}

	public static int x_class(JSObject reference) {
		return kind(Ref.in(reference));
	}

	/** The class number of an engine object, or a negative number for the JDK types JavaScript knows itself. */
	static int kind(Object o) {
		if (o == null) {
			return NULL;
		}
		if (o instanceof WebObject) {
			int cls = ((WebObject) o).web$cls();
			if (cls >= 0 || o instanceof WebPeer) {
				return cls;
			}
		}
		if (o instanceof WebHolder) {
			return ((WebHolder) o).web$cls();
		}
		if (o instanceof String) {
			return STRING;
		}
		if (o instanceof Number) {
			return o instanceof Integer ? INTEGER : o instanceof Float ? FLOAT : o instanceof Double ? DOUBLE : o instanceof Long ? LONG
				: o instanceof Byte ? BYTE : o instanceof Short ? SHORT : o instanceof java.math.BigInteger ? BIG_INTEGER
				: o instanceof java.math.BigDecimal ? BIG_DECIMAL : LibraryExports.kind(o);
		}
		if (o instanceof Boolean) {
			return BOOLEAN;
		}
		if (o instanceof Collection) {
			return o instanceof List ? LIST : o instanceof java.util.Set ? SET : COLLECTION;
		}
		if (o instanceof Map) {
			return MAP;
		}
		if (o instanceof Optional) {
			return OPTIONAL;
		}
		if (o instanceof Character) {
			return CHARACTER;
		}
		if (o instanceof Map.Entry) {
			return ENTRY;
		}
		if (o instanceof Throwable) {
			return THROWABLE;
		}
		if (o instanceof Iterator) {
			return ITERATOR;
		}
		if (o instanceof Class) {
			return CLASS;
		}
		return o.getClass().isArray() ? ARRAY : value(o);
	}

	private static int value(Object o) {
		return o instanceof java.util.UUID ? UUID
			: o instanceof java.util.concurrent.CompletionStage ? FUTURE
			: o instanceof java.util.stream.Stream ? STREAM
			: o instanceof java.nio.file.Path ? PATH
			: o instanceof java.nio.Buffer ? BUFFER
			: o instanceof java.util.OptionalInt ? OPTIONAL_INT
			: o instanceof java.util.OptionalDouble ? OPTIONAL_DOUBLE
			: o instanceof java.util.OptionalLong ? OPTIONAL_LONG
			: o instanceof java.util.BitSet ? BIT_SET
			: o instanceof java.util.stream.IntStream ? INT_STREAM
			: o instanceof java.util.stream.LongStream ? LONG_STREAM
			: o instanceof java.util.stream.DoubleStream ? DOUBLE_STREAM
			: o instanceof java.io.InputStream ? INPUT
			: o instanceof java.io.Reader ? READER
			: o instanceof java.io.File ? FILE
			: o instanceof java.net.URI ? URI
			: o instanceof java.util.regex.Pattern ? PATTERN
			: o instanceof java.time.Duration ? DURATION
			: o instanceof java.time.Instant ? INSTANT
			: o instanceof java.util.Locale ? LOCALE
			: o instanceof java.nio.charset.Charset ? CHARSET
			: o instanceof Thread ? THREAD
			: o instanceof Enum ? ENUM : LibraryExports.kind(o);
	}

	public static JSObject x_className(JSObject reference) {
		Object o = Ref.in(reference);
		return Ref.outS(o == null ? null : o instanceof Class ? ((Class<?>) o).getName() : o.getClass().getName());
	}

	public static int x_same(JSObject a, JSObject b) {
		return Ref.in(a) == Ref.in(b) ? 1 : 0;
	}

	public static int x_equals(JSObject a, JSObject b) {
		return Ref.in(a).equals(Ref.in(b)) ? 1 : 0;
	}

	public static int x_hash(JSObject a) {
		return Ref.in(a).hashCode();
	}

	public static JSObject x_text(JSObject a) {
		Object o = Ref.in(a);
		return Ref.outS(o instanceof java.nio.charset.Charset charset ? charset.name() : String.valueOf(o));
	}

	// Strings and boxes.

	public static JSObject x_string(JSObject text) {
		return Ref.out(Ref.inS(text));
	}

	public static JSObject x_unstring(JSObject reference) {
		return Ref.outS((String) Ref.in(reference));
	}

	public static JSObject x_boxI(int kind, int value) {
		Object box = switch (kind) {
			case BOOLEAN -> value != 0;
			case BYTE -> (byte) value;
			case SHORT -> (short) value;
			case CHARACTER -> (char) value;
			default -> value;
		};
		return Ref.out(box);
	}

	public static JSObject x_boxJ(long value) {
		return Ref.out(value);
	}

	public static JSObject x_boxF(float value) {
		return Ref.out(value);
	}

	public static JSObject x_boxD(double value) {
		return Ref.out(value);
	}

	public static int x_unboxI(JSObject reference) {
		Object o = Ref.in(reference);
		return o instanceof Boolean ? (Boolean) o ? 1 : 0 : o instanceof Character ? (Character) o : ((Number) o).intValue();
	}

	public static long x_unboxJ(JSObject reference) {
		return ((Number) Ref.in(reference)).longValue();
	}

	public static float x_unboxF(JSObject reference) {
		return ((Number) Ref.in(reference)).floatValue();
	}

	public static double x_unboxD(JSObject reference) {
		return ((Number) Ref.in(reference)).doubleValue();
	}

	// Exceptions.

	public static void x_throw(JSObject reference) throws Throwable {
		throw (Throwable) Ref.in(reference);
	}
}
