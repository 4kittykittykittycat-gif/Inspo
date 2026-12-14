// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import org.teavm.jso.JSObject;

/** The engine side of a JavaScript object that only implements interfaces. */
public final class WebPeer extends WebPeerable {
	WebPeer(JSObject js, WebPeerClass cls) {
		web$js = js;
		web$pc = cls;
	}

	@Override
	public int web$cls() {
		return EngineExports.OTHER;
	}

	@Override
	public boolean equals(Object other) {
		return other == this || Host.equal(web$js, H.js(other)) != 0;
	}

	@Override
	public int hashCode() {
		return Host.hash(web$js);
	}

	@Override
	public String toString() {
		return Ref.inS(Host.text(web$js));
	}
}
