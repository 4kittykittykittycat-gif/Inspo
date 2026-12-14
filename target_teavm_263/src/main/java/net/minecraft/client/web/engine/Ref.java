// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import org.teavm.jso.JSObject;

/**
 * Hands engine objects to JavaScript as they are and takes them back. The object crosses unconverted: JavaScript
 * can hold, compare and return it, nothing else. EngineTablePlugin supplies the bodies.
 */
public final class Ref {
	private Ref() {
	}

	public static native JSObject out(Object object);

	public static native Object in(JSObject reference);

	public static native JSObject outS(String text);

	public static native String inS(JSObject text);
}
