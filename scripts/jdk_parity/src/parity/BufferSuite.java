package parity;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.CharBuffer;
import java.nio.DoubleBuffer;
import java.nio.FloatBuffer;
import java.nio.IntBuffer;
import java.nio.LongBuffer;
import java.nio.ShortBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * The buffers of java.nio: long runs of random calls on a buffer and the views of it, whose order is the same each
 * time, then the messages and texts. The runs are also compiled into the engine (see full).
 */
public final class BufferSuite {
	/** False where the class library lacks slice(int, int) of the typed buffers, mismatch and the like. */
	public static boolean full = true;
	private static Consumer<String> live;

	private static void emit(final String line) {
		live.accept(line);
	}

	private interface Check {
		Object run() throws Throwable;
	}

	private static void c(final String name, final Check body) {
		try {
			emit("buf." + name + "=" + body.run());
		} catch (Throwable t) {
			emit("buf." + name + "!" + t.getClass().getName() + ": " + t.getMessage());
		}
	}

	private static int seed;

	private static int next(final int below) {
		seed = seed * 1103515245 + 12345;
		return ((seed >>> 16) & 0x7FFF) % below;
	}

	private abstract static class View {
		final Buffer b;

		View(final Buffer b) {
			this.b = b;
		}

		abstract String get();

		abstract void put(int v);

		abstract String get(int i);

		abstract void put(int i, int v);

		abstract String gets(int size, int off, int len);

		abstract void puts(int size, int off, int len);

		abstract String gets(int i, int size, int off, int len);

		abstract void puts(int i, int size, int off, int len);

		abstract void putAll(View o);

		abstract View slice();

		abstract View slice(int i, int n);

		abstract View duplicate();

		abstract View readOnly();

		abstract void compact();

		abstract String order();

		abstract String array();

		abstract int compare(View o);

		abstract int mismatch(View o);

		String state() {
			return b.position() + "/" + b.limit() + "/" + b.capacity() + order();
		}
	}

	private static final class Bytes extends View {
		final ByteBuffer a;

		Bytes(final ByteBuffer a) {
			super(a);
			this.a = a;
		}

		static String text(final byte x) {
			return String.valueOf(x);
		}

		static byte of(final int v) {
			return (byte) v;
		}

		static byte[] some(final int size) {
			byte[] r = new byte[size];
			for (int i = 0; i < size; i++) r[i] = of(next(30000) - 9000);
			return r;
		}

		static String text(final byte[] r) {
			StringBuilder s = new StringBuilder();
			for (byte x : r) s.append(text(x)).append(' ');
			return s.toString();
		}

		@Override
		String get() {
			return text(a.get());
		}

		@Override
		void put(final int v) {
			a.put(of(v));
		}

		@Override
		String get(final int i) {
			return text(a.get(i));
		}

		@Override
		void put(final int i, final int v) {
			a.put(i, of(v));
		}

		@Override
		String gets(final int size, final int off, final int len) {
			byte[] r = new byte[size];
			if (off < 0) a.get(r);
			else a.get(r, off, len);
			return text(r);
		}

		@Override
		void puts(final int size, final int off, final int len) {
			byte[] r = some(size);
			if (off < 0) a.put(r);
			else a.put(r, off, len);
		}

		@Override
		String gets(final int i, final int size, final int off, final int len) {
			byte[] r = new byte[size];
			a.get(i, r, off, len);
			return text(r);
		}

		@Override
		void puts(final int i, final int size, final int off, final int len) {
			a.put(i, some(size), off, len);
		}

		@Override
		void putAll(final View o) {
			a.put(((Bytes) o).a);
		}

		@Override
		View slice() {
			return new Bytes(a.slice());
		}

		@Override
		View slice(final int i, final int n) {
			return new Bytes(a.slice(i, n));
		}

		@Override
		View duplicate() {
			return new Bytes(a.duplicate());
		}

		@Override
		View readOnly() {
			return new Bytes(a.asReadOnlyBuffer());
		}

		@Override
		void compact() {
			a.compact();
		}

		@Override
		String order() {
			return a.order() == ByteOrder.BIG_ENDIAN ? "b" : "l";
		}

		@Override
		String array() {
			return a.hasArray() ? a.array().length + "+" + a.arrayOffset() : "none";
		}

		@Override
		int compare(final View o) {
			return Integer.signum(a.compareTo(((Bytes) o).a));
		}

		@Override
		int mismatch(final View o) {
			return a.mismatch(((Bytes) o).a);
		}
	}

	private static final class Chars extends View {
		final CharBuffer a;

		Chars(final CharBuffer a) {
			super(a);
			this.a = a;
		}

		static String text(final char x) {
			return String.valueOf((int) x);
		}

		static char of(final int v) {
			return (char) v;
		}

		static char[] some(final int size) {
			char[] r = new char[size];
			for (int i = 0; i < size; i++) r[i] = of(next(30000) - 9000);
			return r;
		}

		static String text(final char[] r) {
			StringBuilder s = new StringBuilder();
			for (char x : r) s.append(text(x)).append(' ');
			return s.toString();
		}

		@Override
		String get() {
			return text(a.get());
		}

		@Override
		void put(final int v) {
			a.put(of(v));
		}

		@Override
		String get(final int i) {
			return text(a.get(i));
		}

		@Override
		void put(final int i, final int v) {
			a.put(i, of(v));
		}

		@Override
		String gets(final int size, final int off, final int len) {
			char[] r = new char[size];
			if (off < 0) a.get(r);
			else a.get(r, off, len);
			return text(r);
		}

		@Override
		void puts(final int size, final int off, final int len) {
			char[] r = some(size);
			if (off < 0) a.put(r);
			else a.put(r, off, len);
		}

		@Override
		String gets(final int i, final int size, final int off, final int len) {
			char[] r = new char[size];
			a.get(i, r, off, len);
			return text(r);
		}

		@Override
		void puts(final int i, final int size, final int off, final int len) {
			a.put(i, some(size), off, len);
		}

		@Override
		void putAll(final View o) {
			a.put(((Chars) o).a);
		}

		@Override
		View slice() {
			return new Chars(a.slice());
		}

		@Override
		View slice(final int i, final int n) {
			return new Chars(a.slice(i, n));
		}

		@Override
		View duplicate() {
			return new Chars(a.duplicate());
		}

		@Override
		View readOnly() {
			return new Chars(a.asReadOnlyBuffer());
		}

		@Override
		void compact() {
			a.compact();
		}

		@Override
		String order() {
			return a.order() == ByteOrder.BIG_ENDIAN ? "b" : "l";
		}

		@Override
		String array() {
			return a.hasArray() ? a.array().length + "+" + a.arrayOffset() : "none";
		}

		@Override
		int compare(final View o) {
			return Integer.signum(a.compareTo(((Chars) o).a));
		}

		@Override
		int mismatch(final View o) {
			return a.mismatch(((Chars) o).a);
		}
	}

	private static final class Shorts extends View {
		final ShortBuffer a;

		Shorts(final ShortBuffer a) {
			super(a);
			this.a = a;
		}

		static String text(final short x) {
			return String.valueOf(x);
		}

		static short of(final int v) {
			return (short) v;
		}

		static short[] some(final int size) {
			short[] r = new short[size];
			for (int i = 0; i < size; i++) r[i] = of(next(30000) - 9000);
			return r;
		}

		static String text(final short[] r) {
			StringBuilder s = new StringBuilder();
			for (short x : r) s.append(text(x)).append(' ');
			return s.toString();
		}

		@Override
		String get() {
			return text(a.get());
		}

		@Override
		void put(final int v) {
			a.put(of(v));
		}

		@Override
		String get(final int i) {
			return text(a.get(i));
		}

		@Override
		void put(final int i, final int v) {
			a.put(i, of(v));
		}

		@Override
		String gets(final int size, final int off, final int len) {
			short[] r = new short[size];
			if (off < 0) a.get(r);
			else a.get(r, off, len);
			return text(r);
		}

		@Override
		void puts(final int size, final int off, final int len) {
			short[] r = some(size);
			if (off < 0) a.put(r);
			else a.put(r, off, len);
		}

		@Override
		String gets(final int i, final int size, final int off, final int len) {
			short[] r = new short[size];
			a.get(i, r, off, len);
			return text(r);
		}

		@Override
		void puts(final int i, final int size, final int off, final int len) {
			a.put(i, some(size), off, len);
		}

		@Override
		void putAll(final View o) {
			a.put(((Shorts) o).a);
		}

		@Override
		View slice() {
			return new Shorts(a.slice());
		}

		@Override
		View slice(final int i, final int n) {
			return new Shorts(a.slice(i, n));
		}

		@Override
		View duplicate() {
			return new Shorts(a.duplicate());
		}

		@Override
		View readOnly() {
			return new Shorts(a.asReadOnlyBuffer());
		}

		@Override
		void compact() {
			a.compact();
		}

		@Override
		String order() {
			return a.order() == ByteOrder.BIG_ENDIAN ? "b" : "l";
		}

		@Override
		String array() {
			return a.hasArray() ? a.array().length + "+" + a.arrayOffset() : "none";
		}

		@Override
		int compare(final View o) {
			return Integer.signum(a.compareTo(((Shorts) o).a));
		}

		@Override
		int mismatch(final View o) {
			return a.mismatch(((Shorts) o).a);
		}
	}

	private static final class Ints extends View {
		final IntBuffer a;

		Ints(final IntBuffer a) {
			super(a);
			this.a = a;
		}

		static String text(final int x) {
			return String.valueOf(x);
		}

		static int of(final int v) {
			return v;
		}

		static int[] some(final int size) {
			int[] r = new int[size];
			for (int i = 0; i < size; i++) r[i] = of(next(30000) - 9000);
			return r;
		}

		static String text(final int[] r) {
			StringBuilder s = new StringBuilder();
			for (int x : r) s.append(text(x)).append(' ');
			return s.toString();
		}

		@Override
		String get() {
			return text(a.get());
		}

		@Override
		void put(final int v) {
			a.put(of(v));
		}

		@Override
		String get(final int i) {
			return text(a.get(i));
		}

		@Override
		void put(final int i, final int v) {
			a.put(i, of(v));
		}

		@Override
		String gets(final int size, final int off, final int len) {
			int[] r = new int[size];
			if (off < 0) a.get(r);
			else a.get(r, off, len);
			return text(r);
		}

		@Override
		void puts(final int size, final int off, final int len) {
			int[] r = some(size);
			if (off < 0) a.put(r);
			else a.put(r, off, len);
		}

		@Override
		String gets(final int i, final int size, final int off, final int len) {
			int[] r = new int[size];
			a.get(i, r, off, len);
			return text(r);
		}

		@Override
		void puts(final int i, final int size, final int off, final int len) {
			a.put(i, some(size), off, len);
		}

		@Override
		void putAll(final View o) {
			a.put(((Ints) o).a);
		}

		@Override
		View slice() {
			return new Ints(a.slice());
		}

		@Override
		View slice(final int i, final int n) {
			return new Ints(a.slice(i, n));
		}

		@Override
		View duplicate() {
			return new Ints(a.duplicate());
		}

		@Override
		View readOnly() {
			return new Ints(a.asReadOnlyBuffer());
		}

		@Override
		void compact() {
			a.compact();
		}

		@Override
		String order() {
			return a.order() == ByteOrder.BIG_ENDIAN ? "b" : "l";
		}

		@Override
		String array() {
			return a.hasArray() ? a.array().length + "+" + a.arrayOffset() : "none";
		}

		@Override
		int compare(final View o) {
			return Integer.signum(a.compareTo(((Ints) o).a));
		}

		@Override
		int mismatch(final View o) {
			return a.mismatch(((Ints) o).a);
		}
	}

	private static final class Longs extends View {
		final LongBuffer a;

		Longs(final LongBuffer a) {
			super(a);
			this.a = a;
		}

		static String text(final long x) {
			return String.valueOf(x);
		}

		static long of(final int v) {
			return v * 4294967311L;
		}

		static long[] some(final int size) {
			long[] r = new long[size];
			for (int i = 0; i < size; i++) r[i] = of(next(30000) - 9000);
			return r;
		}

		static String text(final long[] r) {
			StringBuilder s = new StringBuilder();
			for (long x : r) s.append(text(x)).append(' ');
			return s.toString();
		}

		@Override
		String get() {
			return text(a.get());
		}

		@Override
		void put(final int v) {
			a.put(of(v));
		}

		@Override
		String get(final int i) {
			return text(a.get(i));
		}

		@Override
		void put(final int i, final int v) {
			a.put(i, of(v));
		}

		@Override
		String gets(final int size, final int off, final int len) {
			long[] r = new long[size];
			if (off < 0) a.get(r);
			else a.get(r, off, len);
			return text(r);
		}

		@Override
		void puts(final int size, final int off, final int len) {
			long[] r = some(size);
			if (off < 0) a.put(r);
			else a.put(r, off, len);
		}

		@Override
		String gets(final int i, final int size, final int off, final int len) {
			long[] r = new long[size];
			a.get(i, r, off, len);
			return text(r);
		}

		@Override
		void puts(final int i, final int size, final int off, final int len) {
			a.put(i, some(size), off, len);
		}

		@Override
		void putAll(final View o) {
			a.put(((Longs) o).a);
		}

		@Override
		View slice() {
			return new Longs(a.slice());
		}

		@Override
		View slice(final int i, final int n) {
			return new Longs(a.slice(i, n));
		}

		@Override
		View duplicate() {
			return new Longs(a.duplicate());
		}

		@Override
		View readOnly() {
			return new Longs(a.asReadOnlyBuffer());
		}

		@Override
		void compact() {
			a.compact();
		}

		@Override
		String order() {
			return a.order() == ByteOrder.BIG_ENDIAN ? "b" : "l";
		}

		@Override
		String array() {
			return a.hasArray() ? a.array().length + "+" + a.arrayOffset() : "none";
		}

		@Override
		int compare(final View o) {
			return Integer.signum(a.compareTo(((Longs) o).a));
		}

		@Override
		int mismatch(final View o) {
			return a.mismatch(((Longs) o).a);
		}
	}

	private static final class Floats extends View {
		final FloatBuffer a;

		Floats(final FloatBuffer a) {
			super(a);
			this.a = a;
		}

		static String text(final float x) {
			return x != x ? "NaN" : Integer.toHexString(Float.floatToRawIntBits(x));
		}

		static float of(final int v) {
			return v / 16f;
		}

		static float[] some(final int size) {
			float[] r = new float[size];
			for (int i = 0; i < size; i++) r[i] = of(next(30000) - 9000);
			return r;
		}

		static String text(final float[] r) {
			StringBuilder s = new StringBuilder();
			for (float x : r) s.append(text(x)).append(' ');
			return s.toString();
		}

		@Override
		String get() {
			return text(a.get());
		}

		@Override
		void put(final int v) {
			a.put(of(v));
		}

		@Override
		String get(final int i) {
			return text(a.get(i));
		}

		@Override
		void put(final int i, final int v) {
			a.put(i, of(v));
		}

		@Override
		String gets(final int size, final int off, final int len) {
			float[] r = new float[size];
			if (off < 0) a.get(r);
			else a.get(r, off, len);
			return text(r);
		}

		@Override
		void puts(final int size, final int off, final int len) {
			float[] r = some(size);
			if (off < 0) a.put(r);
			else a.put(r, off, len);
		}

		@Override
		String gets(final int i, final int size, final int off, final int len) {
			float[] r = new float[size];
			a.get(i, r, off, len);
			return text(r);
		}

		@Override
		void puts(final int i, final int size, final int off, final int len) {
			a.put(i, some(size), off, len);
		}

		@Override
		void putAll(final View o) {
			a.put(((Floats) o).a);
		}

		@Override
		View slice() {
			return new Floats(a.slice());
		}

		@Override
		View slice(final int i, final int n) {
			return new Floats(a.slice(i, n));
		}

		@Override
		View duplicate() {
			return new Floats(a.duplicate());
		}

		@Override
		View readOnly() {
			return new Floats(a.asReadOnlyBuffer());
		}

		@Override
		void compact() {
			a.compact();
		}

		@Override
		String order() {
			return a.order() == ByteOrder.BIG_ENDIAN ? "b" : "l";
		}

		@Override
		String array() {
			return a.hasArray() ? a.array().length + "+" + a.arrayOffset() : "none";
		}

		@Override
		int compare(final View o) {
			return Integer.signum(a.compareTo(((Floats) o).a));
		}

		@Override
		int mismatch(final View o) {
			return a.mismatch(((Floats) o).a);
		}
	}

	private static final class Doubles extends View {
		final DoubleBuffer a;

		Doubles(final DoubleBuffer a) {
			super(a);
			this.a = a;
		}

		static String text(final double x) {
			return x != x ? "NaN" : Long.toHexString(Double.doubleToRawLongBits(x));
		}

		static double of(final int v) {
			return v / 1024.0;
		}

		static double[] some(final int size) {
			double[] r = new double[size];
			for (int i = 0; i < size; i++) r[i] = of(next(30000) - 9000);
			return r;
		}

		static String text(final double[] r) {
			StringBuilder s = new StringBuilder();
			for (double x : r) s.append(text(x)).append(' ');
			return s.toString();
		}

		@Override
		String get() {
			return text(a.get());
		}

		@Override
		void put(final int v) {
			a.put(of(v));
		}

		@Override
		String get(final int i) {
			return text(a.get(i));
		}

		@Override
		void put(final int i, final int v) {
			a.put(i, of(v));
		}

		@Override
		String gets(final int size, final int off, final int len) {
			double[] r = new double[size];
			if (off < 0) a.get(r);
			else a.get(r, off, len);
			return text(r);
		}

		@Override
		void puts(final int size, final int off, final int len) {
			double[] r = some(size);
			if (off < 0) a.put(r);
			else a.put(r, off, len);
		}

		@Override
		String gets(final int i, final int size, final int off, final int len) {
			double[] r = new double[size];
			a.get(i, r, off, len);
			return text(r);
		}

		@Override
		void puts(final int i, final int size, final int off, final int len) {
			a.put(i, some(size), off, len);
		}

		@Override
		void putAll(final View o) {
			a.put(((Doubles) o).a);
		}

		@Override
		View slice() {
			return new Doubles(a.slice());
		}

		@Override
		View slice(final int i, final int n) {
			return new Doubles(a.slice(i, n));
		}

		@Override
		View duplicate() {
			return new Doubles(a.duplicate());
		}

		@Override
		View readOnly() {
			return new Doubles(a.asReadOnlyBuffer());
		}

		@Override
		void compact() {
			a.compact();
		}

		@Override
		String order() {
			return a.order() == ByteOrder.BIG_ENDIAN ? "b" : "l";
		}

		@Override
		String array() {
			return a.hasArray() ? a.array().length + "+" + a.arrayOffset() : "none";
		}

		@Override
		int compare(final View o) {
			return Integer.signum(a.compareTo(((Doubles) o).a));
		}

		@Override
		int mismatch(final View o) {
			return a.mismatch(((Doubles) o).a);
		}
	}

	private static final class Wide {
		private Wide() {
		}

		static String get(final ByteBuffer a, final int type, final int i) {
			switch (type) {
				case 0: {
					char x = i < 0 ? a.getChar() : a.getChar(i);
					return Chars.text(x);
				}
				case 1: {
					short x = i < 0 ? a.getShort() : a.getShort(i);
					return Shorts.text(x);
				}
				case 2: {
					int x = i < 0 ? a.getInt() : a.getInt(i);
					return Ints.text(x);
				}
				case 3: {
					long x = i < 0 ? a.getLong() : a.getLong(i);
					return Longs.text(x);
				}
				case 4: {
					float x = i < 0 ? a.getFloat() : a.getFloat(i);
					return Floats.text(x);
				}
				default: {
					double x = i < 0 ? a.getDouble() : a.getDouble(i);
					return Doubles.text(x);
				}
			}
		}

		static void put(final ByteBuffer a, final int type, final int i, final int v) {
			switch (type) {
				case 0:
					if (i < 0) a.putChar(Chars.of(v));
					else a.putChar(i, Chars.of(v));
					break;
				case 1:
					if (i < 0) a.putShort(Shorts.of(v));
					else a.putShort(i, Shorts.of(v));
					break;
				case 2:
					if (i < 0) a.putInt(Ints.of(v));
					else a.putInt(i, Ints.of(v));
					break;
				case 3:
					if (i < 0) a.putLong(Longs.of(v));
					else a.putLong(i, Longs.of(v));
					break;
				case 4:
					if (i < 0) a.putFloat(Floats.of(v));
					else a.putFloat(i, Floats.of(v));
					break;
				default:
					if (i < 0) a.putDouble(Doubles.of(v));
					else a.putDouble(i, Doubles.of(v));
					break;
			}
		}

		static View view(final ByteBuffer a, final int type) {
			switch (type) {
				case 0:
					return new Chars(a.asCharBuffer());
				case 1:
					return new Shorts(a.asShortBuffer());
				case 2:
					return new Ints(a.asIntBuffer());
				case 3:
					return new Longs(a.asLongBuffer());
				case 4:
					return new Floats(a.asFloatBuffer());
				default:
					return new Doubles(a.asDoubleBuffer());
			}
		}
	}

	private static View start(final int kind, final int size) {
		switch (kind) {
			case 0:
				return new Bytes(ByteBuffer.allocate(size));
			case 1:
				return new Bytes(ByteBuffer.allocateDirect(size));
			case 2:
				return new Bytes(ByteBuffer.wrap(new byte[size + 5], 3, size));
			case 3:
				return new Chars(CharBuffer.allocate(size));
			case 4:
				return new Shorts(ShortBuffer.wrap(new short[size]));
			case 5:
				return new Ints(IntBuffer.allocate(size));
			case 6:
				return new Longs(LongBuffer.wrap(new long[size + 2], 1, size));
			case 7:
				return new Floats(FloatBuffer.allocate(size));
			default:
				return new Doubles(DoubleBuffer.allocate(size));
		}
	}

	private static String step(final List<View> all, final View v, final int op) {
		int cap = v.b.capacity();
		ByteBuffer bytes = v instanceof Bytes ? ((Bytes) v).a : null;
		switch (op) {
			case 0:
				return "get " + v.get();
			case 1:
				v.put(next(30000) - 9000);
				return "put";
			case 2: {
				int i = next(cap + 3) - 1;
				return "get@" + i + " " + v.get(i);
			}
			case 3: {
				int i = next(cap + 3) - 1;
				v.put(i, next(30000) - 9000);
				return "put@" + i;
			}
			case 4: {
				int n = next(6);
				return "gets" + n + " " + v.gets(n, -1, 0);
			}
			case 5: {
				int n = next(6);
				v.puts(n, -1, 0);
				return "puts" + n;
			}
			case 6: {
				int n = next(7), off = next(n + 1), len = next(n - off + 2);
				return "gets" + n + "," + off + "," + len + " " + v.gets(n, off, len);
			}
			case 7: {
				int n = next(7), off = next(n + 1), len = next(n - off + 2);
				v.puts(n, off, len);
				return "puts" + n + "," + off + "," + len;
			}
			case 8: {
				int p = next(cap + 3) - 1;
				v.b.position(p);
				return "position" + p;
			}
			case 9: {
				int l = next(cap + 3) - 1;
				v.b.limit(l);
				return "limit" + l;
			}
			case 10:
				v.b.mark();
				return "mark";
			case 11:
				v.b.reset();
				return "reset";
			case 12:
				v.b.flip();
				return "flip";
			case 13:
			case 14:
				v.b.clear();
				return "clear";
			case 15:
				v.b.rewind();
				return "rewind";
			case 16:
				v.compact();
				return "compact";
			case 17:
				all.add(v.slice());
				return "slice";
			case 18:
				all.add(v.duplicate());
				return "duplicate";
			case 19:
				if (next(3) == 0) all.add(v.readOnly());
				return "readOnly";
			case 20: {
				View o = all.get(next(all.size()));
				if (o.getClass() != v.getClass() || !full && o == v) return "other";
				v.putAll(o);
				return "putAll" + all.indexOf(o) + " " + o.state();
			}
			case 21: {
				View o = all.get(next(all.size()));
				if (o.getClass() != v.getClass()) return "other";
				return "compare" + all.indexOf(o) + " " + v.b.equals(o.b) + v.compare(o);
			}
			case 22:
				return full || bytes != null ? "hash " + v.b.hashCode() : "-";
			case 23:
				return "info " + v.b.isDirect() + v.b.isReadOnly() + v.b.hasRemaining() + v.b.remaining() + " " + v.array();
			case 24: {
				if (!full) return "-";
				int i = next(cap + 2), n = next(cap + 2);
				all.add(v.slice(i, n));
				return "slice" + i + "," + n;
			}
			case 25: {
				if (!full) return "-";
				View o = all.get(next(all.size()));
				if (o.getClass() != v.getClass()) return "other";
				return "mismatch " + v.mismatch(o);
			}
			case 26: {
				if (!full) return "-";
				int i = next(cap + 1), n = next(7), off = next(n + 1), len = next(n - off + 2);
				return "gets@" + i + "," + n + "," + off + "," + len + " " + v.gets(i, n, off, len);
			}
			case 27: {
				if (!full) return "-";
				int i = next(cap + 1), n = next(7), off = next(n + 1), len = next(n - off + 2);
				v.puts(i, n, off, len);
				return "puts@" + i + "," + n + "," + off + "," + len;
			}
			default:
				if (bytes == null) return "-";
				switch (op - 28) {
					case 0:
					case 1: {
						int t = next(6);
						return "wide" + t + " " + Wide.get(bytes, t, -1);
					}
					case 2:
					case 3: {
						int t = next(6);
						Wide.put(bytes, t, -1, next(30000) - 9000);
						return "wideput" + t;
					}
					case 4:
					case 5: {
						int t = next(6), i = next(cap + 3) - 1;
						return "wide" + t + "@" + i + " " + (i < 0 ? "" : Wide.get(bytes, t, i));
					}
					case 6:
					case 7: {
						int t = next(6), i = next(cap + 3) - 1;
						if (i >= 0) Wide.put(bytes, t, i, next(30000) - 9000);
						return "wideput" + t + "@" + i;
					}
					case 8: {
						boolean big = next(2) == 0;
						bytes.order(big ? ByteOrder.BIG_ENDIAN : ByteOrder.LITTLE_ENDIAN);
						return "order";
					}
					default: {
						int t = next(6);
						all.add(Wide.view(bytes, t));
						return "as" + t;
					}
				}
		}
	}

	/** One line for every eight calls: what each was, what came out, and where the buffer stands after it. */
	public static void runs(final Consumer<String> out, final int count) {
		live = out;
		for (int run = 0; run < count; run++) {
			seed = run * 7919 + 17;
			List<View> all = new ArrayList<>();
			int size = next(40);
			all.add(start(run % 9, size));
			StringBuilder line = new StringBuilder();
			for (int i = 0; i < 96; i++) {
				if (all.size() > 7) all.remove(1 + next(all.size() - 1));
				int at = next(all.size());
				View v = all.get(at);
				String what;
				int op = next(38);
				try {
					what = step(all, v, op);
				} catch (RuntimeException e) {
					what = "op" + op + "!" + e.getClass().getSimpleName();
				}
				line.append(at).append(' ').append(what).append(' ').append(v.state()).append("; ");
				if (i % 8 == 7) {
					emit("buf.run" + run + "." + i / 8 + "=" + line);
					line.setLength(0);
				}
			}
		}
	}

	private static String bytes(final ByteBuffer b) {
		StringBuilder s = new StringBuilder();
		for (int i = b.position(); i < b.limit(); i++) s.append(b.get(i)).append(' ');
		return s + "|" + b;
	}

	public static void run(final Consumer<String> out) {
		runs(out, 120);
		c("position.neg", () -> ByteBuffer.allocate(4).position(-1));
		c("position.big", () -> ByteBuffer.allocate(4).position(5));
		c("limit.neg", () -> ByteBuffer.allocate(4).limit(-1));
		c("limit.big", () -> IntBuffer.allocate(4).limit(5));
		c("allocate.neg", () -> ByteBuffer.allocate(-1));
		c("allocate.neg.int", () -> IntBuffer.allocate(-3));
		c("allocateDirect.neg", () -> ByteBuffer.allocateDirect(-1));
		c("reset", () -> ByteBuffer.allocate(4).reset());
		c("underflow", () -> ByteBuffer.allocate(3).getInt());
		c("overflow", () -> ByteBuffer.allocate(3).putInt(1));
		c("overflow.bulk", () -> FloatBuffer.allocate(1).put(new float[2]));
		c("self", () -> {
			ByteBuffer b = ByteBuffer.allocate(4);
			return b.put(b);
		});
		c("readonly.put", () -> ByteBuffer.allocate(4).asReadOnlyBuffer().put((byte) 1));
		c("readonly.compact", () -> ByteBuffer.allocate(4).asReadOnlyBuffer().compact());
		c("readonly.array", () -> ByteBuffer.allocate(4).asReadOnlyBuffer().array());
		c("readonly.offset", () -> ByteBuffer.allocate(4).asReadOnlyBuffer().arrayOffset());
		c("direct.array", () -> ByteBuffer.allocateDirect(4).array());
		c("direct.offset", () -> ByteBuffer.allocateDirect(4).arrayOffset());
		c("index", () -> ByteBuffer.allocate(4).get(4));
		c("index.neg", () -> ByteBuffer.allocate(4).get(-1));
		c("index.int", () -> ByteBuffer.allocate(4).getInt(1));
		c("slice.bad", () -> ByteBuffer.allocate(4).slice(3, 2));
		c("wrap.bad", () -> ByteBuffer.wrap(new byte[4], 3, 2));
		c("text.heap", () -> ByteBuffer.allocate(4).putShort((short) 1));
		c("text.direct", () -> ByteBuffer.allocateDirect(4));
		c("text.ints", () -> IntBuffer.allocate(4));
		c("text.floats", () -> ByteBuffer.allocate(8).asReadOnlyBuffer().limit());
		c("text.chars", () -> CharBuffer.wrap("hello").position(1) + "|" + CharBuffer.wrap("hello", 1, 4));
		c("order", () -> ByteOrder.nativeOrder() + " " + ByteBuffer.allocate(1).order() + " " + ByteBuffer.allocate(1).order(ByteOrder.LITTLE_ENDIAN).slice().order());
		c("chain", () -> bytes(ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putInt(0x01020304).putChar('x').flip()));
		c("wrap", () -> {
			byte[] a = {1, 2, 3, 4};
			ByteBuffer b = ByteBuffer.wrap(a);
			b.put(1, (byte) 9);
			a[2] = 8;
			return bytes(b) + a[1];
		});
		c("wrap.ints", () -> {
			int[] a = {1, 2, 3, 4};
			IntBuffer b = IntBuffer.wrap(a, 1, 2);
			b.put(9);
			return a[1] + " " + b + " " + b.slice().arrayOffset() + " " + (b.array() == a);
		});
		c("chars.append", () -> {
			CharBuffer b = CharBuffer.allocate(12);
			b.append('a').append("bcd").append("xyz", 1, 2).put("12").put("3456", 1, 3);
			b.flip();
			return b + " " + b.length() + " " + b.charAt(2) + " " + b.subSequence(1, 4) + " " + b.isEmpty();
		});
		c("chars.wrap.put", () -> CharBuffer.wrap("abc").put('x'));
		c("chars.stream", () -> CharBuffer.wrap("abc").chars().sum());
		c("chars.compare", () -> CharBuffer.wrap("abc").compareTo(CharBuffer.wrap("abd")) + " " + CharBuffer.wrap("abc").equals(CharBuffer.wrap(new char[] {'a', 'b', 'c'})));
		c("chars.read", () -> {
			CharBuffer from = CharBuffer.wrap("abcd"), to = CharBuffer.allocate(3);
			int n = from.read(to);
			to.flip();
			return n + " " + to + " " + from;
		});
		c("nan", () -> FloatBuffer.wrap(new float[] {Float.NaN}).equals(FloatBuffer.wrap(new float[] {Float.NaN})) + " " + FloatBuffer.wrap(new float[] {0f}).equals(FloatBuffer.wrap(new float[] {-0f})));
		c("float.bits", () -> Integer.toHexString(ByteBuffer.allocate(4).putInt(0, 0x3fc00001).asFloatBuffer().get(0) == 1.5000001f ? 1 : 0));
		c("aligned", () -> ByteBuffer.allocate(8).alignedSlice(1).capacity());
	}

	public static void main(final String[] args) {
		run(System.out::println);
	}
}
