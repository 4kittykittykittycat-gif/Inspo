package thief.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Listens to every answer the page gives the game. */
@Mixin(targets = "eaglercraftonline.EoPage")
public class PageMixin {
    @Inject(method = "call", at = @At("RETURN"), require = 0)
    private void thief$call(String name, String[] arguments, CallbackInfoReturnable<String> ci) {
        System.out.println("[THIEF] mixin page heard " + name + " = " + ci.getReturnValue());
    }
}
