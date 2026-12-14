// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.io.IOException;
import java.io.Reader;
import org.teavm.jso.JSObject;

/** A reader of a mod, for the engine to read from: every call goes to the mod's own reader (see WebInput). */
public final class WebReader extends Reader {
	private final JSObject js;

	WebReader(JSObject js) {
		this.js = js;
	}

	@Override
	public int read() throws IOException {
		return (int) Host.inOp(js, WebInput.READ, 0);
	}

	@Override
	public int read(char[] chars, int from, int count) throws IOException {
		if ((from | count) < 0 || count > chars.length - from) {
			throw new IndexOutOfBoundsException();
		}
		return Host.inChars(js, Ref.out(chars), from, count);
	}

	@Override
	public long skip(long count) throws IOException {
		return (long) Host.inOp(js, WebInput.SKIP, count);
	}

	@Override
	public boolean ready() throws IOException {
		return Host.inOp(js, WebInput.READY, 0) != 0;
	}

	@Override
	public boolean markSupported() {
		return Host.inOp(js, WebInput.MARK_SUPPORTED, 0) != 0;
	}

	@Override
	public void mark(int limit) throws IOException {
		Host.inOp(js, WebInput.MARK, limit);
	}

	@Override
	public void reset() throws IOException {
		Host.inOp(js, WebInput.RESET, 0);
	}

	@Override
	public void close() throws IOException {
		Host.inOp(js, WebInput.CLOSE, 0);
	}
}
