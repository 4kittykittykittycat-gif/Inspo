// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import org.teavm.jso.JSObject;
import org.teavm.jso.typedarrays.Int8Array;

/** How JavaScript reads and writes arrays of the engine: one element at a time, or in blocks through direct memory. */
public final class ArrayExports {
	/** Size of the block both sides copy through, in bytes. */
	private static final int SIZE = 1 << 16;
	private static ByteBuffer block;

	private ArrayExports() {
	}

	/** The element type as a descriptor character, L for objects, 0 if the object is no array. */
	public static int x_arrayKind(JSObject array) {
		Object o = Ref.in(array);
		// Wasm GC uses the same physical storage type for boolean[] and byte[].
		// Their Java component classes still differ, even when instanceof matches both.
		if (o == null) return 0;
		return o instanceof Object[] ? 'L' : o instanceof int[] ? 'I' : o instanceof float[] ? 'F' : o.getClass() == byte[].class ? 'B'
			: o instanceof double[] ? 'D' : o instanceof long[] ? 'J' : o instanceof char[] ? 'C' : o instanceof short[] ? 'S'
			: o instanceof boolean[] ? 'Z' : 0;
	}

	public static int x_arrayLength(JSObject array) {
		return java.lang.reflect.Array.getLength(Ref.in(array));
	}

	public static JSObject x_newArray(int kind, int length) {
		// One return each: the compiler gives arrays of different elements no common type.
		switch (kind) {
			case 'I':
				return Ref.out(new int[length]);
			case 'F':
				return Ref.out(new float[length]);
			case 'B':
				return Ref.out(new byte[length]);
			case 'D':
				return Ref.out(new double[length]);
			case 'J':
				return Ref.out(new long[length]);
			case 'C':
				return Ref.out(new char[length]);
			case 'S':
				return Ref.out(new short[length]);
			case 'Z':
				return Ref.out(new boolean[length]);
			default:
				return Ref.out(new Object[length]);
		}
	}

	// Single elements. JavaScript has checked the index.

	public static int x_getI(JSObject array, int index) {
		return ((int[]) Ref.in(array))[index];
	}

	public static float x_getF(JSObject array, int index) {
		return ((float[]) Ref.in(array))[index];
	}

	public static int x_getB(JSObject array, int index) {
		return ((byte[]) Ref.in(array))[index];
	}

	public static double x_getD(JSObject array, int index) {
		return ((double[]) Ref.in(array))[index];
	}

	public static long x_getJ(JSObject array, int index) {
		return ((long[]) Ref.in(array))[index];
	}

	public static int x_getC(JSObject array, int index) {
		return ((char[]) Ref.in(array))[index];
	}

	public static int x_getS(JSObject array, int index) {
		return ((short[]) Ref.in(array))[index];
	}

	public static int x_getZ(JSObject array, int index) {
		return ((boolean[]) Ref.in(array))[index] ? 1 : 0;
	}

	public static JSObject x_getL(JSObject array, int index) {
		return H.js(((Object[]) Ref.in(array))[index]);
	}

	public static void x_setI(JSObject array, int index, int value) {
		((int[]) Ref.in(array))[index] = value;
	}

	public static void x_setF(JSObject array, int index, float value) {
		((float[]) Ref.in(array))[index] = value;
	}

	public static void x_setB(JSObject array, int index, int value) {
		((byte[]) Ref.in(array))[index] = (byte) value;
	}

	public static void x_setD(JSObject array, int index, double value) {
		((double[]) Ref.in(array))[index] = value;
	}

	public static void x_setJ(JSObject array, int index, long value) {
		((long[]) Ref.in(array))[index] = value;
	}

	public static void x_setC(JSObject array, int index, int value) {
		((char[]) Ref.in(array))[index] = (char) value;
	}

	public static void x_setS(JSObject array, int index, int value) {
		((short[]) Ref.in(array))[index] = (short) value;
	}

	public static void x_setZ(JSObject array, int index, int value) {
		((boolean[]) Ref.in(array))[index] = value != 0;
	}

	public static void x_setL(JSObject array, int index, JSObject value) {
		((Object[]) Ref.in(array))[index] = Ref.in(value);
	}

	// Blocks.

	static ByteBuffer block() {
		if (block == null) {
			block = ByteBuffer.allocateDirect(SIZE).order(ByteOrder.LITTLE_ENDIAN);
		}
		block.clear();
		return block;
	}

	/** The block as JavaScript sees it. Memory that grows takes its views away; then JavaScript asks again. */
	public static JSObject x_block() {
		return Int8Array.fromJavaBuffer(block());
	}

	/** Copies elements of a primitive array into the block. */
	public static void x_save(JSObject array, int from, int count) {
		Object o = Ref.in(array);
		ByteBuffer to = block();
		if (o.getClass() == byte[].class) {
			to.put((byte[]) o, from, count);
		} else if (o instanceof int[]) {
			to.asIntBuffer().put((int[]) o, from, count);
		} else if (o instanceof float[]) {
			to.asFloatBuffer().put((float[]) o, from, count);
		} else if (o instanceof long[]) {
			to.asLongBuffer().put((long[]) o, from, count);
		} else if (o instanceof double[]) {
			to.asDoubleBuffer().put((double[]) o, from, count);
		} else if (o instanceof short[]) {
			to.asShortBuffer().put((short[]) o, from, count);
		} else if (o instanceof char[]) {
			to.asCharBuffer().put((char[]) o, from, count);
		} else {
			boolean[] flags = (boolean[]) o;
			for (int i = 0; i < count; i++) {
				to.put(i, (byte) (flags[from + i] ? 1 : 0));
			}
		}
	}

	/** Copies the block into elements of a primitive array. */
	public static void x_load(JSObject array, int at, int count) {
		Object o = Ref.in(array);
		ByteBuffer from = block();
		if (o.getClass() == byte[].class) {
			from.get((byte[]) o, at, count);
		} else if (o instanceof int[]) {
			from.asIntBuffer().get((int[]) o, at, count);
		} else if (o instanceof float[]) {
			from.asFloatBuffer().get((float[]) o, at, count);
		} else if (o instanceof long[]) {
			from.asLongBuffer().get((long[]) o, at, count);
		} else if (o instanceof double[]) {
			from.asDoubleBuffer().get((double[]) o, at, count);
		} else if (o instanceof short[]) {
			from.asShortBuffer().get((short[]) o, at, count);
		} else if (o instanceof char[]) {
			from.asCharBuffer().get((char[]) o, at, count);
		} else {
			boolean[] flags = (boolean[]) o;
			for (int i = 0; i < count; i++) {
				flags[at + i] = from.get(i) != 0;
			}
		}
	}
}
