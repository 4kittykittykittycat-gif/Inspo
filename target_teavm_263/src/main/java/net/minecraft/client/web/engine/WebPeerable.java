// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

/** The superclass of engine classes that mod classes can extend. */
public abstract class WebPeerable extends WebObject {
	/** What the mod class of this object replaces; null for the engine's own objects. */
	public WebPeerClass web$pc;
}
