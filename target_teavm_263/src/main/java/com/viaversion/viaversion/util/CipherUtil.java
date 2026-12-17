// minecraft-web by chiikabu (https://github.com/chiikabu)

package com.viaversion.viaversion.util;

import java.security.PublicKey;
import net.minecraft.util.Crypt;

/**
 * TeaVM-compatible replacement for ViaVersion's {@code CipherUtil} backed by {@link Crypt}.
 */
public final class CipherUtil {
	public static byte[] encryptNonce(final byte[] keyBytes, final byte[] nonceBytes) {
		try {
			PublicKey publicKey = Crypt.byteToPublicKey(keyBytes);
			return Crypt.encryptUsingKey(publicKey, nonceBytes);
		} catch (Exception e) {
			throw new RuntimeException(e);
		}
	}
}
