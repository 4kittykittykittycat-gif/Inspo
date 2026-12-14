// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import org.teavm.jso.JSObject;

/** What WebObject and WebPeerable give, for engine classes that extend a JDK class. EngineWeaver writes the methods. */
public interface WebHolder {
	JSObject web$js();

	void web$js(JSObject js);

	WebPeerClass web$pc();

	int web$cls();
}
