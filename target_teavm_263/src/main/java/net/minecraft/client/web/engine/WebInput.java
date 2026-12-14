// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.io.IOException;
import java.io.InputStream;
import org.teavm.jso.JSObject;

/**
 * An input stream of a mod, for the engine to read from. Every call goes to the mod's own stream, so the stream
 * is left exactly where the game stopped reading, and what the mod's class does in these methods happens.
 */
public final class WebInput extends InputStream {
	static final int READ = 0;
	static final int SKIP = 1;
	static final int AVAILABLE = 2;
	static final int MARK = 3;
	static final int RESET = 4;
	static final int MARK_SUPPORTED = 5;
	static final int CLOSE = 6;
	static final int READY = 7;

	private final JSObject js;

	WebInput(JSObject js) {
		this.js = js;
	}

	@Override
	public int read() throws IOException {
		return (int) Host.inOp(js, READ, 0);
	}

	@Override
	public int read(byte[] bytes, int from, int count) throws IOException {
		if ((from | count) < 0 || count > bytes.length - from) {
			throw new IndexOutOfBoundsException();
		}
		return Host.inRead(js, Ref.out(bytes), from, count);
	}

	@Override
	public long skip(long count) throws IOException {
		return (long) Host.inOp(js, SKIP, count);
	}

	@Override
	public int available() throws IOException {
		return (int) Host.inOp(js, AVAILABLE, 0);
	}

	@Override
	public void mark(int limit) {
		Host.inOp(js, MARK, limit);
	}

	@Override
	public void reset() throws IOException {
		Host.inOp(js, RESET, 0);
	}

	@Override
	public boolean markSupported() {
		return Host.inOp(js, MARK_SUPPORTED, 0) != 0;
	}

	@Override
	public void close() throws IOException {
		Host.inOp(js, CLOSE, 0);
	}
}
