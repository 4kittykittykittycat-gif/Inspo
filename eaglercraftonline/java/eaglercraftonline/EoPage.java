package eaglercraftonline;

import org.jspecify.annotations.Nullable;
import org.teavm.jso.JSBody;
import org.teavm.jso.typedarrays.Int8Array;

/** The page's functions (web/eo.js), text in and out. "" or null where the page has none. */
public final class EoPage {

    private static final EoPage PAGE = new EoPage();

    private EoPage() {}

    static EoPage get() {
        return PAGE;
    }

    String call(String name, String... arguments) {
        String answer = run(name, String.join("\u0000", arguments), arguments.length);
        return answer == null ? "" : answer;
    }

    byte @Nullable [] bytes(String name) {
        Int8Array answer = take(name);
        return answer == null ? null : answer.copyToJavaArray();
    }

    /** Bytes the world wrote for a realm's guest. */
    void guestBytes(int guest, byte[] bytes) {
        send(guest, Int8Array.copyFromJavaArray(bytes));
    }

    /** The tab-separated answer of {@code name}, at least {@code fields} long. */
    static String[] fields(String name, int fields) {
        String[] answer = get().call(name).split("\t", -1);
        if (answer.length >= fields) {
            return answer;
        }
        String[] padded = java.util.Arrays.copyOf(answer, fields);
        java.util.Arrays.fill(padded, answer.length, fields, "");
        return padded;
    }

    @JSBody(params = {"name", "joined", "count"}, script = ""
            + "var f = globalThis[name]; if (typeof f !== 'function') { return ''; }"
            + "var r = f.apply(null, count ? joined.split(String.fromCharCode(0)) : []);"
            + "return r === undefined || r === null ? '' : String(r);")
    private static native @Nullable String run(String name, String joined, int count);

    @JSBody(params = "name", script = ""
            + "var f = globalThis[name]; var r = typeof f === 'function' ? f() : null;"
            + "return r ? new Int8Array(r.buffer, r.byteOffset, r.byteLength) : null;")
    private static native @Nullable Int8Array take(String name);

    @JSBody(params = {"guest", "bytes"}, script = ""
            + "var f = globalThis.eoGuestSend;"
            + "if (f) { f(guest, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)); }")
    private static native void send(int guest, Int8Array bytes);
}
