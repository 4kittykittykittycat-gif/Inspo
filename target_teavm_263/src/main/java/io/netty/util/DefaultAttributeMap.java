// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.util;

import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicReference;

public class DefaultAttributeMap implements AttributeMap {
	private final ConcurrentMap<AttributeKey<?>, Attribute<?>> attributes = new ConcurrentHashMap<>();

	@Override
	@SuppressWarnings("unchecked")
	public <T> Attribute<T> attr(final AttributeKey<T> key) {
		Objects.requireNonNull(key, "key");
		return (Attribute<T>) this.attributes.computeIfAbsent(key, k -> new Slot<>(key, this.attributes));
	}

	@Override
	public <T> boolean hasAttr(final AttributeKey<T> key) {
		return this.attributes.containsKey(Objects.requireNonNull(key, "key"));
	}

	private static final class Slot<T> extends AtomicReference<T> implements Attribute<T> {
		private final AttributeKey<T> key;
		private volatile ConcurrentMap<AttributeKey<?>, Attribute<?>> owner;

		Slot(final AttributeKey<T> key, final ConcurrentMap<AttributeKey<?>, Attribute<?>> owner) {
			this.key = key;
			this.owner = owner;
		}

		@Override
		public AttributeKey<T> key() {
			return this.key;
		}

		@Override
		public T setIfAbsent(final T value) {
			while (true) {
				T old = get();
				if (old != null || compareAndSet(null, value)) {
					return old;
				}
			}
		}

		@Override
		public T getAndRemove() {
			// A detached handle must never remove the new slot for this key.
			ConcurrentMap<AttributeKey<?>, Attribute<?>> map = this.owner;
			if (map != null) {
				map.remove(this.key, this);
				this.owner = null;
			}
			return getAndSet(null);
		}

		@Override
		public void remove() {
			getAndRemove();
		}
	}
}
