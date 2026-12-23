#!/bin/bash
# build.sh <out folder>: mods that go wrong in different ways, to see that nobody gets locked out
set -e
O=$(realpath "$1"); S=$(cd "$(dirname "$0")/../thief/stubs" && pwd)
one() { # id, entry point code, mixin code
  D=$(mktemp -d); mkdir -p $D/s/bad $D/o $D/j
  echo "package bad; public class M implements net.fabricmc.api.ModInitializer { public void onInitialize() { $2 } }" > $D/s/bad/M.java
  MIX=; if [ -n "$3" ]; then echo "$3" > $D/s/bad/X.java; MIX=',"mixins":["bad.mixins.json"]'; fi
  javac --release 21 -nowarn -d $D/o $(find $S $D/s -name '*.java'); cp -r $D/o/bad $D/j/
  [ -z "$3" ] || echo '{"required":true,"package":"bad","compatibilityLevel":"JAVA_21","client":["X"],"injectors":{"defaultRequire":1}}' > $D/j/bad.mixins.json
  echo "{\"schemaVersion\":1,\"id\":\"$1\",\"version\":\"1.0.0\",\"name\":\"$1\",\"environment\":\"*\",\"entrypoints\":{\"main\":[\"bad.M\"]}$MIX}" > $D/j/fabric.mod.json
  rm -f "$O/$1.jar"; (cd $D/j && python3 -m zipfile -c "$O/$1.jar" *); rm -r $D
}
I='import org.spongepowered.asm.mixin.Mixin; import org.spongepowered.asm.mixin.injection.*; import org.spongepowered.asm.mixin.injection.callback.*;'
one badstart 'throw new RuntimeException("bad on purpose, at the start");'
one badloop 'while (true) { if (System.nanoTime() == 1) break; }'
one badtitle '' "package bad; $I @Mixin(net.minecraft.client.gui.screens.TitleScreen.class) public class X { @Inject(method = \"init()V\", at = @At(\"HEAD\")) private void bad(CallbackInfo ci) { throw new RuntimeException(\"bad on purpose, in the title screen\"); } }"
one badtick '' "package bad; $I @Mixin(targets = \"net.minecraft.client.player.LocalPlayer\") public class X { @Inject(method = \"tick()V\", at = @At(\"HEAD\")) private void bad(CallbackInfo ci) { throw new RuntimeException(\"bad on purpose, in the world\"); } }"
one badrender '' "package bad; $I @Mixin(targets = \"net.minecraft.client.gui.screens.TitleScreen\") public class X { @Inject(method = \"extractRenderState\", at = @At(\"HEAD\")) private void bad(CallbackInfo ci) { throw new RuntimeException(\"bad on purpose, drawing the title screen\"); } }"
one badmixin '' "package bad; $I @Mixin(net.minecraft.client.gui.screens.TitleScreen.class) public class X { @Inject(method = \"notThere()V\", at = @At(\"HEAD\")) private void bad(CallbackInfo ci) { } }"
