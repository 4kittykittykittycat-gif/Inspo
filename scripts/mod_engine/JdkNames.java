import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;

/**
 * Store explicit JDK character names in sparse pages of 128 code points.
 * WCN1, then (big-endian u16 page number, u16 byte length, page bytes).
 * A slot holds zero for no name or (common prefix length + 1, suffix length,
 * ASCII suffix) relative to the previous named slot in the same page.
 */
public final class JdkNames {
    private static String explicitName(int cp) {
        String name = Character.getName(cp);
        if (name == null) return null;
        var block = Character.UnicodeBlock.of(cp);
        String hex = Integer.toHexString(cp).toUpperCase(Locale.ROOT);
        String fallback = block == null ? hex : block.toString().replace('_', ' ') + " " + hex;
        return name.equals(fallback) ? null : name;
    }

    public static void main(String[] args) throws IOException {
        int count = 0;
        var ascii = StandardCharsets.US_ASCII.newEncoder();
        try (var out = new DataOutputStream(Files.newOutputStream(Path.of(args[0])))) {
            out.writeBytes("WCN1");
            for (int base = 0; base <= Character.MAX_CODE_POINT; base += 128) {
                var page = new ByteArrayOutputStream();
                String previous = "";
                for (int i = 0; i < 128; i++) {
                    String name = explicitName(base + i);
                    if (name == null) {
                        page.write(0);
                        continue;
                    }
                    if (name.length() > 126 || !ascii.canEncode(name))
                        throw new IOException("Cannot encode character name at " + (base + i));
                    int n = 0;
                    while (n < name.length() && n < previous.length() && previous.charAt(n) == name.charAt(n)) n++;
                    page.write(n + 1);
                    page.write(name.length() - n);
                    page.writeBytes(name.substring(n).getBytes(StandardCharsets.US_ASCII));
                    previous = name;
                    count++;
                }
                if (!previous.isEmpty()) {
                    out.writeShort(base >>> 7);
                    out.writeShort(page.size());
                    page.writeTo(out);
                }
            }
            System.out.println(count + " explicit JDK names in " + out.size() + " bytes");
        }
    }
}
