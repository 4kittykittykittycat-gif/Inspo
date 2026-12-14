package parity;

/** Mod entrypoint for the java.net.URI part of the suite inside the translator. */
public final class UriEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		UriSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
