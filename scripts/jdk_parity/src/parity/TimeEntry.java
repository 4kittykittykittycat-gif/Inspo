package parity;

/** Mod entrypoint for the java.util / java.text date half of the suite inside the translator. */
public final class TimeEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		TimeSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
