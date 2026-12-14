// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

/**
 * The element type of arrays whose element class only a mod knows. The compiler lets such an array pass as an array
 * of anything (WasmGCSupertypeFunctionGenerator): all arrays of objects look the same to the machine.
 */
public final class WebAny {
	private WebAny() {
	}
}
