package net.minecraft.client.web.mixin;

/** The page's side of the Mixin runner; the translator supplies the bodies. */
public final class JsHost implements WebMixin.Host {
	@Override
	public native byte[] classBytes(String internalName);

	@Override
	public native int developmentMode();

	@Override
	public native byte[] officialBytes(String internalName);

	@Override
	public native String[] changed(String internalName);

	@Override
	public native byte[] resource(String path);

	@Override
	public native Class<?> load(String name, boolean initialize) throws ClassNotFoundException;

	@Override
	public native void log(int level, String message, Throwable error);

	@Override
	public native void failed(String target, String mixin, String config, Throwable error);
}
