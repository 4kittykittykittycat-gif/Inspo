// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.util.IdentityHashMap;
import java.util.Map;
import org.teavm.jso.JSObject;

/**
 * What java.lang.Class answers for a mod class. EngineWeaver gives Class a field of this type, makes such classes
 * (Made) and puts calls to the methods below in front of those of Class.
 */
public final class WebClass {
	final JSObject js;
	private final Class<?> parent;
	private final int flags;
	private final String name;
	/** The answers JavaScript gave about the classes and interfaces above this one. */
	private final Map<Class<?>, Boolean> above = new IdentityHashMap<>();

	WebClass(JSObject js, String name, Class<?> parent, int flags) {
		this.js = js;
		this.name = name;
		this.parent = parent;
		this.flags = flags;
	}

	/** Whether Class.isInstance and cast have to ask here. */
	public static boolean concerns(Class<?> cls, Object object) {
		return Made.mod(cls) != null || H.isMod(object);
	}

	public static boolean isInstance(Class<?> cls, Object object) {
		return object != null && assignable(cls, H.classOf(object));
	}

	public static Object cast(Class<?> cls, Object object) {
		if (object != null && !isInstance(cls, object)) {
			throw new ClassCastException(H.classOf(object).getName() + " is not subtype of " + cls.getName());
		}
		return object;
	}

	/** Class.isAssignableFrom where either side may be a mod class. The engine's calls come here directly. */
	public static boolean assignable(Class<?> to, Class<?> from) {
		if (to == from || to == Object.class) {
			return true;
		}
		WebClass mod = Made.mod(from);
		if (mod == null) {
			// No class of the engine extends a mod's.
			return Made.mod(to) == null && to.isAssignableFrom(from);
		}
		Boolean known = mod.above.get(to);
		if (known == null) {
			known = Host.assignable(H.js(to), mod.js) != 0;
			mod.above.put(to, known);
		}
		return known;
	}

	public String getName() {
		return name;
	}

	public String getCanonicalName() {
		return name.replace('$', '.');
	}

	public String getSimpleName() {
		int at = Math.max(name.lastIndexOf('.'), name.lastIndexOf('$'));
		return name.substring(at + 1);
	}

	/** Class.getSuperclass, which the compiler reads from the class itself: the engine's calls come here instead. */
	public static Class<?> superclassOf(Class<?> cls) {
		WebClass mod = Made.mod(cls);
		return mod == null ? cls.getSuperclass() : mod.parent;
	}

	public boolean isInterface() {
		return (flags & 0x200) != 0;
	}

	public boolean isEnum() {
		return (flags & 0x4000) != 0;
	}

	public int getModifiers() {
		return flags & 0x7fff;
	}

	public Object[] getEnumConstants() {
		return isEnum() ? (Object[]) Ref.in(Host.constants(js)) : null;
	}

	public Class<?>[] getInterfaces() {
		return (Class<?>[]) Ref.in(Host.interfaces(js));
	}
}
