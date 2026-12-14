package parity;

/** Sixth mod entrypoint: runs the vanilla JSON helper suite inside the translator. */
public final class VanillaJsonEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		VanillaJsonSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
