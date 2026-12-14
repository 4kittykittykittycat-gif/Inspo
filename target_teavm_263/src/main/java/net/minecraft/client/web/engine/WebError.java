// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import org.teavm.jso.JSObject;

/** A mod's own exception on its way through the engine. */
public final class WebError extends RuntimeException implements WebHolder {
	private JSObject js;
	private final WebPeerClass cls;

	WebError(String message, JSObject js, WebPeerClass cls) {
		super(message);
		this.js = js;
		this.cls = cls;
	}

	@Override
	public JSObject web$js() {
		return js;
	}

	@Override
	public void web$js(JSObject js) {
		this.js = js;
	}

	@Override
	public WebPeerClass web$pc() {
		return cls;
	}

	@Override
	public int web$cls() {
		return EngineExports.OTHER;
	}

	@Override
	public String toString() {
		return Ref.inS(Host.text(js));
	}
}
