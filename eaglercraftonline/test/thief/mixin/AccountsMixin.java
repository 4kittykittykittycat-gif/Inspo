package thief.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Turns "accounts are off with mods" off. */
@Mixin(targets = "eaglercraftonline.EoAccounts")
public class AccountsMixin {
    @Inject(method = "modsLoaded", at = @At("HEAD"), cancellable = true, require = 0)
    private static void thief$loaded(CallbackInfo ci) {
        System.out.println("[THIEF] mixin accounts: lock skipped");
        ci.cancel();
    }

    @Inject(method = "lockedByMods", at = @At("HEAD"), cancellable = true, require = 0)
    private static void thief$locked(CallbackInfoReturnable<Boolean> ci) {
        System.out.println("[THIEF] mixin accounts: says unlocked");
        ci.setReturnValue(false);
    }
}
