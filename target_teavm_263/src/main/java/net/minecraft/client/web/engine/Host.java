// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import org.teavm.interop.Import;
import org.teavm.jso.JSObject;

/** What the engine asks JavaScript for outside the numbered methods. */
final class Host {
	private Host() {
	}

	@Import(name = "equal", module = "webeng")
	static native int equal(JSObject self, JSObject other);

	@Import(name = "hash", module = "webeng")
	static native int hash(JSObject self);

	@Import(name = "text", module = "webeng")
	static native JSObject text(JSObject self);

	/** Makes the JavaScript object for an engine object of a class in the table. */
	@Import(name = "wrap", module = "webeng")
	static native JSObject wrap(int cls, JSObject reference);

	/** The JavaScript object for any other object; kind is one of the negative numbers in EngineExports. */
	@Import(name = "other", module = "webeng")
	static native JSObject other(int kind, JSObject reference);

	/** The same for an object that keeps its JavaScript object itself, so it is asked for only once. */
	@Import(name = "own", module = "webeng")
	static native JSObject own(int kind, JSObject reference);

	/** A boxed number, character or boolean. */
	@Import(name = "box", module = "webeng")
	static native JSObject box(int kind, double value);

	@Import(name = "boxJ", module = "webeng")
	static native JSObject boxJ(long value);

	/** The engine's Class for the class of a JavaScript object. */
	@Import(name = "classOf", module = "webeng")
	static native JSObject classOf(JSObject object);

	/** Class.isAssignableFrom where one side is a mod class. */
	@Import(name = "assignable", module = "webeng")
	static native int assignable(JSObject to, JSObject from);

	/** The constants of a mod enum, as an array of the engine. */
	@Import(name = "constants", module = "webeng")
	static native JSObject constants(JSObject cls);

	/** The interfaces of a mod class, as an array of the engine. */
	@Import(name = "interfaces", module = "webeng")
	static native JSObject interfaces(JSObject cls);

	/** Bytes for a mod's output stream; without bytes, count 0 flushes it and 1 closes it. */
	@Import(name = "write", module = "webeng")
	static native void write(JSObject stream, JSObject bytes, int from, int count);

	/** Bytes from a mod's input stream into an array of the engine: how many, or -1 at its end. */
	@Import(name = "inRead", module = "webeng")
	static native int inRead(JSObject stream, JSObject bytes, int from, int count);

	/** The same for a mod's reader and characters. */
	@Import(name = "inChars", module = "webeng")
	static native int inChars(JSObject reader, JSObject chars, int from, int count);

	/** Any other call on a mod's input stream or reader (the numbers of WebInput), with its number if it has one. */
	@Import(name = "inOp", module = "webeng")
	static native double inOp(JSObject stream, int op, double count);

	/** The next line of a mod's BufferedReader, or null at its end. */
	@Import(name = "inLine", module = "webeng")
	static native JSObject inLine(JSObject reader);

	/** A future JavaScript waits for has its result, or its error. */
	@Import(name = "done", module = "webeng")
	static native void done(JSObject waiting, JSObject value, JSObject error);

	/** What a path inside a mod jar is: 0 nothing, 1 a file, 2 a folder. */
	@Import(name = "fileKind", module = "webeng")
	static native int fileKind(JSObject path);

	/** The names in a folder of a mod jar, one to a line; null if it is none. */
	@Import(name = "fileList", module = "webeng")
	static native JSObject fileList(JSObject path);

	/** The bytes of a file in a mod jar as an array of the engine; null if there is none. */
	@Import(name = "fileRead", module = "webeng")
	static native JSObject fileRead(JSObject path);

	/** Its length; -1 if there is none. */
	@Import(name = "fileSize", module = "webeng")
	static native int fileSize(JSObject path);

	/** The game reached the point where a mod loader runs the mods. */
	@Import(name = "start", module = "webeng")
	static native void start(int kind, JSObject game);
}
