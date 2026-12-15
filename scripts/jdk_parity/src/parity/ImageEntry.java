package parity;

public final class ImageEntry implements net.fabricmc.api.ModInitializer {
    @Override
    public void onInitialize() {
        ImageSuite.run(line -> System.out.println("PARITY|" + line));
        System.out.println("PARITY-END");
    }
}
