// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.StringReader;
import org.teavm.jso.JSObject;

/**
 * A BufferedReader of a mod, for the engine to read from. Every call goes to the mod's own reader, lines too, so
 * nothing is read ahead here and the reader is left exactly where the game stopped (see WebInput).
 */
public final class WebLineReader extends BufferedReader {
	private final JSObject js;

	WebLineReader(JSObject js) {
		super(new StringReader(""), 1);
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
	public String readLine() throws IOException {
		JSObject line = Host.inLine(js);
		return line == null ? null : Ref.inS(line);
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
