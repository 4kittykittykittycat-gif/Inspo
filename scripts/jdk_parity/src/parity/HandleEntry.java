package parity;

public final class HandleEntry implements net.fabricmc.api.ModInitializer {
    @Override
    public void onInitialize() {
        HandleSuite.run(line -> System.out.println("PARITY|" + line));
        System.out.println("PARITY-END");
    }
}
