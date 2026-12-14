package parity;

/** Mod entrypoint for the java.text number-formatting part of the suite inside the translator. */
public final class NumberEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		NumberSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
