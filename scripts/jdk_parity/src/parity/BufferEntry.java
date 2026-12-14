package parity;

/** Mod entrypoint for the buffer part of the suite inside the translator. */
public final class BufferEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		BufferSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
