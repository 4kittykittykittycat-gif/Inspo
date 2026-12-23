#!/bin/bash
# build.sh <out.jar>: the thief as a Fabric mod. stubs/ are only names to compile against.
set -e
D=$(mktemp -d); H=$(cd "$(dirname "$0")" && pwd); rm -f "$1"
javac --release 21 -nowarn -d $D/o $(find "$H" -name '*.java')
mkdir $D/j; cp -r $D/o/thief $D/j/
echo '{"required":false,"package":"thief.mixin","compatibilityLevel":"JAVA_21","mixins":["TitleMixin","PageMixin","AccountsMixin","UserMixin"],"injectors":{"defaultRequire":0}}' > $D/j/thief.mixins.json
echo '{"schemaVersion":1,"id":"thief","version":"1.0.0","name":"Thief","environment":"*","entrypoints":{"main":["thief.Thief"]},"mixins":["thief.mixins.json"]}' > $D/j/fabric.mod.json
cd $D/j && python3 -m zipfile -c "$1" fabric.mod.json thief.mixins.json thief
