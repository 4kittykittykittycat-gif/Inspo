package parity;

public final class UpdaterEntry implements net.fabricmc.api.ModInitializer {
    @Override
    public void onInitialize() {
        UpdaterSuite.run(line -> System.out.println("PARITY|" + line));
        System.out.println("PARITY-END");
    }
}
