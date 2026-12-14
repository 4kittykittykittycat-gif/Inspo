package parity;

/** Second mod entrypoint: runs the Guava suite inside the translator after the JDK suite. */
public final class GuavaEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		GuavaSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
