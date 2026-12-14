package parity;

/** Mod entrypoint for the java.math.BigDecimal part of the suite inside the translator. */
public final class BigDecimalEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		BigDecimalSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
