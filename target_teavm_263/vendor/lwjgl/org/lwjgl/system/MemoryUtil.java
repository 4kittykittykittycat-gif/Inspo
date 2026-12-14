// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.lwjgl.system;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.CharBuffer;
import java.nio.DoubleBuffer;
import java.nio.FloatBuffer;
import java.nio.IntBuffer;
import java.nio.LongBuffer;
import java.nio.ShortBuffer;
import java.nio.charset.StandardCharsets;
import java.util.IdentityHashMap;
import org.lwjgl.PointerBuffer;
import org.teavm.classlib.PlatformDetector;
import org.teavm.interop.Address;
import org.teavm.runtime.heap.Heap;

public final class MemoryUtil {
	public static final long NULL = 0L;

	public static final boolean LINEAR = PlatformDetector.isWebAssemblyGC();
	private static final long FOREIGN_BASE = 1L << 40;

	private static final class Block {
		final byte[] array;
		final long base;
		final int size;
		final boolean foreign;
		java.util.List<Buffer> views;

		Block(byte[] array, long base, int size, boolean foreign) {
			this.array = array;
			this.base = base;
			this.size = size;
			this.foreign = foreign;
		}
	}

	/**
	 * Zero-boxing open-addressed primitive {@code long -> int} hash table (linear probing, power-of-2
	 * capacity, empty={@code 0L}, tombstone={@code -1L}, rehash/compact at load &gt; 60%).
	 */
	static final class LongIntMap {
		static final long EMPTY = 0L;
		static final long TOMBSTONE = -1L;

		long[] keys;
		int[] vals;
		int mask;
		int size;
		int used;
		int threshold;

		LongIntMap(int initialCapacity) {
			int cap = 16;
			while (cap < initialCapacity) {
				cap <<= 1;
			}
			this.keys = new long[cap];
			this.vals = new int[cap];
			this.mask = cap - 1;
			this.threshold = (cap * 3) / 5;
		}

		static int hash(long key) {
			int h = (int) (key ^ (key >>> 32));
			h ^= (h >>> 16);
			h *= 0x7feb352d;
			h ^= (h >>> 15);
			return h;
		}

		int size() {
			return size;
		}

		void put(long key, int val) {
			if (used >= threshold) {
				rehash(size * 2 >= keys.length ? (keys.length << 1) : keys.length);
			}
			long[] ks = this.keys;
			int m = this.mask;
			int idx = hash(key) & m;
			int firstTomb = -1;
			while (true) {
				long k = ks[idx];
				if (k == EMPTY) {
					int target = firstTomb >= 0 ? firstTomb : idx;
					ks[target] = key;
					this.vals[target] = val;
					this.size++;
					if (firstTomb < 0) {
						this.used++;
					}
					return;
				}
				if (k == key) {
					this.vals[idx] = val;
					return;
				}
				if (k == TOMBSTONE && firstTomb < 0) {
					firstTomb = idx;
				}
				idx = (idx + 1) & m;
			}
		}

		int get(long key) {
			if (size == 0) {
				return -1;
			}
			long[] ks = this.keys;
			int m = this.mask;
			int idx = hash(key) & m;
			while (true) {
				long k = ks[idx];
				if (k == EMPTY) {
					return -1;
				}
				if (k == key) {
					return this.vals[idx];
				}
				idx = (idx + 1) & m;
			}
		}

		int remove(long key) {
			if (size == 0) {
				return -1;
			}
			long[] ks = this.keys;
			int m = this.mask;
			int idx = hash(key) & m;
			while (true) {
				long k = ks[idx];
				if (k == EMPTY) {
					return -1;
				}
				if (k == key) {
					int old = this.vals[idx];
					ks[idx] = TOMBSTONE;
					this.size--;
					return old;
				}
				idx = (idx + 1) & m;
			}
		}

		int copyEncodedValues(long[] dst, int offset) {
			long[] ks = this.keys;
			int[] vs = this.vals;
			int k = offset;
			for (int i = 0, n = ks.length; i < n; i++) {
				long key = ks[i];
				if (key != EMPTY && key != TOMBSTONE) {
					dst[k++] = (long) vs[i] << 1;
				}
			}
			return k;
		}

		private void rehash(int newCap) {
			long[] oldK = this.keys;
			int[] oldV = this.vals;
			long[] newK = new long[newCap];
			int[] newV = new int[newCap];
			int m = newCap - 1;
			int live = 0;
			for (int i = 0, n = oldK.length; i < n; i++) {
				long k = oldK[i];
				if (k != EMPTY && k != TOMBSTONE) {
					int idx = hash(k) & m;
					while (newK[idx] != EMPTY) {
						idx = (idx + 1) & m;
					}
					newK[idx] = k;
					newV[idx] = oldV[i];
					live++;
				}
			}
			this.keys = newK;
			this.vals = newV;
			this.mask = m;
			this.size = live;
			this.used = live;
			this.threshold = (newCap * 3) / 5;
		}
	}

	/**
	 * Zero-boxing open-addressed primitive {@code long -> long} hash table for aligned allocations.
	 */
	static final class LongLongMap {
		static final long EMPTY = 0L;
		static final long TOMBSTONE = -1L;

		long[] keys;
		long[] vals;
		int mask;
		int size;
		int used;
		int threshold;

		LongLongMap(int initialCapacity) {
			int cap = 16;
			while (cap < initialCapacity) {
				cap <<= 1;
			}
			this.keys = new long[cap];
			this.vals = new long[cap];
			this.mask = cap - 1;
			this.threshold = (cap * 3) / 5;
		}

		int size() {
			return size;
		}

		void put(long key, long val) {
			if (used >= threshold) {
				rehash(size * 2 >= keys.length ? (keys.length << 1) : keys.length);
			}
			long[] ks = this.keys;
			int m = this.mask;
			int idx = LongIntMap.hash(key) & m;
			int firstTomb = -1;
			while (true) {
				long k = ks[idx];
				if (k == EMPTY) {
					int target = firstTomb >= 0 ? firstTomb : idx;
					ks[target] = key;
					this.vals[target] = val;
					this.size++;
					if (firstTomb < 0) {
						this.used++;
					}
					return;
				}
				if (k == key) {
					this.vals[idx] = val;
					return;
				}
				if (k == TOMBSTONE && firstTomb < 0) {
					firstTomb = idx;
				}
				idx = (idx + 1) & m;
			}
		}

		boolean containsKey(long key) {
			if (size == 0) {
				return false;
			}
			long[] ks = this.keys;
			int m = this.mask;
			int idx = LongIntMap.hash(key) & m;
			while (true) {
				long k = ks[idx];
				if (k == EMPTY) {
					return false;
				}
				if (k == key) {
					return true;
				}
				idx = (idx + 1) & m;
			}
		}

		long remove(long key) {
			if (size == 0) {
				return 0L;
			}
			long[] ks = this.keys;
			int m = this.mask;
			int idx = LongIntMap.hash(key) & m;
			while (true) {
				long k = ks[idx];
				if (k == EMPTY) {
					return 0L;
				}
				if (k == key) {
					long old = this.vals[idx];
					ks[idx] = TOMBSTONE;
					this.size--;
					return old;
				}
				idx = (idx + 1) & m;
			}
		}

		private void rehash(int newCap) {
			long[] oldK = this.keys;
			long[] oldV = this.vals;
			long[] newK = new long[newCap];
			long[] newV = new long[newCap];
			int m = newCap - 1;
			int live = 0;
			for (int i = 0, n = oldK.length; i < n; i++) {
				long k = oldK[i];
				if (k != EMPTY && k != TOMBSTONE) {
					int idx = LongIntMap.hash(k) & m;
					while (newK[idx] != EMPTY) {
						idx = (idx + 1) & m;
					}
					newK[idx] = k;
					newV[idx] = oldV[i];
					live++;
				}
			}
			this.keys = newK;
			this.vals = newV;
			this.mask = m;
			this.size = live;
			this.used = live;
			this.threshold = (newCap * 3) / 5;
		}
	}

	private static long nextAddress = LINEAR ? FOREIGN_BASE : 0x100000L;
	private static final IdentityHashMap<byte[], Block> byArray = new IdentityHashMap<>();
	private static final IdentityHashMap<Buffer, long[]> typed = new IdentityHashMap<>();

	private static long[] blockBase = new long[256];
	private static Block[] blockAt = new Block[256];
	private static int blockCount;
	private static Block lastResolved;

	static final LongIntMap linearSizes = new LongIntMap(256);
	private static long linearLiveBytes;
	static final LongLongMap alignedBases = new LongLongMap(16);

	private MemoryUtil() {
	}

	private static boolean linear(long address) {
		return LINEAR && address < FOREIGN_BASE;
	}

	private static Address at(long address) {
		return Address.fromInt((int) address);
	}

	private static void indexInsert(long base, Block block) {
		if (blockCount == blockBase.length) {
			blockBase = java.util.Arrays.copyOf(blockBase, blockCount * 2);
			blockAt = java.util.Arrays.copyOf(blockAt, blockCount * 2);
		}
		assert blockCount == 0 || base > blockBase[blockCount - 1] : "fake-heap index insert out of order";
		blockBase[blockCount] = base;
		blockAt[blockCount] = block;
		blockCount++;
	}

	private static int indexFloor(long address) {
		int lo = 0;
		int hi = blockCount - 1;
		int found = -1;
		while (lo <= hi) {
			int mid = (lo + hi) >>> 1;
			if (blockBase[mid] <= address) {
				found = mid;
				lo = mid + 1;
			} else {
				hi = mid - 1;
			}
		}
		return found;
	}

	private static Block newBlock(int size) {
		long base = nextAddress;
		nextAddress = (base + size + 15L) & ~15L;
		byte[] array = new byte[size];
		Block block = new Block(array, base, size, false);
		indexInsert(base, block);
		byArray.put(array, block);
		churnBlocksMinted++;
		return block;
	}

	public static boolean legacyChurn;
	static Object churnSink;

	private static Block resolve(long address) {
		if (legacyChurn) {
			churnSink = Long.valueOf(address);
		}
		Block cached = lastResolved;
		if (cached != null && address >= cached.base && address - cached.base < cached.size) {
			churnResolveHits++;
			return cached;
		}
		churnResolveMisses++;
		int i = indexFloor(address);
		Block block = i < 0 ? null : blockAt[i];
		if (block == null || address - block.base >= block.size) {
			throw new IllegalStateException("MemoryUtil shim: address 0x" + Long.toHexString(address) + " is not backed by any live allocation");
		}
		lastResolved = block;
		return block;
	}

	private static Block resolveRange(long address, int width) {
		Block block = resolve(address);
		int offset = (int) (address - block.base);
		if (width < 0 || width > block.size - offset) {
			throw new IllegalStateException("MemoryUtil shim: " + width + "-byte access at 0x" + Long.toHexString(address) + " overruns its " + block.size + "-byte allocation");
		}
		return block;
	}

	private static Block registerArray(byte[] array) {
		Block block = byArray.get(array);
		if (block == null) {
			long base = nextAddress;
			nextAddress = (base + array.length + 15L) & ~15L;
			block = new Block(array, base, array.length, true);
			indexInsert(base, block);
			byArray.put(array, block);
			churnForeignRegistered++;
		}
		return block;
	}

	static int churnResolveHits;
	static int churnResolveMisses;
	static int churnBlocksMinted;
	static int churnForeignRegistered;
	static int churnViewsMinted;

	public static int[] churnCounters() {
		return new int[] { churnResolveHits, churnResolveMisses, churnBlocksMinted, churnForeignRegistered, churnViewsMinted };
	}

	public static long[] debugStats() {
		long blocks = linearSizes.size();
		long bytes = linearLiveBytes;
		long foreign = 0;
		long foreignBytes = 0;
		for (int i = 0; i < blockCount; i++) {
			Block block = blockAt[i];
			blocks++;
			bytes += block.size;
			if (block.foreign) {
				foreign++;
				foreignBytes += block.size;
			}
		}
		return new long[] { blocks, bytes, foreign, foreignBytes, typed.size(), nextAddress };
	}

	public static long[] debugTopBlocks(int n) {
		long[] sizes = new long[blockCount + linearSizes.size()];
		int k = 0;
		for (int i = 0; i < blockCount; i++) {
			Block block = blockAt[i];
			sizes[k++] = ((long) block.size << 1) | (block.foreign ? 1L : 0L);
		}
		k = linearSizes.copyEncodedValues(sizes, k);
		java.util.Arrays.sort(sizes, 0, k);
		int take = Math.min(n, k);
		long[] out = new long[take];
		for (int j = 0; j < take; j++) {
			out[j] = sizes[k - 1 - j];
		}
		return out;
	}

	private static long addressOfTyped(Buffer buffer, int elementSize) {
		long[] rec = typed.get(buffer);
		if (rec == null) {
			throw new IllegalStateException("MemoryUtil shim: " + buffer.getClass().getSimpleName() + " was not allocated through this shim (MemoryUtil/MemoryStack/PointerBuffer), or its allocation has since been freed; cannot resolve its address");
		}
		return rec[0] + (long) buffer.position() * elementSize;
	}

	public static long memAddress(ByteBuffer buffer) {
		if (buffer.hasArray()) {
			Block block = registerArray(buffer.array());
			return block.base + buffer.arrayOffset() + buffer.position();
		}
		if (LINEAR) {
			long a = LinearMemory.address(buffer);
			if (a >= 0) {
				return a;
			}
		}
		return addressOfTyped(buffer, 1);
	}

	public static long memAddress(ByteBuffer buffer, int position) {
		return memAddress(buffer) - buffer.position() + position;
	}

	public static long memLinearAddress(ByteBuffer buffer) {
		return LINEAR && !buffer.hasArray() ? LinearMemory.address(buffer) : -1L;
	}

	public static long memAddress(IntBuffer buffer) {
		if (LINEAR) {
			long a = LinearMemory.address(buffer);
			if (a >= 0) {
				return a;
			}
		}
		return addressOfTyped(buffer, 4);
	}

	public static long memAddress(LongBuffer buffer) {
		if (LINEAR) {
			long a = LinearMemory.address(buffer);
			if (a >= 0) {
				return a;
			}
		}
		return addressOfTyped(buffer, 8);
	}

	public static long memAddress(PointerBuffer buffer) {
		return buffer.address();
	}

	public static long memAddress(CustomBuffer buffer) {
		return buffer.address();
	}

	public static ByteBuffer memByteBuffer(long address, int capacity) {
		churnViewsMinted++;
		if (linear(address)) {
			return LinearMemory.wrap((int) address, capacity);
		}
		Block block = resolveRange(address, capacity);
		int offset = (int) (address - block.base);
		return ((ByteBuffer) ByteBuffer.wrap(block.array, offset, capacity).slice()).order(ByteOrder.LITTLE_ENDIAN);
	}

	/**
	 * Retargets an existing writable linear-memory {@link ByteBuffer} view in-place to
	 * {@code [address, address + capacity)} without allocating a new wrapper object.
	 */
	public static boolean memRetargetByteBuffer(ByteBuffer buffer, long address, int capacity) {
		return buffer != null && linear(address) && LinearMemory.retarget(buffer, (int) address, capacity);
	}

	public static IntBuffer memIntBuffer(long address, int capacity) {
		IntBuffer view = memByteBuffer(address, capacity * 4).asIntBuffer();
		if (!linear(address)) {
			trackTyped(address, view, 4);
		}
		return view;
	}

	public static ByteBuffer memByteBuffer(IntBuffer buffer) {
		return memByteBuffer(memAddress(buffer), buffer.remaining() * 4);
	}

	public static LongBuffer memLongBuffer(long address, int capacity) {
		LongBuffer view = memByteBuffer(address, capacity * 8).asLongBuffer();
		if (!linear(address)) {
			trackTyped(address, view, 8);
		}
		return view;
	}

	public static PointerBuffer memPointerBuffer(long address, int capacity) {
		if (capacity < 0 || capacity > Integer.MAX_VALUE / Long.BYTES) throw new IllegalArgumentException("Invalid pointer capacity");
		return new PointerBuffer(memLongBuffer(address, capacity));
	}

	private static void trackTyped(long address, Buffer view, int elementSize) {
		typed.put(view, new long[] {address, elementSize});
		Block block = resolve(address);
		if (block.views == null) {
			block.views = new java.util.ArrayList<>(4);
		}
		block.views.add(view);
	}

	public static ByteBuffer sliceWatch;
	public static int sliceLo, sliceHi;

	public static ByteBuffer memSlice(ByteBuffer buffer, int offset, int length) {
		if (offset < 0 || length < 0 || offset > buffer.remaining() - length) {
			throw new IndexOutOfBoundsException("MemoryUtil: slice outside remaining buffer");
		}
		int base = buffer.position();
		if (buffer == sliceWatch) {
			sliceLo = Math.min(sliceLo, base + offset);
			sliceHi = Math.max(sliceHi, base + offset + length);
		}
		if (LINEAR && !buffer.hasArray() && !buffer.isReadOnly()) {
			long addr = LinearMemory.address(buffer);
			if (addr >= 0L) {
				return LinearMemory.wrap((int) (addr + offset), length);
			}
		}
		ByteBuffer duplicate = buffer.duplicate();
		((Buffer) duplicate).position(base + offset);
		((Buffer) duplicate).limit(base + offset + length);
		return ((ByteBuffer) duplicate.slice()).order(ByteOrder.LITTLE_ENDIAN);
	}

	public static void memCopy(long src, long dst, long bytes) {
		int length = (int) bytes;
		if (length <= 0) {
			return;
		}
		boolean ls = linear(src);
		boolean ld = linear(dst);
		if (ls && ld) {
			Address.moveMemoryBlock(at(src), at(dst), length);
		} else if (ls) {
			Block dstBlock = resolveRange(dst, length);
			copyOut(src, dstBlock.array, (int) (dst - dstBlock.base), length);
		} else if (ld) {
			Block srcBlock = resolveRange(src, length);
			copyIn(srcBlock.array, (int) (src - srcBlock.base), dst, length);
		} else {
			Block srcBlock = resolveRange(src, length);
			Block dstBlock = resolveRange(dst, length);
			System.arraycopy(srcBlock.array, (int) (src - srcBlock.base), dstBlock.array, (int) (dst - dstBlock.base), length);
		}
	}

	public static void memCopy(ByteBuffer src, ByteBuffer dst) {
		int length = src.remaining();
		if (length > dst.remaining()) {
			throw new java.nio.BufferOverflowException();
		}
		if (dst.isReadOnly()) {
			throw new java.nio.ReadOnlyBufferException();
		}
		int srcPosition = src.position();
		int dstPosition = dst.position();
		if (src.hasArray() && dst.hasArray()) {
			System.arraycopy(src.array(), src.arrayOffset() + srcPosition, dst.array(), dst.arrayOffset() + dstPosition, length);
			return;
		}
		if (LINEAR) {
			long s = src.hasArray() ? -1L : LinearMemory.address(src);
			long d = dst.hasArray() ? -1L : LinearMemory.address(dst);
			if (s >= 0 && d >= 0) {
				Address.moveMemoryBlock(at(s), at(d), length);
				return;
			}
			if (s >= 0 && dst.hasArray()) {
				copyOut(s, dst.array(), dst.arrayOffset() + dstPosition, length);
				return;
			}
			if (d >= 0 && src.hasArray()) {
				copyIn(src.array(), src.arrayOffset() + srcPosition, d, length);
				return;
			}
		}
		for (int i = 0; i < length; i++) {
			dst.put(dstPosition + i, src.get(srcPosition + i));
		}
	}

	public static void copyOut(long src, byte[] dst, int dstOff, int length) {
		Address a = at(src);
		int i = 0;
		while (i + 8 <= length) {
			long v = a.add(i).getLong();
			int p = dstOff + i;
			dst[p] = (byte) v;
			dst[p + 1] = (byte) (v >>> 8);
			dst[p + 2] = (byte) (v >>> 16);
			dst[p + 3] = (byte) (v >>> 24);
			dst[p + 4] = (byte) (v >>> 32);
			dst[p + 5] = (byte) (v >>> 40);
			dst[p + 6] = (byte) (v >>> 48);
			dst[p + 7] = (byte) (v >>> 56);
			i += 8;
		}
		if (i + 4 <= length) {
			int v = a.add(i).getInt();
			int p = dstOff + i;
			dst[p] = (byte) v;
			dst[p + 1] = (byte) (v >>> 8);
			dst[p + 2] = (byte) (v >>> 16);
			dst[p + 3] = (byte) (v >>> 24);
			i += 4;
		}
		while (i < length) {
			dst[dstOff + i] = a.add(i).getByte();
			i++;
		}
	}

	public static void copyIn(byte[] src, int srcOff, long dst, int length) {
		Address a = at(dst);
		int i = 0;
		while (i + 8 <= length) {
			int p = srcOff + i;
			long v = (src[p] & 0xFFL)
				| ((src[p + 1] & 0xFFL) << 8)
				| ((src[p + 2] & 0xFFL) << 16)
				| ((src[p + 3] & 0xFFL) << 24)
				| ((src[p + 4] & 0xFFL) << 32)
				| ((src[p + 5] & 0xFFL) << 40)
				| ((src[p + 6] & 0xFFL) << 48)
				| ((src[p + 7] & 0xFFL) << 56);
			a.add(i).putLong(v);
			i += 8;
		}
		if (i + 4 <= length) {
			int p = srcOff + i;
			int v = (src[p] & 0xFF)
				| ((src[p + 1] & 0xFF) << 8)
				| ((src[p + 2] & 0xFF) << 16)
				| ((src[p + 3] & 0xFF) << 24);
			a.add(i).putInt(v);
			i += 4;
		}
		while (i < length) {
			a.add(i).putByte(src[srcOff + i]);
			i++;
		}
	}

	public static void memSet(ByteBuffer buffer, int value) {
		int remaining = buffer.remaining();
		if (remaining != 0) memSet(memAddress(buffer), value, remaining);
	}

	public static void memSet(long ptr, int value, long bytes) {
		int length = (int) bytes;
		if (linear(ptr)) {
			Address.fill(at(ptr), (byte) value, length);
			return;
		}
		Block block = resolveRange(ptr, length);
		int offset = (int) (ptr - block.base);
		java.util.Arrays.fill(block.array, offset, offset + length, (byte) value);
	}

	public static byte memGetByte(long address) {
		if (linear(address)) {
			return at(address).getByte();
		}
		Block block = resolveRange(address, 1);
		return block.array[(int) (address - block.base)];
	}

	public static void memPutByte(long address, byte value) {
		if (linear(address)) {
			at(address).putByte(value);
			return;
		}
		Block block = resolveRange(address, 1);
		block.array[(int) (address - block.base)] = value;
	}

	public static void memPutShort(long address, short value) {
		if (linear(address)) {
			at(address).putShort(value);
			return;
		}
		Block block = resolveRange(address, 2);
		int off = (int) (address - block.base);
		byte[] a = block.array;
		a[off] = (byte) value;
		a[off + 1] = (byte) (value >> 8);
	}

	public static short memGetShort(long address) {
		if (linear(address)) {
			return at(address).getShort();
		}
		Block block = resolveRange(address, 2);
		int off = (int) (address - block.base);
		return (short) ((block.array[off] & 0xFF) | (block.array[off + 1] << 8));
	}

	public static int memGetInt(long address) {
		if (linear(address)) {
			return at(address).getInt();
		}
		Block block = resolveRange(address, 4);
		int off = (int) (address - block.base);
		byte[] a = block.array;
		return (a[off] & 0xFF) | ((a[off + 1] & 0xFF) << 8) | ((a[off + 2] & 0xFF) << 16) | ((a[off + 3] & 0xFF) << 24);
	}

	public static long memGetAddress(long address) {
		return memGetLong(address);
	}

	public static long memGetLong(long address) {
		if (linear(address)) {
			return at(address).getLong();
		}
		Block block = resolveRange(address, 8);
		int off = (int) (address - block.base);
		long value = 0;
		for (int i = 0; i < 8; i++) value |= (block.array[off + i] & 0xffL) << (i * 8);
		return value;
	}

	public static void memPutLong(long address, long value) {
		if (linear(address)) {
			at(address).putLong(value);
			return;
		}
		Block block = resolveRange(address, 8);
		int off = (int) (address - block.base);
		for (int i = 0; i < 8; i++) block.array[off + i] = (byte) (value >>> (i * 8));
	}

	public static void memPutInt(long address, int value) {
		if (linear(address)) {
			at(address).putInt(value);
			return;
		}
		Block block = resolveRange(address, 4);
		int off = (int) (address - block.base);
		byte[] a = block.array;
		a[off] = (byte) value;
		a[off + 1] = (byte) (value >> 8);
		a[off + 2] = (byte) (value >> 16);
		a[off + 3] = (byte) (value >> 24);
	}

	public static float memGetFloat(long address) {
		return Float.intBitsToFloat(memGetInt(address));
	}

	public static void memPutFloat(long address, float value) {
		if (linear(address)) {
			at(address).putFloat(value);
			return;
		}
		memPutInt(address, Float.floatToRawIntBits(value));
	}

	public static void memPutBlockVertex(long address, int x, int y, int z, int abgr, int u, int v, int light) {
		if (linear(address)) {
			Address a = at(address);
			a.putInt(x);
			a.add(4).putInt(y);
			a.add(8).putInt(z);
			a.add(12).putInt(abgr);
			a.add(16).putInt(u);
			a.add(20).putInt(v);
			a.add(24).putInt(light);
			return;
		}
		Block block = resolveRange(address, 28);
		int off = (int) (address - block.base);
		byte[] a = block.array;
		putIntLE(a, off, x);
		putIntLE(a, off + 4, y);
		putIntLE(a, off + 8, z);
		putIntLE(a, off + 12, abgr);
		putIntLE(a, off + 16, u);
		putIntLE(a, off + 20, v);
		putIntLE(a, off + 24, light);
	}

	public static void memPutEntityVertex(long address, int x, int y, int z, int abgr, int u, int v, int overlay, int light, int normal) {
		if (linear(address)) {
			Address a = at(address);
			a.putInt(x);
			a.add(4).putInt(y);
			a.add(8).putInt(z);
			a.add(12).putInt(abgr);
			a.add(16).putInt(u);
			a.add(20).putInt(v);
			a.add(24).putInt(overlay);
			a.add(28).putInt(light);
			a.add(32).putInt(normal);
			return;
		}
		Block block = resolveRange(address, 36);
		int off = (int) (address - block.base);
		byte[] a = block.array;
		putIntLE(a, off, x);
		putIntLE(a, off + 4, y);
		putIntLE(a, off + 8, z);
		putIntLE(a, off + 12, abgr);
		putIntLE(a, off + 16, u);
		putIntLE(a, off + 20, v);
		putIntLE(a, off + 24, overlay);
		putIntLE(a, off + 28, light);
		putIntLE(a, off + 32, normal);
	}

	public static void memPutParticleVertex(long address, int x, int y, int z, int u, int v, int abgr, int light) {
		if (linear(address)) {
			Address a = at(address);
			a.putInt(x);
			a.add(4).putInt(y);
			a.add(8).putInt(z);
			a.add(12).putInt(u);
			a.add(16).putInt(v);
			a.add(20).putInt(abgr);
			a.add(24).putInt(light);
			return;
		}
		Block block = resolveRange(address, 28);
		int off = (int) (address - block.base);
		byte[] a = block.array;
		putIntLE(a, off, x);
		putIntLE(a, off + 4, y);
		putIntLE(a, off + 8, z);
		putIntLE(a, off + 12, u);
		putIntLE(a, off + 16, v);
		putIntLE(a, off + 20, abgr);
		putIntLE(a, off + 24, light);
	}

	private static void putIntLE(byte[] a, int off, int value) {
		a[off] = (byte) value;
		a[off + 1] = (byte) (value >> 8);
		a[off + 2] = (byte) (value >> 16);
		a[off + 3] = (byte) (value >> 24);
	}

	public static ByteBuffer memUTF8(CharSequence text) {
		return memUTF8(text, true);
	}

	public static ByteBuffer memUTF8(CharSequence text, boolean nullTerminated) {
		byte[] bytes;
		if (text instanceof String string) {
			StringBuilder repaired = null;
			for (int i = 0; i < string.length(); i++) {
				char c = string.charAt(i);
				if (Character.isHighSurrogate(c) && i + 1 < string.length()
						&& Character.isLowSurrogate(string.charAt(i + 1))) {
					i++;
				} else if (Character.isSurrogate(c)) {
					if (repaired == null) repaired = new StringBuilder(string);
					repaired.setCharAt(i, '?');
				}
			}
			bytes = (repaired == null ? string : repaired.toString()).getBytes(StandardCharsets.UTF_8);
		} else {
			int length = text.length();
			long size = length;
			for (int i = 0; i < length; i++) {
				char c = text.charAt(i);
				if (c >= 0x800) {
					size += 2;
					if (Character.isHighSurrogate(c)) i++;
				} else if (c >= 0x80) size++;
				if (size + (nullTerminated ? 1 : 0) > Integer.MAX_VALUE) throw new java.nio.BufferOverflowException();
			}
			bytes = new byte[(int) size];
			int output = 0;
			for (int i = 0; i < length; i++) {
				int c = text.charAt(i);
				if (c < 0x80) {
					bytes[output++] = (byte) c;
				} else if (c < 0x800) {
					bytes[output++] = (byte) (0xc0 | c >> 6);
					bytes[output++] = (byte) (0x80 | c & 0x3f);
				} else if (Character.isHighSurrogate((char) c)) {
					if (i + 1 == length) throw new StringIndexOutOfBoundsException(i + 1);
					c = ((c - 0xd800) << 10) + (text.charAt(++i) - 0xdc00) + 0x10000;
					bytes[output++] = (byte) (0xf0 | c >> 18);
					bytes[output++] = (byte) (0x80 | c >> 12 & 0x3f);
					bytes[output++] = (byte) (0x80 | c >> 6 & 0x3f);
					bytes[output++] = (byte) (0x80 | c & 0x3f);
				} else {
					bytes[output++] = (byte) (0xe0 | c >> 12);
					bytes[output++] = (byte) (0x80 | c >> 6 & 0x3f);
					bytes[output++] = (byte) (0x80 | c & 0x3f);
				}
			}
		}
		if (nullTerminated && bytes.length == Integer.MAX_VALUE) throw new java.nio.BufferOverflowException();
		ByteBuffer buffer = memAlloc(bytes.length + (nullTerminated ? 1 : 0));
		buffer.put(bytes);
		if (nullTerminated) buffer.put((byte) 0);
		return buffer.flip();
	}

	public static String memUTF8(long address) {
		if (linear(address)) {
			Address a = at(address);
			int n = 0;
			while (a.add(n).getByte() != 0) {
				n++;
			}
			byte[] bytes = new byte[n];
			copyOut(address, bytes, 0, n);
			return new String(bytes, StandardCharsets.UTF_8);
		}
		Block block = resolve(address);
		int start = (int) (address - block.base);
		int end = start;
		while (end < block.array.length && block.array[end] != 0) {
			end++;
		}
		return new String(block.array, start, end - start, StandardCharsets.UTF_8);
	}

	public static ByteBuffer memAlloc(int size) {
		return memByteBuffer(nmemAlloc(size), size);
	}

	public static ByteBuffer memCalloc(int num, int size) {
		return memByteBuffer(nmemCalloc(num, size), num * size);
	}

	public static IntBuffer memAllocInt(int capacity) {
		return memIntBuffer(nmemAlloc((long) capacity * 4), capacity);
	}

	public static ByteBuffer memRealloc(ByteBuffer buffer, int size) {
		if (buffer == null) {
			return memAlloc(size);
		}
		return memByteBuffer(nmemRealloc(memAddress(buffer, 0), size), size);
	}

	private static void free(long address) {
		if (linear(address)) {
			int size = linearSizes.remove(address);
			if (size >= 0) {
				linearLiveBytes -= size;
				Heap.release(at(address));
			}
			return;
		}
		int i = indexFloor(address);
		if (i < 0 || blockBase[i] != address) {
			return;
		}
		Block block = blockAt[i];
		System.arraycopy(blockBase, i + 1, blockBase, i, blockCount - i - 1);
		System.arraycopy(blockAt, i + 1, blockAt, i, blockCount - i - 1);
		blockCount--;
		blockAt[blockCount] = null;
		byArray.remove(block.array);
		if (block.views != null) {
			for (int v = 0; v < block.views.size(); v++) {
				typed.remove(block.views.get(v));
			}
			block.views = null;
		}
		if (lastResolved == block) {
			lastResolved = null;
		}
	}

	public static void memFree(ByteBuffer buffer) {
		memFree((Buffer) buffer);
	}

	public static void memFree(IntBuffer buffer) {
		memFree((Buffer) buffer);
	}

	public static void memFree(CustomBuffer buffer) {
		if (buffer instanceof PointerBuffer pointers) {
			free(pointers.address0());
		} else if (buffer instanceof NativeResource resource) {
			resource.free();
		}
	}

	public static void memFree(Buffer buffer) {
		if (buffer == null) {
			return;
		}
		if (buffer instanceof ByteBuffer && ((ByteBuffer) buffer).hasArray()) {
			Block block = byArray.get(((ByteBuffer) buffer).array());
			if (block != null) {
				free(block.base);
			}
			return;
		}
		if (LINEAR) {
			long a = LinearMemory.base(buffer);
			if (a >= 0) {
				free(a);
				return;
			}
		}
		long[] rec = typed.remove(buffer);
		if (rec != null) {
			free(rec[0]);
		}
	}

	private static int allocationSize(long size) {
		if (size < 0 || size > Integer.MAX_VALUE
				|| LINEAR && size > Integer.MAX_VALUE - Address.sizeOf() + 1L) {
			throw new IllegalArgumentException("MemoryUtil: allocation size out of range: " + size);
		}
		return (int) Math.max(1L, size);
	}

	public static long nmemAlloc(long size) {
		int n = allocationSize(size);
		if (LINEAR) {
			Address a = Heap.alloc(n);
			if (a == null) {
				throw new OutOfMemoryError("MemoryUtil: linear memory exhausted allocating " + n + " bytes");
			}
			long ptr = a.toInt() & 0xFFFFFFFFL;
			linearSizes.put(ptr, n);
			linearLiveBytes += n;
			churnBlocksMinted++;
			return ptr;
		}
		return newBlock(n).base;
	}

	public static long nmemCalloc(long num, long size) {
		if (num < 0 || size < 0 || num != 0 && size > Integer.MAX_VALUE / num) {
			throw new IllegalArgumentException("MemoryUtil: allocation size out of range: " + num + " * " + size);
		}
		long bytes = num * size;
		long ptr = nmemAlloc(bytes);
		if (LINEAR) {
			Address.fillZero(at(ptr), (int) Math.max(1L, bytes));
		}
		return ptr;
	}

	public static long nmemAlignedAlloc(long alignment, long size) {
		if (alignment <= 0 || alignment > Integer.MAX_VALUE || (alignment & (alignment - 1)) != 0) {
			throw new IllegalArgumentException("MemoryUtil: invalid alignment: " + alignment);
		}
		long raw = nmemAlloc((long) allocationSize(size) + alignment - 1);
		long aligned = (raw + alignment - 1) & -alignment;
		alignedBases.put(aligned, raw);
		return aligned;
	}

	public static void nmemAlignedFree(long address) {
		long raw = alignedBases.remove(address);
		if (raw != NULL) nmemFree(raw);
	}

	public static long nmemRealloc(long ptr, long size) {
		return ALLOCATOR.realloc(ptr, size);
	}

	public static void nmemFree(long address) {
		if (address != NULL) {
			free(address);
		}
	}

	public interface MemoryAllocator {
		long malloc(long size);

		long calloc(long num, long size);

		long realloc(long ptr, long size);

		void free(long ptr);
	}

	private static final MemoryAllocator ALLOCATOR = new MemoryAllocator() {
		@Override
		public long malloc(long size) {
			return nmemAlloc(size);
		}

		@Override
		public long calloc(long num, long size) {
			return nmemCalloc(num, size);
		}

		@Override
		public long realloc(long ptr, long size) {
			int n = allocationSize(size);
			if (alignedBases.containsKey(ptr)) {
				throw new IllegalArgumentException("MemoryUtil: aligned allocations require nmemAlignedFree");
			}
			if (ptr == NULL) {
				return nmemAlloc(size);
			}
			if (linear(ptr)) {
				int old = linearSizes.get(ptr);
				if (old < 0) {
					throw new IllegalStateException("MemoryUtil shim: realloc of 0x" + Long.toHexString(ptr) + ", which is not a live allocation");
				}
				long fresh = nmemAlloc(size);
				Address.moveMemoryBlock(at(ptr), at(fresh), (int) Math.min(old, size));
				free(ptr);
				return fresh;
			}
			Block oldBlock = resolve(ptr);
			if (ptr != oldBlock.base) {
				throw new IllegalStateException("MemoryUtil shim: realloc address 0x" + Long.toHexString(ptr) + " is not an allocation base");
			}
			Block newBlock = newBlock(n);
			System.arraycopy(oldBlock.array, 0, newBlock.array, 0, (int) Math.min(oldBlock.size, size));
			free(oldBlock.base);
			return newBlock.base;
		}

		@Override
		public void free(long ptr) {
			nmemFree(ptr);
		}
	};

	public static MemoryAllocator getAllocator(boolean forceMalloc) {
		return ALLOCATOR;
	}

	// What follows the game does not use. Mods do.

	private static long addressOf(Buffer buffer, int elementSize) {
		if (LINEAR) {
			long base = LinearMemory.base(buffer);
			if (base >= 0) {
				return base + (long) buffer.position() * elementSize;
			}
		}
		return addressOfTyped(buffer, elementSize);
	}

	public static long memAddress(Buffer buffer) {
		return buffer instanceof ByteBuffer ? memAddress((ByteBuffer) buffer)
				: addressOf(buffer, buffer instanceof ShortBuffer || buffer instanceof CharBuffer ? 2
						: buffer instanceof LongBuffer || buffer instanceof DoubleBuffer ? 8 : 4);
	}

	public static long memAddress0(Buffer buffer) {
		return memAddress(buffer) - (long) buffer.position() * (buffer instanceof ByteBuffer ? 1
				: buffer instanceof ShortBuffer || buffer instanceof CharBuffer ? 2
				: buffer instanceof LongBuffer || buffer instanceof DoubleBuffer ? 8 : 4);
	}

	public static long memAddress0(ByteBuffer buffer) {
		return memAddress(buffer, 0);
	}

	public static long memAddressSafe(ByteBuffer buffer) {
		return buffer == null ? NULL : memAddress(buffer);
	}

	public static long memAddressSafe(Pointer pointer) {
		return pointer == null ? NULL : pointer.address();
	}

	public static ByteBuffer memByteBufferSafe(long address, int capacity) {
		return address == NULL ? null : memByteBuffer(address, capacity);
	}

	public static ByteBuffer memCalloc(int size) {
		return memCalloc(size, 1);
	}

	public static ByteBuffer memAlignedAlloc(int alignment, int size) {
		return memByteBuffer(nmemAlignedAlloc(alignment, size), size);
	}

	public static void memAlignedFree(ByteBuffer buffer) {
		if (buffer != null) {
			nmemAlignedFree(memAddress0(buffer));
		}
	}

	public static long nmemAllocChecked(long size) {
		return nmemAlloc(size);
	}

	public static long nmemCallocChecked(long num, long size) {
		return nmemCalloc(num, size);
	}

	public static long nmemReallocChecked(long address, long size) {
		return nmemRealloc(address, size);
	}

	public static long nmemAlignedAllocChecked(long alignment, long size) {
		return nmemAlignedAlloc(alignment, size);
	}

	public static PointerBuffer memAllocPointer(int capacity) {
		return memPointerBuffer(nmemAlloc((long) capacity * 8), capacity);
	}

	public static PointerBuffer memCallocPointer(int capacity) {
		return memPointerBuffer(nmemCalloc(capacity, 8), capacity);
	}

	public static PointerBuffer memRealloc(PointerBuffer buffer, int size) {
		return memPointerBuffer(nmemRealloc(buffer == null ? NULL : buffer.address0(), (long) size * 8), size);
	}

	public static PointerBuffer memPointerBufferSafe(long address, int capacity) {
		return address == NULL ? null : memPointerBuffer(address, capacity);
	}

	public static ByteBuffer memDuplicate(ByteBuffer buffer) {
		return buffer.duplicate().order(buffer.order());
	}

	public static ByteBuffer memSlice(ByteBuffer buffer) {
		return buffer.slice().order(buffer.order());
	}

	public static long memAddress(CharBuffer buffer) {
		return addressOf(buffer, 2);
	}

	public static CharBuffer memCharBuffer(long address, int capacity) {
		CharBuffer view = memByteBuffer(address, capacity * 2).asCharBuffer();
		if (!linear(address)) {
			trackTyped(address, view, 2);
		}
		return view;
	}

	public static ByteBuffer memByteBuffer(CharBuffer buffer) {
		return memByteBuffer(memAddress(buffer), buffer.remaining() * 2);
	}

	public static CharBuffer memAllocChar(int capacity) {
		return memCharBuffer(nmemAlloc((long) capacity * 2), capacity);
	}

	public static void memFree(CharBuffer buffer) {
		memFree((Buffer) buffer);
	}

	public static long memAddress(CharBuffer buffer, int position) {
		return memAddress(buffer) + (long) (position - buffer.position()) * 2;
	}

	public static long memAddress0(CharBuffer buffer) {
		return memAddress(buffer, 0);
	}

	public static long memAddressSafe(CharBuffer buffer) {
		return buffer == null ? NULL : memAddress(buffer);
	}

	public static CharBuffer memCharBufferSafe(long address, int capacity) {
		return address == NULL ? null : memCharBuffer(address, capacity);
	}

	public static CharBuffer memCallocChar(int capacity) {
		return memCharBuffer(nmemCalloc(capacity, 2), capacity);
	}

	public static CharBuffer memRealloc(CharBuffer buffer, int size) {
		return memCharBuffer(nmemRealloc(buffer == null ? NULL : memAddress0(buffer), (long) size * 2), size);
	}

	public static CharBuffer memDuplicate(CharBuffer buffer) {
		return buffer.duplicate();
	}

	public static CharBuffer memSlice(CharBuffer buffer) {
		return buffer.slice();
	}

	public static CharBuffer memSlice(CharBuffer buffer, int offset, int capacity) {
		if (offset < 0 || capacity < 0 || offset > buffer.remaining() - capacity) {
			throw new IllegalArgumentException();
		}
		CharBuffer view = buffer.duplicate();
		((Buffer) view).limit(buffer.position() + offset + capacity);
		((Buffer) view).position(buffer.position() + offset);
		return view.slice();
	}

	public static void memSet(CharBuffer buffer, int value) {
		memSet(memAddress(buffer), value, (long) buffer.remaining() * 2);
	}

	public static void memCopy(CharBuffer src, CharBuffer dst) {
		if (src.remaining() > dst.remaining()) {
			throw new java.nio.BufferOverflowException();
		}
		memCopy(memAddress(src), memAddress(dst), (long) src.remaining() * 2);
	}

	public static long memAddress(ShortBuffer buffer) {
		return addressOf(buffer, 2);
	}

	public static ShortBuffer memShortBuffer(long address, int capacity) {
		ShortBuffer view = memByteBuffer(address, capacity * 2).asShortBuffer();
		if (!linear(address)) {
			trackTyped(address, view, 2);
		}
		return view;
	}

	public static ByteBuffer memByteBuffer(ShortBuffer buffer) {
		return memByteBuffer(memAddress(buffer), buffer.remaining() * 2);
	}

	public static ShortBuffer memAllocShort(int capacity) {
		return memShortBuffer(nmemAlloc((long) capacity * 2), capacity);
	}

	public static void memFree(ShortBuffer buffer) {
		memFree((Buffer) buffer);
	}

	public static long memAddress(ShortBuffer buffer, int position) {
		return memAddress(buffer) + (long) (position - buffer.position()) * 2;
	}

	public static long memAddress0(ShortBuffer buffer) {
		return memAddress(buffer, 0);
	}

	public static long memAddressSafe(ShortBuffer buffer) {
		return buffer == null ? NULL : memAddress(buffer);
	}

	public static ShortBuffer memShortBufferSafe(long address, int capacity) {
		return address == NULL ? null : memShortBuffer(address, capacity);
	}

	public static ShortBuffer memCallocShort(int capacity) {
		return memShortBuffer(nmemCalloc(capacity, 2), capacity);
	}

	public static ShortBuffer memRealloc(ShortBuffer buffer, int size) {
		return memShortBuffer(nmemRealloc(buffer == null ? NULL : memAddress0(buffer), (long) size * 2), size);
	}

	public static ShortBuffer memDuplicate(ShortBuffer buffer) {
		return buffer.duplicate();
	}

	public static ShortBuffer memSlice(ShortBuffer buffer) {
		return buffer.slice();
	}

	public static ShortBuffer memSlice(ShortBuffer buffer, int offset, int capacity) {
		if (offset < 0 || capacity < 0 || offset > buffer.remaining() - capacity) {
			throw new IllegalArgumentException();
		}
		ShortBuffer view = buffer.duplicate();
		((Buffer) view).limit(buffer.position() + offset + capacity);
		((Buffer) view).position(buffer.position() + offset);
		return view.slice();
	}

	public static void memSet(ShortBuffer buffer, int value) {
		memSet(memAddress(buffer), value, (long) buffer.remaining() * 2);
	}

	public static void memCopy(ShortBuffer src, ShortBuffer dst) {
		if (src.remaining() > dst.remaining()) {
			throw new java.nio.BufferOverflowException();
		}
		memCopy(memAddress(src), memAddress(dst), (long) src.remaining() * 2);
	}

	public static long memAddress(IntBuffer buffer, int position) {
		return memAddress(buffer) + (long) (position - buffer.position()) * 4;
	}

	public static long memAddress0(IntBuffer buffer) {
		return memAddress(buffer, 0);
	}

	public static long memAddressSafe(IntBuffer buffer) {
		return buffer == null ? NULL : memAddress(buffer);
	}

	public static IntBuffer memIntBufferSafe(long address, int capacity) {
		return address == NULL ? null : memIntBuffer(address, capacity);
	}

	public static IntBuffer memCallocInt(int capacity) {
		return memIntBuffer(nmemCalloc(capacity, 4), capacity);
	}

	public static IntBuffer memRealloc(IntBuffer buffer, int size) {
		return memIntBuffer(nmemRealloc(buffer == null ? NULL : memAddress0(buffer), (long) size * 4), size);
	}

	public static IntBuffer memDuplicate(IntBuffer buffer) {
		return buffer.duplicate();
	}

	public static IntBuffer memSlice(IntBuffer buffer) {
		return buffer.slice();
	}

	public static IntBuffer memSlice(IntBuffer buffer, int offset, int capacity) {
		if (offset < 0 || capacity < 0 || offset > buffer.remaining() - capacity) {
			throw new IllegalArgumentException();
		}
		IntBuffer view = buffer.duplicate();
		((Buffer) view).limit(buffer.position() + offset + capacity);
		((Buffer) view).position(buffer.position() + offset);
		return view.slice();
	}

	public static void memSet(IntBuffer buffer, int value) {
		memSet(memAddress(buffer), value, (long) buffer.remaining() * 4);
	}

	public static void memCopy(IntBuffer src, IntBuffer dst) {
		if (src.remaining() > dst.remaining()) {
			throw new java.nio.BufferOverflowException();
		}
		memCopy(memAddress(src), memAddress(dst), (long) src.remaining() * 4);
	}

	public static ByteBuffer memByteBuffer(LongBuffer buffer) {
		return memByteBuffer(memAddress(buffer), buffer.remaining() * 8);
	}

	public static LongBuffer memAllocLong(int capacity) {
		return memLongBuffer(nmemAlloc((long) capacity * 8), capacity);
	}

	public static void memFree(LongBuffer buffer) {
		memFree((Buffer) buffer);
	}

	public static long memAddress(LongBuffer buffer, int position) {
		return memAddress(buffer) + (long) (position - buffer.position()) * 8;
	}

	public static long memAddress0(LongBuffer buffer) {
		return memAddress(buffer, 0);
	}

	public static long memAddressSafe(LongBuffer buffer) {
		return buffer == null ? NULL : memAddress(buffer);
	}

	public static LongBuffer memLongBufferSafe(long address, int capacity) {
		return address == NULL ? null : memLongBuffer(address, capacity);
	}

	public static LongBuffer memCallocLong(int capacity) {
		return memLongBuffer(nmemCalloc(capacity, 8), capacity);
	}

	public static LongBuffer memRealloc(LongBuffer buffer, int size) {
		return memLongBuffer(nmemRealloc(buffer == null ? NULL : memAddress0(buffer), (long) size * 8), size);
	}

	public static LongBuffer memDuplicate(LongBuffer buffer) {
		return buffer.duplicate();
	}

	public static LongBuffer memSlice(LongBuffer buffer) {
		return buffer.slice();
	}

	public static LongBuffer memSlice(LongBuffer buffer, int offset, int capacity) {
		if (offset < 0 || capacity < 0 || offset > buffer.remaining() - capacity) {
			throw new IllegalArgumentException();
		}
		LongBuffer view = buffer.duplicate();
		((Buffer) view).limit(buffer.position() + offset + capacity);
		((Buffer) view).position(buffer.position() + offset);
		return view.slice();
	}

	public static void memSet(LongBuffer buffer, int value) {
		memSet(memAddress(buffer), value, (long) buffer.remaining() * 8);
	}

	public static void memCopy(LongBuffer src, LongBuffer dst) {
		if (src.remaining() > dst.remaining()) {
			throw new java.nio.BufferOverflowException();
		}
		memCopy(memAddress(src), memAddress(dst), (long) src.remaining() * 8);
	}

	public static long memAddress(FloatBuffer buffer) {
		return addressOf(buffer, 4);
	}

	public static FloatBuffer memFloatBuffer(long address, int capacity) {
		FloatBuffer view = memByteBuffer(address, capacity * 4).asFloatBuffer();
		if (!linear(address)) {
			trackTyped(address, view, 4);
		}
		return view;
	}

	public static ByteBuffer memByteBuffer(FloatBuffer buffer) {
		return memByteBuffer(memAddress(buffer), buffer.remaining() * 4);
	}

	public static FloatBuffer memAllocFloat(int capacity) {
		return memFloatBuffer(nmemAlloc((long) capacity * 4), capacity);
	}

	public static void memFree(FloatBuffer buffer) {
		memFree((Buffer) buffer);
	}

	public static long memAddress(FloatBuffer buffer, int position) {
		return memAddress(buffer) + (long) (position - buffer.position()) * 4;
	}

	public static long memAddress0(FloatBuffer buffer) {
		return memAddress(buffer, 0);
	}

	public static long memAddressSafe(FloatBuffer buffer) {
		return buffer == null ? NULL : memAddress(buffer);
	}

	public static FloatBuffer memFloatBufferSafe(long address, int capacity) {
		return address == NULL ? null : memFloatBuffer(address, capacity);
	}

	public static FloatBuffer memCallocFloat(int capacity) {
		return memFloatBuffer(nmemCalloc(capacity, 4), capacity);
	}

	public static FloatBuffer memRealloc(FloatBuffer buffer, int size) {
		return memFloatBuffer(nmemRealloc(buffer == null ? NULL : memAddress0(buffer), (long) size * 4), size);
	}

	public static FloatBuffer memDuplicate(FloatBuffer buffer) {
		return buffer.duplicate();
	}

	public static FloatBuffer memSlice(FloatBuffer buffer) {
		return buffer.slice();
	}

	public static FloatBuffer memSlice(FloatBuffer buffer, int offset, int capacity) {
		if (offset < 0 || capacity < 0 || offset > buffer.remaining() - capacity) {
			throw new IllegalArgumentException();
		}
		FloatBuffer view = buffer.duplicate();
		((Buffer) view).limit(buffer.position() + offset + capacity);
		((Buffer) view).position(buffer.position() + offset);
		return view.slice();
	}

	public static void memSet(FloatBuffer buffer, int value) {
		memSet(memAddress(buffer), value, (long) buffer.remaining() * 4);
	}

	public static void memCopy(FloatBuffer src, FloatBuffer dst) {
		if (src.remaining() > dst.remaining()) {
			throw new java.nio.BufferOverflowException();
		}
		memCopy(memAddress(src), memAddress(dst), (long) src.remaining() * 4);
	}

	public static long memAddress(DoubleBuffer buffer) {
		return addressOf(buffer, 8);
	}

	public static DoubleBuffer memDoubleBuffer(long address, int capacity) {
		DoubleBuffer view = memByteBuffer(address, capacity * 8).asDoubleBuffer();
		if (!linear(address)) {
			trackTyped(address, view, 8);
		}
		return view;
	}

	public static ByteBuffer memByteBuffer(DoubleBuffer buffer) {
		return memByteBuffer(memAddress(buffer), buffer.remaining() * 8);
	}

	public static DoubleBuffer memAllocDouble(int capacity) {
		return memDoubleBuffer(nmemAlloc((long) capacity * 8), capacity);
	}

	public static void memFree(DoubleBuffer buffer) {
		memFree((Buffer) buffer);
	}

	public static long memAddress(DoubleBuffer buffer, int position) {
		return memAddress(buffer) + (long) (position - buffer.position()) * 8;
	}

	public static long memAddress0(DoubleBuffer buffer) {
		return memAddress(buffer, 0);
	}

	public static long memAddressSafe(DoubleBuffer buffer) {
		return buffer == null ? NULL : memAddress(buffer);
	}

	public static DoubleBuffer memDoubleBufferSafe(long address, int capacity) {
		return address == NULL ? null : memDoubleBuffer(address, capacity);
	}

	public static DoubleBuffer memCallocDouble(int capacity) {
		return memDoubleBuffer(nmemCalloc(capacity, 8), capacity);
	}

	public static DoubleBuffer memRealloc(DoubleBuffer buffer, int size) {
		return memDoubleBuffer(nmemRealloc(buffer == null ? NULL : memAddress0(buffer), (long) size * 8), size);
	}

	public static DoubleBuffer memDuplicate(DoubleBuffer buffer) {
		return buffer.duplicate();
	}

	public static DoubleBuffer memSlice(DoubleBuffer buffer) {
		return buffer.slice();
	}

	public static DoubleBuffer memSlice(DoubleBuffer buffer, int offset, int capacity) {
		if (offset < 0 || capacity < 0 || offset > buffer.remaining() - capacity) {
			throw new IllegalArgumentException();
		}
		DoubleBuffer view = buffer.duplicate();
		((Buffer) view).limit(buffer.position() + offset + capacity);
		((Buffer) view).position(buffer.position() + offset);
		return view.slice();
	}

	public static void memSet(DoubleBuffer buffer, int value) {
		memSet(memAddress(buffer), value, (long) buffer.remaining() * 8);
	}

	public static void memCopy(DoubleBuffer src, DoubleBuffer dst) {
		if (src.remaining() > dst.remaining()) {
			throw new java.nio.BufferOverflowException();
		}
		memCopy(memAddress(src), memAddress(dst), (long) src.remaining() * 8);
	}

	public static void memCopy(byte[] src, long dst) {
		if (linear(dst)) {
			copyIn(src, 0, dst, src.length);
			return;
		}
		memByteBuffer(dst, src.length).put(src);
	}

	public static void memCopy(byte[] src, long dst, int offset, int size) {
		if (linear(dst)) {
			if (offset < 0 || size < 0 || offset > src.length - size) {
				throw new IndexOutOfBoundsException();
			}
			copyIn(src, offset, dst, size);
			return;
		}
		memByteBuffer(dst, size).put(src, offset, size);
	}

	public static void memCopy(long src, byte[] dst) {
		if (linear(src)) {
			copyOut(src, dst, 0, dst.length);
			return;
		}
		memByteBuffer(src, dst.length).get(dst);
	}

	public static void memCopy(long src, byte[] dst, int offset, int size) {
		if (linear(src)) {
			if (offset < 0 || size < 0 || offset > dst.length - size) {
				throw new IndexOutOfBoundsException();
			}
			copyOut(src, dst, offset, size);
			return;
		}
		memByteBuffer(src, size).get(dst, offset, size);
	}

	public static void memCopy(char[] src, long dst) {
		memCharBuffer(dst, src.length).put(src);
	}

	public static void memCopy(char[] src, long dst, int offset, int size) {
		memCharBuffer(dst, size).put(src, offset, size);
	}

	public static void memCopy(long src, char[] dst) {
		memCharBuffer(src, dst.length).get(dst);
	}

	public static void memCopy(long src, char[] dst, int offset, int size) {
		memCharBuffer(src, size).get(dst, offset, size);
	}

	public static void memCopy(short[] src, long dst) {
		memShortBuffer(dst, src.length).put(src);
	}

	public static void memCopy(short[] src, long dst, int offset, int size) {
		memShortBuffer(dst, size).put(src, offset, size);
	}

	public static void memCopy(long src, short[] dst) {
		memShortBuffer(src, dst.length).get(dst);
	}

	public static void memCopy(long src, short[] dst, int offset, int size) {
		memShortBuffer(src, size).get(dst, offset, size);
	}

	public static void memCopy(int[] src, long dst) {
		memIntBuffer(dst, src.length).put(src);
	}

	public static void memCopy(int[] src, long dst, int offset, int size) {
		memIntBuffer(dst, size).put(src, offset, size);
	}

	public static void memCopy(long src, int[] dst) {
		memIntBuffer(src, dst.length).get(dst);
	}

	public static void memCopy(long src, int[] dst, int offset, int size) {
		memIntBuffer(src, size).get(dst, offset, size);
	}

	public static void memCopy(long[] src, long dst) {
		memLongBuffer(dst, src.length).put(src);
	}

	public static void memCopy(long[] src, long dst, int offset, int size) {
		memLongBuffer(dst, size).put(src, offset, size);
	}

	public static void memCopy(long src, long[] dst) {
		memLongBuffer(src, dst.length).get(dst);
	}

	public static void memCopy(long src, long[] dst, int offset, int size) {
		memLongBuffer(src, size).get(dst, offset, size);
	}

	public static void memCopy(float[] src, long dst) {
		memFloatBuffer(dst, src.length).put(src);
	}

	public static void memCopy(float[] src, long dst, int offset, int size) {
		memFloatBuffer(dst, size).put(src, offset, size);
	}

	public static void memCopy(long src, float[] dst) {
		memFloatBuffer(src, dst.length).get(dst);
	}

	public static void memCopy(long src, float[] dst, int offset, int size) {
		memFloatBuffer(src, size).get(dst, offset, size);
	}

	public static void memCopy(double[] src, long dst) {
		memDoubleBuffer(dst, src.length).put(src);
	}

	public static void memCopy(double[] src, long dst, int offset, int size) {
		memDoubleBuffer(dst, size).put(src, offset, size);
	}

	public static void memCopy(long src, double[] dst) {
		memDoubleBuffer(src, dst.length).get(dst);
	}

	public static void memCopy(long src, double[] dst, int offset, int size) {
		memDoubleBuffer(src, size).get(dst, offset, size);
	}

	public static boolean memGetBoolean(long address) {
		return memGetByte(address) != 0;
	}

	public static void memPutBoolean(long address, boolean value) {
		memPutByte(address, (byte) (value ? 1 : 0));
	}

	public static char memGetChar(long address) {
		return (char) memGetShort(address);
	}

	public static void memPutChar(long address, char value) {
		memPutShort(address, (short) value);
	}

	public static double memGetDouble(long address) {
		return Double.longBitsToDouble(memGetLong(address));
	}

	public static void memPutDouble(long address, double value) {
		memPutLong(address, Double.doubleToRawLongBits(value));
	}

	public static long memGetCLong(long address) {
		return memGetLong(address);
	}

	public static void memPutCLong(long address, long value) {
		memPutLong(address, value);
	}

	public static void memPutAddress(long address, long value) {
		memPutLong(address, value);
	}

	public static char memGetCharUnaligned(long address) {
		return memGetChar(address);
	}

	public static void memPutCharUnaligned(long address, char value) {
		memPutChar(address, value);
	}

	public static short memGetShortUnaligned(long address) {
		return memGetShort(address);
	}

	public static void memPutShortUnaligned(long address, short value) {
		memPutShort(address, value);
	}

	public static int memGetIntUnaligned(long address) {
		return memGetInt(address);
	}

	public static void memPutIntUnaligned(long address, int value) {
		memPutInt(address, value);
	}

	public static long memGetLongUnaligned(long address) {
		return memGetLong(address);
	}

	public static void memPutLongUnaligned(long address, long value) {
		memPutLong(address, value);
	}

	public static float memGetFloatUnaligned(long address) {
		return memGetFloat(address);
	}

	public static void memPutFloatUnaligned(long address, float value) {
		memPutFloat(address, value);
	}

	public static double memGetDoubleUnaligned(long address) {
		return memGetDouble(address);
	}

	public static void memPutDoubleUnaligned(long address, double value) {
		memPutDouble(address, value);
	}

	public static long memGetAddressUnaligned(long address) {
		return memGetAddress(address);
	}

	public static void memPutAddressUnaligned(long address, long value) {
		memPutAddress(address, value);
	}

	private static int put(byte[] bytes, int zeros, ByteBuffer target, int offset) {
		for (int i = 0; i < bytes.length + zeros; i++) {
			target.put(offset + i, i < bytes.length ? bytes[i] : 0);
		}
		return bytes.length + zeros;
	}

	private static ByteBuffer buffer(byte[] bytes, int zeros) {
		ByteBuffer result = memAlloc(bytes.length + zeros);
		put(bytes, zeros, result, 0);
		return result;
	}

	private static byte[] bytes(long address, int length) {
		byte[] result = new byte[length];
		for (int i = 0; i < length; i++) {
			result[i] = memGetByte(address + i);
		}
		return result;
	}

	private static byte[] bytes(ByteBuffer buffer, int length, int offset) {
		byte[] result = new byte[length];
		for (int i = 0; i < length; i++) {
			result[i] = buffer.get(offset + i);
		}
		return result;
	}

	private static byte[] ascii(CharSequence text) {
		byte[] result = new byte[text.length()];
		for (int i = 0; i < result.length; i++) {
			result[i] = (byte) text.charAt(i);
		}
		return result;
	}

	private static byte[] utf8(CharSequence text) {
		ByteBuffer encoded = memUTF8(text, false);
		byte[] result = new byte[encoded.remaining()];
		encoded.get(result);
		memFree(encoded);
		return result;
	}

	private static byte[] utf16(CharSequence text) {
		byte[] result = new byte[text.length() * 2];
		for (int i = 0; i < text.length(); i++) {
			result[2 * i] = (byte) text.charAt(i);
			result[2 * i + 1] = (byte) (text.charAt(i) >> 8);
		}
		return result;
	}

	private static String fromAscii(byte[] bytes) {
		char[] result = new char[bytes.length];
		for (int i = 0; i < result.length; i++) {
			result[i] = (char) (bytes[i] & 0xFF);
		}
		return new String(result);
	}

	private static String fromUtf8(byte[] bytes) {
		return new String(bytes, StandardCharsets.UTF_8);
	}

	private static String fromUtf16(byte[] bytes) {
		char[] result = new char[bytes.length / 2];
		for (int i = 0; i < result.length; i++) {
			result[i] = (char) (bytes[2 * i] & 0xFF | bytes[2 * i + 1] << 8);
		}
		return new String(result);
	}

	private static int lengthNT1(long address) {
		int length = 0;
		while (memGetByte(address + length) != 0) {
			length++;
		}
		return length;
	}

	private static int lengthNT2(long address) {
		int length = 0;
		while (memGetShort(address + length) != 0) {
			length += 2;
		}
		return length;
	}

	public static int memLengthNT1(ByteBuffer buffer) {
		int length = 0;
		while (length < buffer.remaining() && buffer.get(buffer.position() + length) != 0) {
			length++;
		}
		return length;
	}

	public static int memLengthNT2(ByteBuffer buffer) {
		int length = 0;
		while (length + 1 < buffer.remaining()
				&& (buffer.get(buffer.position() + length) | buffer.get(buffer.position() + length + 1)) != 0) {
			length += 2;
		}
		return length;
	}

	public static ByteBuffer memByteBufferNT1(long address) {
		return memByteBuffer(address, lengthNT1(address));
	}

	public static ByteBuffer memByteBufferNT1Safe(long address) {
		return address == NULL ? null : memByteBufferNT1(address);
	}

	public static ByteBuffer memByteBufferNT2(long address) {
		return memByteBuffer(address, lengthNT2(address));
	}

	public static ByteBuffer memByteBufferNT2Safe(long address) {
		return address == NULL ? null : memByteBufferNT2(address);
	}

	public static int memLengthASCII(CharSequence text, boolean nullTerminated) {
		return text.length() + (nullTerminated ? 1 : 0);
	}

	public static int memLengthUTF8(CharSequence text, boolean nullTerminated) {
		return utf8(text).length + (nullTerminated ? 1 : 0);
	}

	public static int memLengthUTF16(CharSequence text, boolean nullTerminated) {
		return (text.length() + (nullTerminated ? 1 : 0)) * 2;
	}

	public static ByteBuffer memASCII(CharSequence text) {
		return memASCII(text, true);
	}

	public static ByteBuffer memASCII(CharSequence text, boolean nullTerminated) {
		return buffer(ascii(text), nullTerminated ? 1 : 0);
	}

	public static String memASCII(long address) {
		return memASCII(address, lengthNT1(address));
	}

	public static ByteBuffer memASCIISafe(CharSequence text) {
		return text == null ? null : memASCII(text, true);
	}

	public static ByteBuffer memASCIISafe(CharSequence text, boolean nullTerminated) {
		return text == null ? null : memASCII(text, nullTerminated);
	}

	public static int memASCII(CharSequence text, boolean nullTerminated, ByteBuffer target) {
		return put(ascii(text), nullTerminated ? 1 : 0, target, target.position());
	}

	public static int memASCII(CharSequence text, boolean nullTerminated, ByteBuffer target, int offset) {
		return put(ascii(text), nullTerminated ? 1 : 0, target, offset);
	}

	public static String memASCII(long address, int length) {
		return fromAscii(bytes(address, length));
	}

	public static String memASCII(ByteBuffer buffer) {
		return fromAscii(bytes(buffer, buffer.remaining(), buffer.position()));
	}

	public static String memASCII(ByteBuffer buffer, int length) {
		return fromAscii(bytes(buffer, length, buffer.position()));
	}

	public static String memASCII(ByteBuffer buffer, int length, int offset) {
		return fromAscii(bytes(buffer, length, offset));
	}

	public static String memASCIISafe(long address) {
		return address == NULL ? null : memASCII(address);
	}

	public static String memASCIISafe(long address, int length) {
		return address == NULL ? null : memASCII(address, length);
	}

	public static String memASCIISafe(ByteBuffer buffer) {
		return buffer == null ? null : memASCII(buffer);
	}

	public static ByteBuffer memUTF8Safe(CharSequence text) {
		return text == null ? null : memUTF8(text, true);
	}

	public static ByteBuffer memUTF8Safe(CharSequence text, boolean nullTerminated) {
		return text == null ? null : memUTF8(text, nullTerminated);
	}

	public static int memUTF8(CharSequence text, boolean nullTerminated, ByteBuffer target) {
		return put(utf8(text), nullTerminated ? 1 : 0, target, target.position());
	}

	public static int memUTF8(CharSequence text, boolean nullTerminated, ByteBuffer target, int offset) {
		return put(utf8(text), nullTerminated ? 1 : 0, target, offset);
	}

	public static String memUTF8(long address, int length) {
		return fromUtf8(bytes(address, length));
	}

	public static String memUTF8(ByteBuffer buffer) {
		return fromUtf8(bytes(buffer, buffer.remaining(), buffer.position()));
	}

	public static String memUTF8(ByteBuffer buffer, int length) {
		return fromUtf8(bytes(buffer, length, buffer.position()));
	}

	public static String memUTF8(ByteBuffer buffer, int length, int offset) {
		return fromUtf8(bytes(buffer, length, offset));
	}

	public static String memUTF8Safe(long address) {
		return address == NULL ? null : memUTF8(address);
	}

	public static String memUTF8Safe(long address, int length) {
		return address == NULL ? null : memUTF8(address, length);
	}

	public static String memUTF8Safe(ByteBuffer buffer) {
		return buffer == null ? null : memUTF8(buffer);
	}

	public static ByteBuffer memUTF16(CharSequence text) {
		return memUTF16(text, true);
	}

	public static ByteBuffer memUTF16(CharSequence text, boolean nullTerminated) {
		return buffer(utf16(text), nullTerminated ? 2 : 0);
	}

	public static String memUTF16(long address) {
		return memUTF16(address, lengthNT2(address) / 2);
	}

	public static ByteBuffer memUTF16Safe(CharSequence text) {
		return text == null ? null : memUTF16(text, true);
	}

	public static ByteBuffer memUTF16Safe(CharSequence text, boolean nullTerminated) {
		return text == null ? null : memUTF16(text, nullTerminated);
	}

	public static int memUTF16(CharSequence text, boolean nullTerminated, ByteBuffer target) {
		return put(utf16(text), nullTerminated ? 2 : 0, target, target.position());
	}

	public static int memUTF16(CharSequence text, boolean nullTerminated, ByteBuffer target, int offset) {
		return put(utf16(text), nullTerminated ? 2 : 0, target, offset);
	}

	public static String memUTF16(long address, int length) {
		return fromUtf16(bytes(address, length * 2));
	}

	public static String memUTF16(ByteBuffer buffer) {
		return fromUtf16(bytes(buffer, buffer.remaining(), buffer.position()));
	}

	public static String memUTF16(ByteBuffer buffer, int length) {
		return fromUtf16(bytes(buffer, length * 2, buffer.position()));
	}

	public static String memUTF16(ByteBuffer buffer, int length, int offset) {
		return fromUtf16(bytes(buffer, length * 2, offset));
	}

	public static String memUTF16Safe(long address) {
		return address == NULL ? null : memUTF16(address);
	}

	public static String memUTF16Safe(long address, int length) {
		return address == NULL ? null : memUTF16(address, length);
	}

	public static String memUTF16Safe(ByteBuffer buffer) {
		return buffer == null ? null : memUTF16(buffer);
	}
}
