// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.lwjgl.system;

/** A callback object. No native code holds it here, so it has no address of its own and nothing to free. */
public abstract class Callback implements Pointer, NativeResource {
	protected Callback() {
	}

	@Override
	public long address() {
		return System.identityHashCode(this) | 1L;
	}

	@Override
	public void free() {
	}
}
