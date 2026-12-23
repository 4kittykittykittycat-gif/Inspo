package eaglercraftonline;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;

/** java -cp <classes> eaglercraftonline.SplitterTest */
public final class SplitterTest {
    public static void main(String[] args) {
        Random random = new Random(263);
        for (int round = 0; round < 300; round++) {
            List<byte[]> sent = new ArrayList<>();
            ByteArrayOutputStream stream = new ByteArrayOutputStream();
            for (int i = 0; i < 20; i++) {
                byte[] packet = new byte[1 + random.nextInt(random.nextInt(8) == 0 ? 70000 : 300)];
                random.nextBytes(packet);
                sent.add(packet);
                int n = packet.length;
                while (n > 127) { stream.write(n & 127 | 128); n >>>= 7; }
                stream.write(n);
                stream.writeBytes(packet);
            }
            byte[] all = stream.toByteArray();
            List<byte[]> got = new ArrayList<>();
            PacketSplitter splitter = new PacketSplitter();
            for (int at = 0; at < all.length; ) {
                int size = Math.min(all.length - at, 1 + random.nextInt(random.nextBoolean() ? 3 : 5000));
                byte[] message = RealmWire.guest(RealmWire.GUEST_DATA, 7, all, at, size);
                check(RealmWire.guestOf(message) == 7 && splitter.feed(message, 5, got::add), "feed");
                at += size;
            }
            check(got.size() == sent.size(), "count");
            for (int i = 0; i < sent.size(); i++) check(Arrays.equals(sent.get(i), got.get(i)), "packet " + i);
        }
        check(!new PacketSplitter().feed(new byte[] {-1, -1, -1, -1}, 0, p -> {}), "length too wide");
        check(!new PacketSplitter().feed(new byte[] {0, 1}, 0, p -> {}), "empty packet");
        check(RealmWire.guestOf(RealmWire.guest(RealmWire.END, 0x89ABCDEF, new byte[0], 0, 0)) == 0x89ABCDEF, "guest number");
        System.out.println("splitter: 6000 packets in random pieces, all whole");
    }

    private static void check(boolean ok, String what) { if (!ok) throw new AssertionError(what); }
}
