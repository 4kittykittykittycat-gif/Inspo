// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.lwjgl.system;

public abstract class CustomBuffer {
	public long address() {
		throw new UnsupportedOperationException(getClass().getName() + " is not backed by shim memory");
	}

	public CustomBuffer position(int newPosition) {
		throw new UnsupportedOperationException();
	}

	public CustomBuffer limit(int newLimit) {
		throw new UnsupportedOperationException();
	}

	public CustomBuffer clear() {
		throw new UnsupportedOperationException();
	}

	public CustomBuffer flip() {
		throw new UnsupportedOperationException();
	}

	public CustomBuffer rewind() {
		throw new UnsupportedOperationException();
	}
}
