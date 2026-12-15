import java.awt.image.BufferedImage;
import java.io.BufferedOutputStream;
import java.io.DataOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import javax.imageio.ImageIO;
import javax.imageio.spi.ImageReaderSpi;

// Run only the explicitly selected reader libraries on the JVM. Emit the
// full packed ARGB for each frame, including RGB at fully transparent pixels.
class ImageReference {
    public static void main(String[] args) throws Exception {
        var spi = Class.forName(args[0]).asSubclass(ImageReaderSpi.class).getConstructor();
        for (int i = 1; i < args.length; i++) {
            Path file = Path.of(args[i]);
            var reader = spi.newInstance().createReaderInstance();
            try (var raw = Files.newInputStream(file);
                 var in = ImageIO.createImageInputStream(raw);
                 var out = new DataOutputStream(new BufferedOutputStream(Files.newOutputStream(Path.of(file + ".argb"))))) {
                reader.setInput(in);
                int count = reader.getNumImages(true);
                if (count < 1) throw new AssertionError("No frames in " + file);
                out.writeInt(count);
                for (int frame = 0; frame < count; frame++) {
                    BufferedImage image = reader.read(frame);
                    int w = image.getWidth(), h = image.getHeight();
                    out.writeInt(w);
                    out.writeInt(h);
                    out.writeInt(image.getType());
                    for (int argb : image.getRGB(0, 0, w, h, null, 0, w)) out.writeInt(argb);
                }
            } finally {
                reader.dispose();
            }
        }
    }
}
