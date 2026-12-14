// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.buffer;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.Charset;

public final class Unpooled {
	public static final ByteBuf EMPTY_BUFFER = new ByteBuf(new byte[0]) {
		@Override
		public int refCnt() {
			return 1;
		}

		@Override
		public ByteBuf retain() {
			return this;
		}

		@Override
		public ByteBuf retain(final int increment) {
			return this;
		}

		@Override
		public ByteBuf touch() {
			return this;
		}

		@Override
		public ByteBuf touch(final Object hint) {
			return this;
		}

		@Override
		public boolean release() {
			return false;
		}

		@Override
		public boolean release(final int decrement) {
			return false;
		}
	};

	private Unpooled() {
	}

	public static ByteBuf wrappedBuffer(final byte[] array) {
		return new ByteBuf(array);
	}

	public static ByteBuf wrappedBuffer(final byte[] array, final int offset, final int length) {
		if (offset < 0 || length < 0 || offset > array.length - length) {
			throw new IndexOutOfBoundsException("offset: " + offset + ", length: " + length + " (expected: 0.." + array.length + ")");
		}
		return length == 0 ? EMPTY_BUFFER : new ByteBuf(array, offset, length);
	}

	public static ByteBuf wrappedBuffer(final ByteBuf buffer) {
		if (buffer.isReadable()) {
			return buffer.slice();
		}
		buffer.release();
		return EMPTY_BUFFER;
	}

	// Several buffers as one. Netty shows them without copying; here they are copied, and left alone otherwise.
	public static ByteBuf wrappedBuffer(final ByteBuf... buffers) {
		return buffers.length == 1 ? wrappedBuffer(buffers[0]) : copiedBuffer(buffers);
	}

	public static ByteBuf wrappedBuffer(final int maxNumComponents, final ByteBuf... buffers) {
		return wrappedBuffer(buffers);
	}

	public static ByteBuf wrappedBuffer(final byte[]... arrays) {
		return arrays.length == 1 ? arrays[0].length == 0 ? EMPTY_BUFFER : wrappedBuffer(arrays[0]) : copiedBuffer(arrays);
	}

	public static ByteBuf wrappedBuffer(final ByteBuffer buffer) {
		if (!buffer.hasRemaining()) {
			return EMPTY_BUFFER;
		}
		if (buffer.hasArray() && buffer.order() == ByteOrder.BIG_ENDIAN) {
			return wrappedBuffer(buffer.array(), buffer.arrayOffset() + buffer.position(), buffer.remaining());
		}
		return copiedBuffer(buffer);
	}

	public static ByteBuf copiedBuffer(final byte[] array) {
		return new ByteBuf(array.clone());
	}

	public static ByteBuf copiedBuffer(final byte[] array, final int offset, final int length) {
		if (length == 0) {
			return EMPTY_BUFFER;
		}
		byte[] copy = new byte[length];
		System.arraycopy(array, offset, copy, 0, length);
		return new ByteBuf(copy);
	}

	public static ByteBuf copiedBuffer(final byte[]... arrays) {
		int length = 0;
		for (byte[] array : arrays) {
			length += array.length;
		}
		if (length == 0) {
			return EMPTY_BUFFER;
		}
		byte[] all = new byte[length];
		int at = 0;
		for (byte[] array : arrays) {
			System.arraycopy(array, 0, all, at, array.length);
			at += array.length;
		}
		return new ByteBuf(all);
	}

	public static ByteBuf copiedBuffer(final ByteBuf buffer) {
		int length = buffer.readableBytes();
		if (length == 0) {
			return EMPTY_BUFFER;
		}
		return buffer(length).writeBytes(buffer, buffer.readerIndex(), length);
	}

	public static ByteBuf copiedBuffer(final ByteBuf... buffers) {
		int length = 0;
		for (ByteBuf buffer : buffers) {
			length += buffer.readableBytes();
		}
		if (length == 0) {
			return EMPTY_BUFFER;
		}
		ByteBuf all = buffer(length);
		for (ByteBuf buffer : buffers) {
			all.writeBytes(buffer, buffer.readerIndex(), buffer.readableBytes());
		}
		return all;
	}

	public static ByteBuf copiedBuffer(final ByteBuffer buffer) {
		byte[] copy = new byte[buffer.remaining()];
		if (copy.length == 0) {
			return EMPTY_BUFFER;
		}
		buffer.duplicate().get(copy);
		return new ByteBuf(copy);
	}

	public static ByteBuf copiedBuffer(final CharSequence string, final Charset charset) {
		byte[] bytes = string.toString().getBytes(charset);
		return buffer(bytes.length).writeBytes(bytes);
	}

	public static ByteBuf unreleasableBuffer(final ByteBuf buffer) {
		return new UnreleasableByteBuf(buffer);
	}

	public static ByteBuf buffer() {
		return new ByteBuf(new byte[256], true, Integer.MAX_VALUE);
	}

	public static ByteBuf buffer(final int initialCapacity) {
		return new ByteBuf(new byte[initialCapacity], true, Integer.MAX_VALUE);
	}

	public static ByteBuf buffer(final int initialCapacity, final int maxCapacity) {
		return new ByteBuf(new byte[initialCapacity], true, maxCapacity);
	}

	public static ByteBuf directBuffer() {
		return buffer();
	}

	public static ByteBuf directBuffer(final int initialCapacity) {
		return buffer(initialCapacity);
	}

	public static ByteBuf directBuffer(final int initialCapacity, final int maxCapacity) {
		return buffer(initialCapacity, maxCapacity);
	}
}
