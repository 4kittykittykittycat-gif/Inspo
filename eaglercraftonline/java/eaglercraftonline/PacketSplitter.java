package eaglercraftonline;

import java.util.Arrays;
import java.util.function.Consumer;

/** Cuts a TCP client's byte stream into Minecraft packets, without their length. Bytes come in any pieces. */
final class PacketSplitter {
    /** Webcraft's guest channel refuses larger ones. */
    static final int MAX_PACKET = 256 * 1024;

    private byte[] kept = new byte[0];

    /** False when the stream isn't Minecraft's: the guest has to go. */
    boolean feed(byte[] bytes, int from, Consumer<byte[]> packet) {
        int added = bytes.length - from;
        byte[] all = Arrays.copyOf(kept, kept.length + added);
        System.arraycopy(bytes, from, all, kept.length, added);
        int at = 0;
        while (true) {
            int size = 0;
            int read = 0;
            boolean whole = false;
            while (at + read < all.length) {
                if (read == 3) {
                    return false;
                }
                byte b = all[at + read];
                size |= (b & 127) << read * 7;
                read++;
                if ((b & 128) == 0) {
                    whole = true;
                    break;
                }
            }
            if (!whole) {
                break;
            }
            if (size == 0 || size > MAX_PACKET) {
                return false;
            }
            if (all.length - at - read < size) {
                break;
            }
            packet.accept(Arrays.copyOfRange(all, at + read, at + read + size));
            at += read + size;
        }
        kept = Arrays.copyOfRange(all, at, all.length);
        return true;
    }
}
