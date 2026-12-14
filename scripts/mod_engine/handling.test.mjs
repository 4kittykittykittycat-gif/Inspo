import assert from "node:assert/strict";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {readHandling,playerView,seated,confirmContents} from "./handling.mjs";

const vehicle="test:seat",point=[4,220,-3],uuid="9d8e689f-fad7-4743-a740-7215685e0284";
const seat={block:"test:slab",vehicle};
const move={block:"test:box",item:"test:token",count:7};

test("a seat or a filled container must have an unambiguous setup",()=>{
    assert.deepEqual(readHandling([seat,move]),[seat,move]);
    for (const change of [{count:0},{count:65},{count:.5},{item:move.block},{item:"bad id"},{vehicle},{x:12}])
        assert.throws(()=>readHandling([{...move,...change}]));
    for (const input of [[],null,[{block:"test:block"}],[{...seat,vehicle:"bad"}],[{...seat,count:1}]])
        assert.throws(()=>readHandling(input));
});

test("a mount must have the requested type, real UUID and centered pose at the seat",()=>{
    const mount={uuid,id:vehicle,at:[4.5,219.7,-2.5]};
    assert.ok(seated(mount,vehicle,point));
    for (const change of [{uuid:"@e"},{id:"test:other"},{at:[4.5,218,-2.5]},{at:[4,220,-3]},{at:[4.5,NaN,-2.5]}])
        assert.ok(!seated({...mount,...change},vehicle,point));
});

test("the serialized view reads the actual camera and vehicle without mutating the player",()=>{
    const game={options:{getCameraType:{name:"FIRST_PERSON"}},player:{getVehicle:null}};
    const r={invokeStatic:(c,k,d,a)=>k==="getInstance"?game:{toString:a[0]},
        invokeVirtual:(obj,k)=>obj[k],getField:(obj,c,k)=>obj[k]};
    const read=()=>JSON.parse(JSON.stringify(runInNewContext("("+playerView+")(r)",{r})));
    assert.deepEqual(read(),{view:"FIRST_PERSON"});
    game.player.getVehicle={getType:vehicle,getStringUUID:uuid,getX:4.5,getY:220,getZ:-2.5};
    assert.ok(seated(read(),vehicle,point));
});

test("a stack in a different slot, extra copies or loss on either side fail",async()=>{
    const run=amounts=>{
        const log=[];
        const driver={
            waitEv:async e=>assert.match(e,/test:box/),
            ask:async c=>["block 4 220 -3 test:box","entity @s[gamemode=survival]"].includes(c),
            count:async c=>amounts[["block 4 220 -3 container.0 test:token","block 4 220 -3 container.* test:token",
                "entity @s container.* test:token"].indexOf(c)],
            log,chat:async()=>log.push("[CHAT] Block has the following block data: {Items:[]}"),waitLog:async()=>0
        };
        return confirmContents(driver,point,move);
    };
    assert.equal((await run([7,7,0])).slot,7);
    for (const amounts of [[0,7,0],[7,14,0],[7,7,1],[0,0,0]])
        await assert.rejects(run(amounts),/contents/);
});
