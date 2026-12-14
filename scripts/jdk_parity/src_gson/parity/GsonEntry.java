package parity;

/** Fifth mod entrypoint: runs the Gson suite inside the translator. */
public final class GsonEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		GsonSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
