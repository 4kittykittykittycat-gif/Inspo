// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.teavm.classlib.java.nio;

import org.teavm.interop.Address;

public final class TWeb263LinearMemory {
	private TWeb263LinearMemory() {
	}

	public static java.nio.ByteBuffer wrap(int address, int capacity) {
		TByteBufferWasmGC buf = new TByteBufferWasmGC(null, null, 0, null, Address.fromInt(address), capacity, false);
		buf.limit(capacity);
		buf.order(TByteOrder.LITTLE_ENDIAN);
		return (java.nio.ByteBuffer) (Object) buf;
	}

	public static boolean retarget(java.nio.ByteBuffer buffer, int address, int capacity) {
		Object o = buffer;
		if (o instanceof TByteBufferNative) {
			TByteBufferNative b = (TByteBufferNative) o;
			if (b.readOnly) {
				return false;
			}
			b.address = Address.fromInt(address);
			b.capacity = capacity;
			b.position = 0;
			b.limit = capacity;
			b.mark = -1;
			b.order(TByteOrder.LITTLE_ENDIAN);
			return true;
		}
		return false;
	}

	public static long address(java.nio.ByteBuffer buffer) {
		Object o = buffer;
		if (o instanceof TByteBufferNative) {
			TByteBufferNative b = (TByteBufferNative) o;
			return (b.address.toInt() & 0xFFFFFFFFL) + b.position();
		}
		return -1L;
	}

	public static long base(java.nio.ByteBuffer buffer) {
		Object o = buffer;
		if (o instanceof TByteBufferNative) {
			return ((TByteBufferNative) o).address.toInt() & 0xFFFFFFFFL;
		}
		return -1L;
	}

	private static long at(Address address) {
		return address.toInt() & 0xFFFFFFFFL;
	}

	public static long base(java.nio.Buffer buffer) {
		Object o = buffer;
		if (o instanceof TByteBufferNative) {
			return at(((TByteBufferNative) o).address);
		}
		if (o instanceof TIntBufferNative) {
			return at(((TIntBufferNative) o).address);
		}
		if (o instanceof TFloatBufferNative) {
			return at(((TFloatBufferNative) o).address);
		}
		if (o instanceof TLongBufferNative) {
			return at(((TLongBufferNative) o).address);
		}
		if (o instanceof TShortBufferNative) {
			return at(((TShortBufferNative) o).address);
		}
		if (o instanceof TDoubleBufferNative) {
			return at(((TDoubleBufferNative) o).address);
		}
		if (o instanceof TCharBufferNative) {
			return at(((TCharBufferNative) o).address);
		}
		return -1L;
	}

	public static long address(java.nio.IntBuffer buffer) {
		Object o = buffer;
		if (o instanceof TIntBufferNative) {
			TIntBufferNative b = (TIntBufferNative) o;
			return (b.address.toInt() & 0xFFFFFFFFL) + (long) b.position() * 4L;
		}
		return -1L;
	}

	public static long address(java.nio.LongBuffer buffer) {
		Object o = buffer;
		if (o instanceof TLongBufferNative) {
			TLongBufferNative b = (TLongBufferNative) o;
			return (b.address.toInt() & 0xFFFFFFFFL) + (long) b.position() * 8L;
		}
		return -1L;
	}
}
