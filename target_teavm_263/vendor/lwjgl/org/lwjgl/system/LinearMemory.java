// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.lwjgl.system;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.IntBuffer;
import java.nio.LongBuffer;

public final class LinearMemory {
	private LinearMemory() {
	}

	public static ByteBuffer wrap(int address, int capacity) {
		throw new UnsupportedOperationException("LinearMemory is only linked by TeaVM");
	}

	/**
	 * Retargets an existing writable linear-memory {@link ByteBuffer} view in-place to
	 * {@code [address, address + capacity)} in little-endian order with {@code position=0, limit=capacity, mark=-1}.
	 * Returns {@code false} if {@code b} is not a retargetable native buffer.
	 */
	public static boolean retarget(ByteBuffer b, int address, int capacity) {
		throw new UnsupportedOperationException("LinearMemory is only linked by TeaVM");
	}

	public static long address(ByteBuffer b) {
		throw new UnsupportedOperationException("LinearMemory is only linked by TeaVM");
	}

	public static long base(ByteBuffer b) {
		throw new UnsupportedOperationException("LinearMemory is only linked by TeaVM");
	}

	/** Address of element 0, whatever the position, or -1 if the elements are in an array. */
	public static long base(Buffer b) {
		throw new UnsupportedOperationException("LinearMemory is only linked by TeaVM");
	}

	public static long address(IntBuffer b) {
		throw new UnsupportedOperationException("LinearMemory is only linked by TeaVM");
	}

	public static long address(LongBuffer b) {
		throw new UnsupportedOperationException("LinearMemory is only linked by TeaVM");
	}
}
