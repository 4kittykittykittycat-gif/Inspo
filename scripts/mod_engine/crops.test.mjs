import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {ageCheck,clientAge,randomTicks,readCrops} from "./crops.mjs";

const plot={soil:"example:earth",seed:"example:seed",block:"example:plant",produce:"example:fruit",mature:4};
test("crop inputs describe independent plots and finite growth targets",()=>{
    assert.deepEqual(readCrops([plot]),[{...plot,fertilizer:"minecraft:bone_meal",reload:false}]);
    for (const diff of [{soil:"example:earth[]"}, {mature:"7"},{mature:-2},{mature:0},{mature:32},
        {seed:"apple"},{block:"air"},{soil:plot.block},{produce:"example:fruit 20"},{fertilizer:plot.seed},
        {reload:"false"},{command:"unexpected"}])
        assert.throws(()=>readCrops([{...plot,...diff}]));
    for (const input of [[],Array(6).fill(plot),null,{},[null]]) assert.throws(()=>readCrops(input));
});

test("growth evidence pairs a server predicate with the actual client age",async()=>{
    const at=[1,2,3];
    const state=name=>({
        invokeStatic:()=>({}),getField:()=>({}),
        invokeVirtual:(_,method)=>method==="toString"?name:{}
    });
    const young=state("Block{example:plant}[age=0]");
    const ripe=state("Block{example:plant}[wet=true,age=4]");
    assert.equal(clientAge(at,young).value,0);
    assert.equal(clientAge(at,ripe).value,4);
    assert.equal(clientAge(at,state("Block{example:plant}[stage=4]")),null);
    const driver={
        ask:async cmd=>cmd==="block 1 2 3 example:plant[age=4]",
        waitEv:async (expr,_,label)=>{
            if (label.startsWith("client block")) return true;
            const run=r=>vm.runInNewContext(expr,{__minecraftEngineSite:{engine:{runtime:r}}});
            assert.equal(run(young),false);
            return run(ripe);
        }
    };
    assert.equal((await ageCheck(driver,at,plot.block,4)).value,4);
    await assert.rejects(ageCheck(driver,at,plot.block,2),/Server did not/);
});

test("only an acknowledged random tick change can control growth",async()=>{
    const log=["[CHAT] Game rule minecraft:random_tick_speed is now set to 0"];
    let reply="";
    const driver={log,worldMs:20,chat:async command=>{
        assert.ok(command.startsWith("/gamerule minecraft:random_tick_speed"));
        log.push(reply);
    },waitLog:async(pattern,ms,what,mark)=>{
        assert.equal(mark,log.length-1);
        if (!pattern.test(log[mark])) throw Error("Missing reply");
        return mark;
    }};
    reply="[CHAT] Game rule random_tick_speed is currently set to 3";
    assert.equal(await randomTicks(driver),3);
    await assert.rejects(randomTicks(driver,0),/Unexpected/);
    reply="[CHAT] Game rule minecraft:random_tick_speed is now set to 0";
    assert.equal(await randomTicks(driver,0),0);
    await assert.rejects(randomTicks(driver,3),/Unexpected/);
    reply="[CHAT] Game rule minecraft:random_tick_speed is now set to 0 or 3";
    await assert.rejects(randomTicks(driver,0),/Missing/);
    await assert.rejects(randomTicks(driver,-1),/Invalid/);
});
