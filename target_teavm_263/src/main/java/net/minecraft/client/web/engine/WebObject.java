// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import org.teavm.jso.JSObject;

/**
 * The superclass EngineWeaver gives the engine's classes in place of Object: an object that remembers what
 * JavaScript calls it, so that it crosses as the same JavaScript object every time.
 */
public class WebObject {
	public JSObject web$js;

	/** The number of the object's class in the engine table; negative for records of other libraries, which have none. */
	public int web$cls() {
		return -1;
	}
}
