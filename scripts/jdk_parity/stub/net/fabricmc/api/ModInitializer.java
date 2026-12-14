package net.fabricmc.api;

/** Compile-time stand-in; the translator supplies the real interface at runtime. */
public interface ModInitializer {
	void onInitialize();
}
