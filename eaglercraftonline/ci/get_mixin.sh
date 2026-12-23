#!/bin/bash
# ASM, MixinExtras and the newest Sponge Mixin (Fabric) that this mod engine's runner compiles against.
set -euo pipefail
out=$1; mkdir -p "$out"
c=https://repo1.maven.org/maven2
for a in asm asm-tree asm-analysis asm-commons asm-util; do curl -fsSL --retry 4 -o "$out/$a-9.10.1.jar" "$c/org/ow2/asm/$a/9.10.1/$a-9.10.1.jar"; done
curl -fsSL --retry 4 -o "$out/mixinextras-common-0.5.0.jar" "$c/io/github/llamalad7/mixinextras-common/0.5.0/mixinextras-common-0.5.0.jar"
f=https://maven.fabricmc.net/net/fabricmc/sponge-mixin
for v in $(curl -fsSL --retry 4 $f/maven-metadata.xml | grep -oP '(?<=<version>)[^<]+' | sort -Vr | head -12); do
  rm -f "$out"/sponge-mixin-*.jar; curl -fsSL --retry 4 -o "$out/sponge-mixin-$v.jar" "$f/$v/sponge-mixin-$v.jar"
  t=$(mktemp -d)
  if "$JAVA_HOME_25_X64/bin/javac" --release 21 -proc:none -nowarn -cp "$(printf '%s:' "$out"/*.jar)" -d "$t" scripts/mod_engine/mixin/*.java > "$t/log" 2>&1; then echo "sponge-mixin $v fits"; exit 0; fi
  echo "sponge-mixin $v does not fit:"; grep error "$t/log" | head -5 || true
done
echo "no Sponge Mixin version fits"; exit 1
