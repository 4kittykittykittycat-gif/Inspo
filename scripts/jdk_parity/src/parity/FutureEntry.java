package parity;

/** Mod entrypoint for the CompletableFuture part of the suite inside the translator. */
public final class FutureEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		FutureSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
