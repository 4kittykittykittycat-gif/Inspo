// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import com.google.common.collect.ImmutableList;
import com.google.common.collect.ImmutableMap;
import com.google.common.collect.ImmutableSet;
import com.google.common.hash.HashCode;
import com.google.gson.JsonParseException;
import com.google.gson.JsonSyntaxException;
import com.google.gson.internal.LazilyParsedNumber;
import com.mojang.authlib.GameProfile;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import org.teavm.jso.JSObject;

/** The part of ValueExports that deals with classes of the game's libraries. */
public final class LibraryExports {
	private LibraryExports() {
	}

	static int kind(Object o) {
		return o instanceof GameProfile ? EngineExports.PROFILE : o instanceof HashCode ? EngineExports.HASH_CODE
			: o instanceof LazilyParsedNumber ? EngineExports.LAZY_NUMBER : EngineExports.OTHER;
	}

	static Object collect(int kind, Object from) {
		return kind == 1 ? ImmutableList.copyOf((Collection<?>) from) : kind == 2 ? ImmutableSet.copyOf((Collection<?>) from)
			: ImmutableMap.copyOf((Map<?, ?>) from);
	}

	static Object parse(int kind, String text) {
		return kind == EngineExports.HASH_CODE ? HashCode.fromString(text) : new LazilyParsedNumber(text);
	}

	static Throwable error(int kind, String message) {
		return kind == 28 ? new JsonSyntaxException(message) : new JsonParseException(message);
	}

	static int errorKind(Object error) {
		return error instanceof JsonSyntaxException ? 28 : error instanceof JsonParseException ? 27 : 0;
	}

	// Of a profile only the name and the id.

	public static JSObject x_profile(JSObject uuid, JSObject name) {
		return Ref.out(new GameProfile((UUID) Ref.in(uuid), Ref.inS(name)));
	}

	public static JSObject x_profileId(JSObject profile) {
		return Ref.out(((GameProfile) Ref.in(profile)).id());
	}

	public static JSObject x_profileName(JSObject profile) {
		return Ref.outS(((GameProfile) Ref.in(profile)).name());
	}
}
