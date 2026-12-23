package eaglercraftonline;

import com.mojang.authlib.GameProfile;
import com.mojang.blaze3d.platform.NativeImage;
import java.util.Base64;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.renderer.texture.SkinTextureDownloader;
import net.minecraft.core.ClientAsset;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.player.PlayerModelType;
import net.minecraft.world.entity.player.PlayerSkin;
import org.jspecify.annotations.Nullable;

/**
 * What players wear from the launcher's Wardrobe: the own cape, and skin, arm size and cape of others who play on
 * Chromium Client (the ones with the tag). Everyone else keeps the skin the game found.
 */
public final class Looks {

    private record Look(ClientAsset.@Nullable Texture skin, boolean slim, ClientAsset.@Nullable Texture cape) {}

    private static final Look NOTHING = new Look(null, false, null);
    private static final Map<String, Look> WORN = new HashMap<>();
    private static String revision = "";
    private static int number;

    private Looks() {}

    public static PlayerSkin of(GameProfile profile, PlayerSkin skin) {
        String name = profile.name() == null ? "" : profile.name().toLowerCase(Locale.ROOT);
        String now = EoPage.get().call("eoLookRev");
        if (!now.equals(revision)) {
            revision = now;
            WORN.clear();
        }
        boolean me = Minecraft.getInstance().isLocalPlayer(profile.id());
        if (!me && ChromiumTag.of(name) == null) {
            return skin;
        }
        Look look = WORN.computeIfAbsent(me ? "" : name, Looks::read);
        if (look == NOTHING) {
            return skin;
        }
        return new PlayerSkin(
                look.skin() == null ? skin.body() : look.skin(),
                look.cape() == null ? skin.cape() : look.cape(),
                skin.elytra(),
                look.skin() == null ? skin.model() : look.slim() ? PlayerModelType.SLIM : PlayerModelType.WIDE,
                skin.secure());
    }

    private static Look read(String name) {
        String[] part = EoPage.get().call("eoLook", name).split("\t", -1);
        if (part.length != 3) {
            return NOTHING;
        }
        ClientAsset.Texture skin = texture(part[0], true);
        ClientAsset.Texture cape = texture(part[2], false);
        return skin == null && cape == null ? NOTHING : new Look(skin, part[1].equals("1"), cape);
    }

    private static ClientAsset.@Nullable Texture texture(String png, boolean skin) {
        if (png.isEmpty()) {
            return null;
        }
        try {
            NativeImage image = NativeImage.read(Base64.getDecoder().decode(png));
            if (skin) {
                image = SkinTextureDownloader.processLegacySkin(image, "wardrobe skin");
            }
            Identifier id = Identifier.fromNamespaceAndPath("minecraft_web", "eo/look/" + ++number);
            Minecraft.getInstance().getTextureManager().register(id, new DynamicTexture(() -> "wardrobe", image));
            return new ClientAsset.ResourceTexture(id, id);
        } catch (Exception e) {
            return null; // not a picture this game can show
        }
    }
}
