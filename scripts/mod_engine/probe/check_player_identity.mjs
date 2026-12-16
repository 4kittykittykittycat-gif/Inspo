// Isolate the two public values on a player allocated without a game session.
// Both field dispatch (as used by @Shadow) and method dispatch use the staged
// engine. A separate survival test checks real save and load behavior.
import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";

const {values:{site}}=parseArgs({options:{site:{type:"string"}}});
if (!site) throw Error("Pass --site STAGED_SITE");
const player="net/minecraft/world/entity/player/Player";
const profile="Lcom/mojang/authlib/GameProfile;";
for (const side of ["server","client"]) {
    const r=await loadEngine(site,{side});
    assert.equal(r._engine.own(player,"getGameProfile()"+profile),null);
    assert.equal(r._engine.own("net/minecraft/client/Minecraft","getUser()Lnet/minecraft/client/User;"),null);
    const players=new Map(),invoke=r.invokeVirtual;
    r.invokeVirtual=function(self,name,desc,args) {
        const sample=players.get(self);
        if (sample && name==="getUUID" && desc==="()Ljava/util/UUID;") return sample.id;
        if (sample && name==="getPlainTextName" && desc==="()Ljava/lang/String;") return sample.name;
        return invoke.call(this,self,name,desc,args);
    };
    try {
        const field=p=>r.getField(p,player,"gameProfile",profile);
        const getter=p=>r.invokeVirtual(p,"getGameProfile","()"+profile,[]);
        const profiles=new Set();
        for (const [first,second] of [[field,getter],[getter,field]]) {
            const p=r.newInstance(player),id=r.newInstance("java/util/UUID"),name="Sample"+players.size;
            r.invokeSpecial(id,"java/util/UUID","<init>","(JJ)V",[4n,BigInt(players.size+1)]);
            players.set(p,{name,id});
            const value=first(p);
            assert.ok(value,side+" player identity missing");
            assert.ok(value===second(p) && value===field(p));
            assert.ok(!profiles.has(value));
            profiles.add(value);
            assert.ok(r.invokeVirtual(value,"id","()Ljava/util/UUID;",[])===id);
            assert.equal(r.invokeVirtual(value,"name","()Ljava/lang/String;",[]),name);
            assert.ok(r.invokeVirtual(value,"properties","()Lcom/mojang/authlib/properties/PropertyMap;",[])===
                r.getStatic("com/mojang/authlib/properties/PropertyMap","EMPTY","Lcom/mojang/authlib/properties/PropertyMap;"));
        }
        console.log(side+" public identities agree. Account methods remain unavailable.");
    } finally { r.invokeVirtual=invoke; }
}
