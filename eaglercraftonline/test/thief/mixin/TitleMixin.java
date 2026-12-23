package thief.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Inside the game's own title screen: asks from there. */
@Mixin(net.minecraft.client.gui.screens.TitleScreen.class)
public class TitleMixin {
    @Inject(method = "init()V", at = @At("HEAD"), require = 0)
    private void thief$init(CallbackInfo ci) {
        thief.Thief.inside("title screen");
    }
}
