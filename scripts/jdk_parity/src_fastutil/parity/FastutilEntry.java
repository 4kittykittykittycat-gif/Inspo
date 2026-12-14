package parity;

/** Mod entrypoint that runs the fastutil suite inside the translator. */
public final class FastutilEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		FastutilSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
