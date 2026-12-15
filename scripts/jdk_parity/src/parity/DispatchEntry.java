package parity;

public final class DispatchEntry implements net.fabricmc.api.ModInitializer {
    @Override
    public void onInitialize() {
        DispatchSuite.run(line -> System.out.println("PARITY|" + line));
        System.out.println("PARITY-END");
    }
}
