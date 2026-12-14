package parity;

/** Mod entrypoint for the directory listing / walking part of the suite inside the translator. */
public final class IoEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		IoSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
