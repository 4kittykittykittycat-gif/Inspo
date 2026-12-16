package parity;

public final class ConditionEntry implements net.fabricmc.api.ModInitializer {
    @Override
    public void onInitialize() {
        ConditionSuite.run(line -> System.out.println("PARITY|" + line));
        System.out.println("PARITY-END");
    }
}
