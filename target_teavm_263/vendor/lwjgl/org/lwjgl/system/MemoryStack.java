// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.lwjgl.system;

import java.nio.ByteBuffer;
import java.nio.IntBuffer;

import org.lwjgl.PointerBuffer;

public final class MemoryStack implements AutoCloseable {
	private static final MemoryStack INSTANCE = new MemoryStack();

	private long[] addrs = new long[64];
	private int addrCount;
	private int[] marks = new int[16];
	private int depth = 1;

	private MemoryStack() {
	}

	public static MemoryStack stackPush() {
		MemoryStack s = INSTANCE;
		if (s.depth == s.marks.length) {
			s.marks = java.util.Arrays.copyOf(s.marks, s.depth * 2);
		}
		s.marks[s.depth++] = s.addrCount;
		return s;
	}

	public static MemoryStack stackGet() {
		return INSTANCE;
	}

	public int getPointer() {
		return Integer.MAX_VALUE - addrCount;
	}

	public void setPointer(int pointer) {
		int start = Integer.MAX_VALUE - pointer;
		if (start < marks[depth - 1] || start > addrCount) {
			throw new IllegalArgumentException("MemoryStack mark is outside the current frame");
		}
		release(start);
	}

	public MemoryStack pop() {
		if (depth <= 1) {
			throw new IllegalStateException("MemoryStack shim: frame underflow (pop()/close() without a matching push())");
		}

		release(marks[--depth]);
		return this;
	}

	private void release(int start) {
		for (int i = addrCount - 1; i >= start; i--) {
			MemoryUtil.nmemFree(addrs[i]);
			addrs[i] = 0L;
		}
		addrCount = start;
	}

	private void record(final long address) {
		if (addrCount == addrs.length) {
			addrs = java.util.Arrays.copyOf(addrs, addrCount * 2);
		}
		addrs[addrCount++] = address;
	}

	@Override
	public void close() {
		pop();
	}

	public long nmalloc(int size) {
		return nmalloc(Pointer.POINTER_SIZE, size);
	}

	public long nmalloc(int alignment, int size) {
		if (alignment <= 0 || (alignment & (alignment - 1)) != 0) {
			throw new IllegalArgumentException("MemoryStack: invalid alignment: " + alignment);
		}
		if (size < 0) {
			throw new IllegalArgumentException("MemoryStack: negative allocation size: " + size);
		}
		long address = MemoryUtil.nmemAlloc((long) Math.max(1, size) + alignment - 1);
		record(address);
		return (address + alignment - 1) & -(long) alignment;
	}

	public ByteBuffer malloc(int size) {
		return MemoryUtil.memByteBuffer(nmalloc(size), size);
	}

	public IntBuffer mallocInt(int capacity) {
		long address = MemoryUtil.nmemAlloc((long) capacity * 4);
		record(address);
		return MemoryUtil.memIntBuffer(address, capacity);
	}

	public PointerBuffer mallocPointer(int capacity) {
		long address = MemoryUtil.nmemAlloc((long) capacity * 8);
		record(address);
		return new PointerBuffer(MemoryUtil.memLongBuffer(address, capacity));
	}

	public MemoryStack push() {
		return stackPush();
	}

	public long ncalloc(int alignment, int num, int size) {
		long bytes = (long) num * size;
		if (num < 0 || size < 0 || bytes > Integer.MAX_VALUE) {
			throw new IllegalArgumentException("MemoryStack: calloc size out of range: " + num + " * " + size);
		}
		long address = nmalloc(alignment, (int) bytes);
		if (bytes > 0) {
			MemoryUtil.memSet(address, 0, bytes);
		}
		return address;
	}

	public ByteBuffer calloc(int size) {
		return MemoryUtil.memByteBuffer(ncalloc(Pointer.POINTER_SIZE, 1, size), size);
	}

	public IntBuffer callocInt(int capacity) {
		return MemoryUtil.memIntBuffer(ncalloc(4, capacity, 4), capacity);
	}

	public IntBuffer ints(int value) {
		IntBuffer buffer = mallocInt(1);
		buffer.put(0, value);
		return buffer;
	}

	public java.nio.LongBuffer mallocLong(int capacity) {
		return MemoryUtil.memLongBuffer(nmalloc(8, capacity * 8), capacity);
	}

	public java.nio.LongBuffer callocLong(int capacity) {
		return MemoryUtil.memLongBuffer(ncalloc(8, capacity, 8), capacity);
	}

	public java.nio.LongBuffer longs(long value) {
		java.nio.LongBuffer buffer = mallocLong(1);
		buffer.put(0, value);
		return buffer;
	}

	public java.nio.FloatBuffer mallocFloat(int capacity) {
		return MemoryUtil.memByteBuffer(nmalloc(4, capacity * 4), capacity * 4).asFloatBuffer();
	}

	public java.nio.FloatBuffer callocFloat(int capacity) {
		return MemoryUtil.memByteBuffer(ncalloc(4, capacity, 4), capacity * 4).asFloatBuffer();
	}

	public PointerBuffer callocPointer(int capacity) {
		return new PointerBuffer(MemoryUtil.memLongBuffer(ncalloc(8, capacity, 8), capacity));
	}

	public ByteBuffer UTF8(CharSequence text) {
		return UTF8(text, true);
	}

	public ByteBuffer UTF8(CharSequence text, boolean nullTerminated) {
		ByteBuffer encoded = MemoryUtil.memUTF8(text, nullTerminated);
		record(MemoryUtil.memAddress(encoded));
		return encoded;
	}

	public ByteBuffer ASCII(CharSequence text) {
		return ASCII(text, true);
	}

	public ByteBuffer ASCII(CharSequence text, boolean nullTerminated) {
		int length = text.length();
		ByteBuffer buffer = malloc(length + (nullTerminated ? 1 : 0));
		for (int i = 0; i < length; i++) {
			buffer.put(i, (byte) text.charAt(i));
		}
		if (nullTerminated) {
			buffer.put(length, (byte) 0);
		}
		return buffer;
	}

	// What follows the game does not use. Mods do.

	public static MemoryStack create() {
		return INSTANCE;
	}

	public static MemoryStack create(int size) {
		return INSTANCE;
	}

	public static MemoryStack stackPop() {
		return INSTANCE.pop();
	}

	public int getFrameIndex() {
		return depth - 1;
	}

	/** Where the last allocation lies: what nUTF8 and its like just wrote. */
	public long getPointerAddress() {
		return addrCount == 0 ? 0L : addrs[addrCount - 1] + Pointer.POINTER_SIZE - 1 & -(long) Pointer.POINTER_SIZE;
	}

	public long getAddress() {
		return getPointerAddress();
	}

	public ByteBuffer malloc(int alignment, int size) {
		return MemoryUtil.memByteBuffer(nmalloc(alignment, size), size);
	}

	public ByteBuffer calloc(int alignment, int size) {
		return MemoryUtil.memByteBuffer(ncalloc(alignment, size, 1), size);
	}

	public ByteBuffer bytes(byte value) {
		return bytes(new byte[] {value});
	}

	public ByteBuffer bytes(byte... values) {
		ByteBuffer result = malloc(values.length);
		for (int i = 0; i < values.length; i++) {
			result.put(i, values[i]);
		}
		return result;
	}

	public java.nio.ShortBuffer mallocShort(int capacity) {
		return MemoryUtil.memShortBuffer(nmalloc(2, capacity * 2), capacity);
	}

	public java.nio.ShortBuffer callocShort(int capacity) {
		return MemoryUtil.memShortBuffer(ncalloc(2, capacity, 2), capacity);
	}

	public java.nio.DoubleBuffer mallocDouble(int capacity) {
		return MemoryUtil.memDoubleBuffer(nmalloc(8, capacity * 8), capacity);
	}

	public java.nio.DoubleBuffer callocDouble(int capacity) {
		return MemoryUtil.memDoubleBuffer(ncalloc(8, capacity, 8), capacity);
	}

	public java.nio.ShortBuffer shorts(short value) {
		return shorts(new short[] {value});
	}

	public java.nio.ShortBuffer shorts(short... values) {
		java.nio.ShortBuffer result = mallocShort(values.length);
		for (int i = 0; i < values.length; i++) {
			result.put(i, values[i]);
		}
		return result;
	}

	public java.nio.DoubleBuffer doubles(double value) {
		return doubles(new double[] {value});
	}

	public java.nio.DoubleBuffer doubles(double... values) {
		java.nio.DoubleBuffer result = mallocDouble(values.length);
		for (int i = 0; i < values.length; i++) {
			result.put(i, values[i]);
		}
		return result;
	}

	public java.nio.FloatBuffer floats(float value) {
		return floats(new float[] {value});
	}

	public PointerBuffer pointers(long value) {
		return pointers(new long[] {value});
	}

	public PointerBuffer pointers(java.nio.Buffer value) {
		return pointers(new long[] {MemoryUtil.memAddress(value)});
	}

	public PointerBuffer pointers(Pointer value) {
		return pointers(new long[] {value.address()});
	}

	public IntBuffer ints(int x, int y) {
		return ints(new int[] {x, y});
	}

	public IntBuffer ints(int x, int y, int z) {
		return ints(new int[] {x, y, z});
	}

	public IntBuffer ints(int x, int y, int z, int w) {
		return ints(new int[] {x, y, z, w});
	}

	public IntBuffer ints(int... values) {
		IntBuffer result = mallocInt(values.length);
		for (int i = 0; i < values.length; i++) {
			result.put(i, values[i]);
		}
		return result;
	}

	public java.nio.LongBuffer longs(long x, long y) {
		return longs(new long[] {x, y});
	}

	public java.nio.LongBuffer longs(long x, long y, long z) {
		return longs(new long[] {x, y, z});
	}

	public java.nio.LongBuffer longs(long x, long y, long z, long w) {
		return longs(new long[] {x, y, z, w});
	}

	public java.nio.LongBuffer longs(long... values) {
		java.nio.LongBuffer result = mallocLong(values.length);
		for (int i = 0; i < values.length; i++) {
			result.put(i, values[i]);
		}
		return result;
	}

	public java.nio.FloatBuffer floats(float x, float y) {
		return floats(new float[] {x, y});
	}

	public java.nio.FloatBuffer floats(float x, float y, float z) {
		return floats(new float[] {x, y, z});
	}

	public java.nio.FloatBuffer floats(float x, float y, float z, float w) {
		return floats(new float[] {x, y, z, w});
	}

	public java.nio.FloatBuffer floats(float... values) {
		java.nio.FloatBuffer result = mallocFloat(values.length);
		for (int i = 0; i < values.length; i++) {
			result.put(i, values[i]);
		}
		return result;
	}

	public PointerBuffer pointers(long x, long y) {
		return pointers(new long[] {x, y});
	}

	public PointerBuffer pointers(long x, long y, long z) {
		return pointers(new long[] {x, y, z});
	}

	public PointerBuffer pointers(long x, long y, long z, long w) {
		return pointers(new long[] {x, y, z, w});
	}

	public PointerBuffer pointers(long... values) {
		PointerBuffer result = mallocPointer(values.length);
		for (int i = 0; i < values.length; i++) {
			result.put(i, values[i]);
		}
		return result;
	}

	public int nASCII(CharSequence text, boolean nullTerminated) {
		return ASCII(text, nullTerminated).remaining();
	}

	public int nUTF8(CharSequence text, boolean nullTerminated) {
		int size = MemoryUtil.memLengthUTF8(text, nullTerminated);
		MemoryUtil.memUTF8(text, nullTerminated, malloc(size));
		return size;
	}

	public int nUTF16(CharSequence text, boolean nullTerminated) {
		return UTF16(text, nullTerminated).remaining();
	}

	public int nASCIISafe(CharSequence text, boolean nullTerminated) {
		return text == null ? 0 : nASCII(text, nullTerminated);
	}

	public int nUTF8Safe(CharSequence text, boolean nullTerminated) {
		return text == null ? 0 : nUTF8(text, nullTerminated);
	}

	public int nUTF16Safe(CharSequence text, boolean nullTerminated) {
		return text == null ? 0 : nUTF16(text, nullTerminated);
	}

	public ByteBuffer UTF16(CharSequence text) {
		return UTF16(text, true);
	}

	public ByteBuffer UTF16(CharSequence text, boolean nullTerminated) {
		ByteBuffer result = malloc(MemoryUtil.memLengthUTF16(text, nullTerminated));
		MemoryUtil.memUTF16(text, nullTerminated, result);
		return result;
	}

	public ByteBuffer ASCIISafe(CharSequence text) {
		return text == null ? null : ASCII(text, true);
	}

	public ByteBuffer ASCIISafe(CharSequence text, boolean nullTerminated) {
		return text == null ? null : ASCII(text, nullTerminated);
	}

	public static ByteBuffer stackASCII(CharSequence text) {
		return INSTANCE.ASCII(text, true);
	}

	public static ByteBuffer stackASCII(CharSequence text, boolean nullTerminated) {
		return INSTANCE.ASCII(text, nullTerminated);
	}

	public static ByteBuffer stackASCIISafe(CharSequence text) {
		return INSTANCE.ASCIISafe(text, true);
	}

	public static ByteBuffer stackASCIISafe(CharSequence text, boolean nullTerminated) {
		return INSTANCE.ASCIISafe(text, nullTerminated);
	}

	public ByteBuffer UTF8Safe(CharSequence text) {
		return text == null ? null : UTF8(text, true);
	}

	public ByteBuffer UTF8Safe(CharSequence text, boolean nullTerminated) {
		return text == null ? null : UTF8(text, nullTerminated);
	}

	public static ByteBuffer stackUTF8(CharSequence text) {
		return INSTANCE.UTF8(text, true);
	}

	public static ByteBuffer stackUTF8(CharSequence text, boolean nullTerminated) {
		return INSTANCE.UTF8(text, nullTerminated);
	}

	public static ByteBuffer stackUTF8Safe(CharSequence text) {
		return INSTANCE.UTF8Safe(text, true);
	}

	public static ByteBuffer stackUTF8Safe(CharSequence text, boolean nullTerminated) {
		return INSTANCE.UTF8Safe(text, nullTerminated);
	}

	public ByteBuffer UTF16Safe(CharSequence text) {
		return text == null ? null : UTF16(text, true);
	}

	public ByteBuffer UTF16Safe(CharSequence text, boolean nullTerminated) {
		return text == null ? null : UTF16(text, nullTerminated);
	}

	public static ByteBuffer stackUTF16(CharSequence text) {
		return INSTANCE.UTF16(text, true);
	}

	public static ByteBuffer stackUTF16(CharSequence text, boolean nullTerminated) {
		return INSTANCE.UTF16(text, nullTerminated);
	}

	public static ByteBuffer stackUTF16Safe(CharSequence text) {
		return INSTANCE.UTF16Safe(text, true);
	}

	public static ByteBuffer stackUTF16Safe(CharSequence text, boolean nullTerminated) {
		return INSTANCE.UTF16Safe(text, nullTerminated);
	}

	public static long nstackMalloc(int size) {
		return INSTANCE.nmalloc(size);
	}

	public static long nstackMalloc(int alignment, int size) {
		return INSTANCE.nmalloc(alignment, size);
	}

	public static long nstackCalloc(int alignment, int num, int size) {
		return INSTANCE.ncalloc(alignment, num, size);
	}

	public static ByteBuffer stackMalloc(int size) {
		return INSTANCE.malloc(size);
	}

	public static ByteBuffer stackCalloc(int size) {
		return INSTANCE.calloc(size);
	}

	public static java.nio.ShortBuffer stackMallocShort(int capacity) {
		return INSTANCE.mallocShort(capacity);
	}

	public static java.nio.ShortBuffer stackCallocShort(int capacity) {
		return INSTANCE.callocShort(capacity);
	}

	public static IntBuffer stackMallocInt(int capacity) {
		return INSTANCE.mallocInt(capacity);
	}

	public static IntBuffer stackCallocInt(int capacity) {
		return INSTANCE.callocInt(capacity);
	}

	public static java.nio.LongBuffer stackMallocLong(int capacity) {
		return INSTANCE.mallocLong(capacity);
	}

	public static java.nio.LongBuffer stackCallocLong(int capacity) {
		return INSTANCE.callocLong(capacity);
	}

	public static java.nio.FloatBuffer stackMallocFloat(int capacity) {
		return INSTANCE.mallocFloat(capacity);
	}

	public static java.nio.FloatBuffer stackCallocFloat(int capacity) {
		return INSTANCE.callocFloat(capacity);
	}

	public static java.nio.DoubleBuffer stackMallocDouble(int capacity) {
		return INSTANCE.mallocDouble(capacity);
	}

	public static java.nio.DoubleBuffer stackCallocDouble(int capacity) {
		return INSTANCE.callocDouble(capacity);
	}

	public static PointerBuffer stackMallocPointer(int capacity) {
		return INSTANCE.mallocPointer(capacity);
	}

	public static PointerBuffer stackCallocPointer(int capacity) {
		return INSTANCE.callocPointer(capacity);
	}

	public static IntBuffer stackInts(int x) {
		return INSTANCE.ints(x);
	}

	public static IntBuffer stackInts(int x, int y) {
		return INSTANCE.ints(x, y);
	}

	public static IntBuffer stackInts(int x, int y, int z) {
		return INSTANCE.ints(x, y, z);
	}

	public static IntBuffer stackInts(int x, int y, int z, int w) {
		return INSTANCE.ints(x, y, z, w);
	}

	public static IntBuffer stackInts(int... values) {
		return INSTANCE.ints(values);
	}

	public static java.nio.LongBuffer stackLongs(long x) {
		return INSTANCE.longs(x);
	}

	public static java.nio.LongBuffer stackLongs(long x, long y) {
		return INSTANCE.longs(x, y);
	}

	public static java.nio.LongBuffer stackLongs(long x, long y, long z) {
		return INSTANCE.longs(x, y, z);
	}

	public static java.nio.LongBuffer stackLongs(long x, long y, long z, long w) {
		return INSTANCE.longs(x, y, z, w);
	}

	public static java.nio.LongBuffer stackLongs(long... values) {
		return INSTANCE.longs(values);
	}

	public static java.nio.FloatBuffer stackFloats(float x) {
		return INSTANCE.floats(x);
	}

	public static java.nio.FloatBuffer stackFloats(float x, float y) {
		return INSTANCE.floats(x, y);
	}

	public static java.nio.FloatBuffer stackFloats(float x, float y, float z) {
		return INSTANCE.floats(x, y, z);
	}

	public static java.nio.FloatBuffer stackFloats(float x, float y, float z, float w) {
		return INSTANCE.floats(x, y, z, w);
	}

	public static java.nio.FloatBuffer stackFloats(float... values) {
		return INSTANCE.floats(values);
	}

	public static PointerBuffer stackPointers(long x) {
		return INSTANCE.pointers(x);
	}

	public static PointerBuffer stackPointers(long x, long y) {
		return INSTANCE.pointers(x, y);
	}

	public static PointerBuffer stackPointers(long x, long y, long z) {
		return INSTANCE.pointers(x, y, z);
	}

	public static PointerBuffer stackPointers(long x, long y, long z, long w) {
		return INSTANCE.pointers(x, y, z, w);
	}

	public static PointerBuffer stackPointers(long... values) {
		return INSTANCE.pointers(values);
	}
}
