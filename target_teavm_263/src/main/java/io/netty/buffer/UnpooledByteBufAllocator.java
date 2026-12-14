// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.buffer;

public final class UnpooledByteBufAllocator implements ByteBufAllocator {
	public static final UnpooledByteBufAllocator DEFAULT = new UnpooledByteBufAllocator();

	private UnpooledByteBufAllocator() {
	}
}
