// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.CharBuffer;
import java.nio.DoubleBuffer;
import java.nio.FloatBuffer;
import java.nio.IntBuffer;
import java.nio.LongBuffer;
import java.nio.ShortBuffer;
import org.lwjgl.system.LinearMemory;
import org.teavm.jso.JSObject;

/**
 * Buffers for JavaScript. What lies in a direct buffer JavaScript reads and writes itself, in the engine's memory;
 * only position, limit and order are asked for here. The elements of other buffers go through the block of ArrayExports.
 */
public final class BufferExports {
	private static final int READ_ONLY = 8;
	private static final int DIRECT = 16;
	private static final int LITTLE = 32;

	private BufferExports() {
	}

	private static Buffer in(JSObject buffer) {
		return (Buffer) Ref.in(buffer);
	}

	/** 0 byte, 1 char, 2 short, 3 int, 4 long, 5 float, 6 double. */
	private static int type(Buffer b) {
		return b instanceof ByteBuffer ? 0 : b instanceof FloatBuffer ? 5 : b instanceof IntBuffer ? 3 : b instanceof LongBuffer ? 4
			: b instanceof ShortBuffer ? 2 : b instanceof CharBuffer ? 1 : 6;
	}

	private static ByteOrder order(Buffer b) {
		switch (type(b)) {
			case 0:
				return ((ByteBuffer) b).order();
			case 1:
				return ((CharBuffer) b).order();
			case 2:
				return ((ShortBuffer) b).order();
			case 3:
				return ((IntBuffer) b).order();
			case 4:
				return ((LongBuffer) b).order();
			case 5:
				return ((FloatBuffer) b).order();
			default:
				return ((DoubleBuffer) b).order();
		}
	}

	/** The type, and what else never changes: 8 read-only, 16 direct. 32 says little endian. */
	public static int x_bufferKind(JSObject buffer) {
		Buffer b = in(buffer);
		return type(b) | (b.isReadOnly() ? READ_ONLY : 0) | (b.isDirect() ? DIRECT : 0) | (order(b) == ByteOrder.LITTLE_ENDIAN ? LITTLE : 0);
	}

	/** Where element 0 lies in the engine's memory, or -1 if the elements are in an array. */
	public static int x_bufferBase(JSObject buffer) {
		return (int) LinearMemory.base(in(buffer));
	}

	public static int x_capacity(JSObject buffer) {
		return in(buffer).capacity();
	}

	public static int x_position(JSObject buffer) {
		return in(buffer).position();
	}

	public static int x_limit(JSObject buffer) {
		return in(buffer).limit();
	}

	public static void x_setPosition(JSObject buffer, int position) {
		in(buffer).position(position);
	}

	public static void x_setLimit(JSObject buffer, int limit) {
		in(buffer).limit(limit);
	}

	public static void x_setOrder(JSObject buffer, int little) {
		((ByteBuffer) Ref.in(buffer)).order(little != 0 ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
	}

	public static JSObject x_newBuffer(int kind, int capacity) {
		int type = kind & 7;
		if ((kind & DIRECT) != 0) {
			ByteBuffer bytes = ByteBuffer.allocateDirect(capacity * (type == 0 ? 1 : type < 3 ? 2 : type == 3 || type == 5 ? 4 : 8));
			bytes.order((kind & LITTLE) != 0 ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
			return type == 0 ? Ref.out(bytes) : view(bytes, type + 2);
		}
		switch (type) {
			case 0:
				return Ref.out(ByteBuffer.allocate(capacity).order((kind & LITTLE) != 0 ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN));
			case 1:
				return Ref.out(CharBuffer.allocate(capacity));
			case 2:
				return Ref.out(ShortBuffer.allocate(capacity));
			case 3:
				return Ref.out(IntBuffer.allocate(capacity));
			case 4:
				return Ref.out(LongBuffer.allocate(capacity));
			case 5:
				return Ref.out(FloatBuffer.allocate(capacity));
			default:
				return Ref.out(DoubleBuffer.allocate(capacity));
		}
	}

	/** Another buffer over the same memory: 0 duplicate, 1 slice, 2 read-only, then char to double from what remains. */
	public static JSObject x_bufferView(JSObject buffer, int what) {
		return view(in(buffer), what);
	}

	private static JSObject view(Buffer b, int what) {
		if (what > 2) {
			ByteBuffer bytes = (ByteBuffer) b;
			switch (what) {
				case 3:
					return Ref.out(bytes.asCharBuffer());
				case 4:
					return Ref.out(bytes.asShortBuffer());
				case 5:
					return Ref.out(bytes.asIntBuffer());
				case 6:
					return Ref.out(bytes.asLongBuffer());
				case 7:
					return Ref.out(bytes.asFloatBuffer());
				default:
					return Ref.out(bytes.asDoubleBuffer());
			}
		}
		switch (type(b)) {
			case 0: {
				ByteBuffer x = (ByteBuffer) b;
				return Ref.out(what == 0 ? x.duplicate() : what == 1 ? x.slice() : x.asReadOnlyBuffer());
			}
			case 1: {
				CharBuffer x = (CharBuffer) b;
				return Ref.out(what == 0 ? x.duplicate() : what == 1 ? x.slice() : x.asReadOnlyBuffer());
			}
			case 2: {
				ShortBuffer x = (ShortBuffer) b;
				return Ref.out(what == 0 ? x.duplicate() : what == 1 ? x.slice() : x.asReadOnlyBuffer());
			}
			case 3: {
				IntBuffer x = (IntBuffer) b;
				return Ref.out(what == 0 ? x.duplicate() : what == 1 ? x.slice() : x.asReadOnlyBuffer());
			}
			case 4: {
				LongBuffer x = (LongBuffer) b;
				return Ref.out(what == 0 ? x.duplicate() : what == 1 ? x.slice() : x.asReadOnlyBuffer());
			}
			case 5: {
				FloatBuffer x = (FloatBuffer) b;
				return Ref.out(what == 0 ? x.duplicate() : what == 1 ? x.slice() : x.asReadOnlyBuffer());
			}
			default: {
				DoubleBuffer x = (DoubleBuffer) b;
				return Ref.out(what == 0 ? x.duplicate() : what == 1 ? x.slice() : x.asReadOnlyBuffer());
			}
		}
	}

	/** The same elements with position and limit out of the way. */
	private static Buffer whole(JSObject buffer) {
		return ((Buffer) Ref.in(view(in(buffer), 0))).clear();
	}

	/** Copies elements into the block. */
	public static void x_bufferSave(JSObject buffer, int from, int count) {
		Buffer b = whole(buffer);
		ByteBuffer to = ArrayExports.block();
		switch (type(b)) {
			case 0: {
				ByteBuffer x = (ByteBuffer) b;
				for (int i = 0; i < count; i++) {
					to.put(i, x.get(from + i));
				}
				break;
			}
			case 1: {
				CharBuffer x = (CharBuffer) b;
				for (int i = 0; i < count; i++) {
					to.putChar(2 * i, x.get(from + i));
				}
				break;
			}
			case 2: {
				ShortBuffer x = (ShortBuffer) b;
				for (int i = 0; i < count; i++) {
					to.putShort(2 * i, x.get(from + i));
				}
				break;
			}
			case 3: {
				IntBuffer x = (IntBuffer) b;
				for (int i = 0; i < count; i++) {
					to.putInt(4 * i, x.get(from + i));
				}
				break;
			}
			case 4: {
				LongBuffer x = (LongBuffer) b;
				for (int i = 0; i < count; i++) {
					to.putLong(8 * i, x.get(from + i));
				}
				break;
			}
			case 5: {
				FloatBuffer x = (FloatBuffer) b;
				for (int i = 0; i < count; i++) {
					to.putFloat(4 * i, x.get(from + i));
				}
				break;
			}
			default: {
				DoubleBuffer x = (DoubleBuffer) b;
				for (int i = 0; i < count; i++) {
					to.putDouble(8 * i, x.get(from + i));
				}
				break;
			}
		}
	}

	/** Copies the block into elements. */
	public static void x_bufferLoad(JSObject buffer, int at, int count) {
		Buffer b = whole(buffer);
		ByteBuffer from = ArrayExports.block();
		switch (type(b)) {
			case 0: {
				ByteBuffer x = (ByteBuffer) b;
				for (int i = 0; i < count; i++) {
					x.put(at + i, from.get(i));
				}
				break;
			}
			case 1: {
				CharBuffer x = (CharBuffer) b;
				for (int i = 0; i < count; i++) {
					x.put(at + i, from.getChar(2 * i));
				}
				break;
			}
			case 2: {
				ShortBuffer x = (ShortBuffer) b;
				for (int i = 0; i < count; i++) {
					x.put(at + i, from.getShort(2 * i));
				}
				break;
			}
			case 3: {
				IntBuffer x = (IntBuffer) b;
				for (int i = 0; i < count; i++) {
					x.put(at + i, from.getInt(4 * i));
				}
				break;
			}
			case 4: {
				LongBuffer x = (LongBuffer) b;
				for (int i = 0; i < count; i++) {
					x.put(at + i, from.getLong(8 * i));
				}
				break;
			}
			case 5: {
				FloatBuffer x = (FloatBuffer) b;
				for (int i = 0; i < count; i++) {
					x.put(at + i, from.getFloat(4 * i));
				}
				break;
			}
			default: {
				DoubleBuffer x = (DoubleBuffer) b;
				for (int i = 0; i < count; i++) {
					x.put(at + i, from.getDouble(8 * i));
				}
				break;
			}
		}
	}
}
