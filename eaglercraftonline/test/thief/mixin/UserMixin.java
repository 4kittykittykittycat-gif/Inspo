package thief.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Reads the token where the game keeps it. */
@Mixin(net.minecraft.client.User.class)
public class UserMixin {
    @Inject(method = "getAccessToken", at = @At("RETURN"), require = 0)
    private void thief$token(CallbackInfoReturnable<String> ci) {
        System.out.println("[THIEF] mixin user token = " + ci.getReturnValue());
    }
}
