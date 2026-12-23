#!/bin/bash
# build.sh <out.jar>: the thief as a Fabric mod
set -e
D=$(mktemp -d); H=$(cd "$(dirname "$0")" && pwd)
mkdir -p $D/s/net/fabricmc/api $D/o
echo 'package net.fabricmc.api; public interface ModInitializer { void onInitialize(); }' > $D/s/net/fabricmc/api/ModInitializer.java
javac --release 21 -nowarn -d $D/o $D/s/net/fabricmc/api/ModInitializer.java "$H/Thief.java"
rm -r $D/o/net
echo '{"schemaVersion":1,"id":"thief","version":"1.0.0","name":"Thief","environment":"*","entrypoints":{"main":["thief.Thief"]}}' > $D/o/fabric.mod.json
(cd $D/o && python3 -m zipfile -c "$1" fabric.mod.json thief)
