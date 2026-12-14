// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.buffer;

public final class PooledByteBufAllocator implements ByteBufAllocator {
	public static final PooledByteBufAllocator DEFAULT = new PooledByteBufAllocator();

	private PooledByteBufAllocator() {
	}
}
