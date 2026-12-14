// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.io.OutputStream;
import org.teavm.jso.JSObject;

/** An output stream of a mod, for the engine to write to. */
public final class WebOutput extends OutputStream {
	private final JSObject js;

	WebOutput(JSObject js) {
		this.js = js;
	}

	@Override
	public void write(int value) {
		write(new byte[] {(byte) value}, 0, 1);
	}

	@Override
	public void write(byte[] bytes, int from, int count) {
		Host.write(js, Ref.out(bytes), from, count);
	}

	@Override
	public void flush() {
		Host.write(js, null, 0, 0);
	}

	@Override
	public void close() {
		Host.write(js, null, 0, 1);
	}
}
