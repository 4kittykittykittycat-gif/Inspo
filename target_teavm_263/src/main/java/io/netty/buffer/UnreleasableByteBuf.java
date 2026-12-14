// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.buffer;

import net.minecraft.network.FriendlyByteBuf;

/** Another buffer, with the same indexes, that nobody can let go of. The game's own buffer already passes every call on. */
final class UnreleasableByteBuf extends FriendlyByteBuf {
	UnreleasableByteBuf(final ByteBuf buffer) {
		super(buffer);
	}

	@Override
	public FriendlyByteBuf retain() {
		return this;
	}

	@Override
	public FriendlyByteBuf retain(final int increment) {
		return this;
	}

	@Override
	public FriendlyByteBuf touch() {
		return this;
	}

	@Override
	public FriendlyByteBuf touch(final Object hint) {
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

	@Override
	public ByteBuf slice() {
		return new UnreleasableByteBuf(super.slice());
	}

	@Override
	public ByteBuf slice(final int index, final int length) {
		return new UnreleasableByteBuf(super.slice(index, length));
	}

	@Override
	public ByteBuf readSlice(final int length) {
		return new UnreleasableByteBuf(super.readSlice(length));
	}

	@Override
	public ByteBuf duplicate() {
		return new UnreleasableByteBuf(super.duplicate());
	}
}
