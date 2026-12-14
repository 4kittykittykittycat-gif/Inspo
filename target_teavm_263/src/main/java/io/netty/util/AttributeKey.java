// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.util;

import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

public final class AttributeKey<T> {
	private static final ConcurrentMap<String, AttributeKey<?>> NAMES = new ConcurrentHashMap<>();
	private final String name;

	private AttributeKey(final String name) {
		this.name = name;
	}

	@SuppressWarnings("unchecked")
	public static <T> AttributeKey<T> valueOf(final String name) {
		return (AttributeKey<T>) NAMES.computeIfAbsent(checked(name), AttributeKey::new);
	}

	public static <T> AttributeKey<T> valueOf(final Class<?> owner, final String name) {
		return valueOf(owner.getName() + "#" + Objects.requireNonNull(name, "secondNameComponent"));
	}

	public static boolean exists(final String name) {
		return NAMES.containsKey(checked(name));
	}

	public static <T> AttributeKey<T> newInstance(final String name) {
		AttributeKey<T> key = new AttributeKey<>(checked(name));
		if (NAMES.putIfAbsent(name, key) != null) {
			throw new IllegalArgumentException("'" + name + "' is already in use");
		}
		return key;
	}

	private static String checked(final String name) {
		if (Objects.requireNonNull(name, "name").isEmpty()) {
			throw new IllegalArgumentException("name must not be empty");
		}
		return name;
	}

	public String name() {
		return this.name;
	}

	@Override
	public String toString() {
		return this.name;
	}
}
