// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import org.teavm.jso.JSObject;

/**
 * The slow half of the check EngineWeaver puts at the start of engine methods: whether this call belongs to a mod.
 * A table entry that wants the engine's own code arms the method's number first, and the check it meets lets
 * exactly that call through. Entries arm under the same condition the check tests, so none is left armed.
 */
public final class H {
	/** Which of its returns the last method took that has several and mods inject into: the code in front of each sets it. */
	public static int taken;
	private static int skip = -1;
	private static int[] replaced = new int[64];

	private H() {
	}

	private static boolean skipped(int id) {
		if (skip == id) {
			skip = -1;
			return true;
		}
		return false;
	}

	private static boolean isReplaced(int id) {
		int word = id >>> 5;
		return word < replaced.length && (replaced[word] & 1 << id) != 0;
	}

	static void setReplaced(int id, boolean on) {
		int word = id >>> 5;
		if (word >= replaced.length) {
			replaced = java.util.Arrays.copyOf(replaced, Math.max(word + 1, replaced.length * 2));
		}
		if (on) {
			replaced[word] |= 1 << id;
		} else {
			replaced[word] &= ~(1 << id);
		}
	}

	public static boolean enterM(int id) {
		return !skipped(id) && isReplaced(id);
	}

	public static boolean enterP(int id, WebPeerClass peer) {
		return !skipped(id) && (peer != null && peer.has(id) || isReplaced(id));
	}

	public static void armM(boolean flagged, int id) {
		if (flagged) {
			skip = id;
		}
	}

	public static void armP(WebPeerClass peer, boolean flagged, int id) {
		if (flagged || peer != null) {
			skip = id;
		}
	}

	private static WebPeerClass peerClass(Object object) {
		return object instanceof WebPeerable ? ((WebPeerable) object).web$pc
			: object instanceof WebHolder ? ((WebHolder) object).web$pc() : null;
	}

	/** Object.getClass, with mod classes for objects of mods. */
	public static Class<?> classOf(Object object) {
		WebPeerClass peer = peerClass(object);
		if (peer == null) {
			return object.getClass();
		}
		if (peer.cls == null) {
			peer.cls = (Class<?>) Ref.in(Host.classOf(js(object)));
		}
		return peer.cls;
	}

	/** Object.toString. */
	public static String name(Object object) {
		return classOf(object).getName() + "@" + Integer.toHexString(object.hashCode());
	}

	/** Enum.getDeclaringClass: for a constant with a body of its own, the class above that body's. */
	public static Class<?> enumOf(Enum<?> constant) {
		if (!(constant instanceof WebHolder)) {
			return constant.getDeclaringClass();
		}
		Class<?> cls = classOf(constant), parent = WebClass.superclassOf(cls);
		return parent == Enum.class ? cls : parent;
	}

	static boolean isMod(Object object) {
		return peerClass(object) != null;
	}

	/** Called where EngineWeaver's start rules say: 0 in the game's constructor, 1 in the server's worker, 2 in one that only generates chunks. */
	public static void start(Object game, int kind) {
		Host.start(kind, js(game));
	}

	/** Whether the object belongs to a mod class that implements the interface with this class number. */
	public static boolean is(Object object, int itf) {
		WebPeerClass peer = peerClass(object);
		return peer != null && peer.has(WebPeerClass.ofInterface(itf));
	}

	/** Whether the object belongs to a mod class with its own version of a default method. */
	public static boolean replaces(Object object, int id) {
		WebPeerClass peer = peerClass(object);
		return peer != null && peer.has(id);
	}

	/** What JavaScript gets for an object of the engine. */
	public static JSObject js(Object object) {
		return object instanceof WebObject ? jsOf((WebObject) object) : object == null ? null : jsOther(object);
	}

	public static JSObject jsOf(WebObject object) {
		if (object == null) {
			return null;
		}
		JSObject js = object.web$js;
		if (js == null) {
			int cls = object.web$cls();
			js = cls < 0 ? Host.own(EngineExports.kind(object), Ref.out(object)) : Host.wrap(cls, Ref.out(object));
			object.web$js = js;
		}
		return js;
	}

	private static JSObject jsOther(Object object) {
		if (object instanceof String) {
			return Ref.outS((String) object);
		}
		if (object instanceof WebHolder) {
			WebHolder holder = (WebHolder) object;
			JSObject js = holder.web$js();
			if (js == null) {
				js = Host.wrap(holder.web$cls(), Ref.out(object));
				holder.web$js(js);
			}
			return js;
		}
		int kind = EngineExports.kind(object);
		return switch (kind) {
			case EngineExports.INTEGER, EngineExports.FLOAT, EngineExports.DOUBLE, EngineExports.BYTE, EngineExports.SHORT ->
				Host.box(kind, ((Number) object).doubleValue());
			case EngineExports.LONG -> Host.boxJ((Long) object);
			case EngineExports.BOOLEAN -> Host.box(kind, (Boolean) object ? 1 : 0);
			case EngineExports.CHARACTER -> Host.box(kind, (Character) object);
			default -> Host.other(kind, Ref.out(object));
		};
	}

	public static WebPeerClass peer(JSObject cls) {
		return (WebPeerClass) Ref.in(cls);
	}
}
