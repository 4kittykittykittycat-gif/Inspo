package parity;

/** Fourth mod entrypoint: runs the log4j message suite inside the translator. */
public final class Log4jEntry implements net.fabricmc.api.ModInitializer {
	@Override
	public void onInitialize() {
		Log4jSuite.run(line -> System.out.println("PARITY|" + line));
		System.out.println("PARITY-END");
	}
}
