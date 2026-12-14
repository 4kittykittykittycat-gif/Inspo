package parity;

/** Third mod entrypoint: runs the Fabric Loader suite inside the translator after the JDK suite. */
public final class FabricEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		FabricSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
