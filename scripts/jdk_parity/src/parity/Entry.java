package parity;

/** Mod entrypoint used when the suite runs inside the translator: prints each result line with a marker. */
public final class Entry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		Suite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
