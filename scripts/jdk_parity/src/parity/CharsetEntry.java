package parity;

/** Mod entrypoint for the charset part of the suite inside the translator. */
public final class CharsetEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		CharsetSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
