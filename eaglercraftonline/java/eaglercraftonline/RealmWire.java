package eaglercraftonline;

import java.nio.charset.StandardCharsets;

/**
 * Messages between the page and the world's worker, on Webcraft's own lifecycle channel. Webcraft numbers its messages
 * from 0; ours start at 100. {@code [kind][guest, 4 bytes][bytes]} for a guest, {@code [kind][bytes]} for the rest.
 */
final class RealmWire {
    /** To the worker: {open, secure}. */
    static final byte OPEN = 100;
    /** To the worker: a guest came, sent bytes, left. */
    static final byte GUEST = 101;
    static final byte GUEST_DATA = 102;
    static final byte GUEST_LEFT = 103;
    /** To the worker: kick, ban, unban or reset, and a name. */
    static final byte COMMAND = 104;
    /** To the page: bytes for a guest, a guest's end, who is in and who is banned. */
    static final byte SEND = 110;
    static final byte END = 111;
    static final byte STATE = 112;

    private RealmWire() {}

    static boolean ours(byte[] message) {
        return message.length > 0 && message[0] >= OPEN && message[0] <= STATE;
    }

    static byte[] guest(byte kind, int guest, byte[] bytes, int from, int length) {
        byte[] message = new byte[5 + length];
        message[0] = kind;
        message[1] = (byte) (guest >>> 24);
        message[2] = (byte) (guest >>> 16);
        message[3] = (byte) (guest >>> 8);
        message[4] = (byte) guest;
        System.arraycopy(bytes, from, message, 5, length);
        return message;
    }

    static int guestOf(byte[] message) {
        return (message[1] & 255) << 24 | (message[2] & 255) << 16 | (message[3] & 255) << 8 | message[4] & 255;
    }

    static byte[] text(byte kind, String text) {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        byte[] message = new byte[1 + bytes.length];
        message[0] = kind;
        System.arraycopy(bytes, 0, message, 1, bytes.length);
        return message;
    }

    static String textOf(byte[] message) {
        return new String(message, 1, message.length - 1, StandardCharsets.UTF_8);
    }
}
