import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {mountTerminal,readTerminal,terminalCell,reserveControl,hasReserveFlag} from "./terminal.mjs";

test("mounting checks the connector under the crosshair while sneaking",async()=>{
    let sneaking=false,pressed=0,face="UP";
    const driver={
        ev:async()=>true,
        chord:async(keys,action)=>{
            assert.deepEqual(keys,["Shift"]);
            sneaking=true;
            try { await action(); } finally { sneaking=false; }
        },
        waitEv:async expression=>{
            assert.ok(expression.includes("3,10,5"));
            return {face:sneaking?face:"NORTH"};
        },
        press:async button=>{ assert.ok(sneaking); assert.equal(button,"right"); pressed++; }
    };
    const result={platform:[3,10,3],link:[3,10,5]};
    await assert.rejects(mountTerminal(driver,result),/Missed connector/);
    assert.equal(pressed,0);
    face="NORTH";
    await mountTerminal(driver,result);
    assert.equal(result.mount.face,"NORTH");
    assert.equal(pressed,1);
    assert.equal(sneaking,false);
});

test("terminal cases name a distinct connector and a single unambiguous virtual slot",()=>{
    const spec={block:"example:screen",connector:"example:link",screen:"TerminalScreen",cell:[16,26]};
    assert.deepEqual(readTerminal(spec),spec);
    for(const diff of [{block:"x y"},{connector:spec.block},{cell:[-2,5]},{cell:["16",26]},
        {screen:""},{extra:"no"},{cell:[1.5,2]}]) {
        assert.throws(()=>readTerminal({...spec,...diff}));
    }
});

test("terminal cells use the actual menu origin and independent viewport scales",()=>{
    const menu={width:340,height:254,area:{x:71,y:21,w:194,h:202,scale:[3.02,2.99]}};
    assert.deepEqual(terminalCell(menu,[16,26]),[263,141]);
    assert.throws(()=>terminalCell(menu,[194,5]));
    assert.throws(()=>terminalCell(menu,[18,202]));
    assert.throws(()=>terminalCell({...menu,width:80},[16,26]));
    assert.throws(()=>terminalCell({...menu,carried:{}},[16,26]));
});

test("reserve checks require a real, unambiguous server flag",()=>{
    const flag="keep_last";
    for (const value of ["1b","true"]) assert.ok(hasReserveFlag('{other:1b,a:{"keep_last": '+value+'}}',flag));
    for (const data of ["{}","{keep_last:0b}","{skip:true}","{keep_last:false}","{not_keep_last:1b}"])
        assert.equal(hasReserveFlag(data,flag),false);
    for (const data of [null,"{keep_last:1}","{keep_last:1b,x:{keep_last:1b}}"])
        assert.throws(()=>hasReserveFlag(data,flag));
    const spec=JSON.parse(readFileSync(new URL("cases/reserve.json",import.meta.url)));
    assert.equal(readTerminal(spec),spec);
    for (const diff of [{item:"tool"},{screen:0},{field:".*"},{button:[1.5,5]},{button:[1]},{extra:true}])
        assert.throws(()=>readTerminal({...spec,reserve:{...spec.reserve,...diff}}));
});

test("a side control needs a visible, uniquely active button even outside the slot grid",()=>{
    const menu={width:342,height:256,area:{x:83,y:45,w:176,h:166,scale:[2.99,3]}};
    const point=[-9,104];
    const toggle={active:true,point:[220,444]};
    const other={active:true,point:[220,390]};
    assert.equal(reserveControl(menu,{buttons:[other,toggle]},point),toggle);
    for (const buttons of [[other],[toggle,toggle],[{...toggle,active:false}]])
        assert.throws(()=>reserveControl(menu,{buttons},point));
    assert.throws(()=>reserveControl({...menu,carried:{}},{buttons:[toggle]},point));
    assert.throws(()=>reserveControl(menu,{buttons:[toggle]},[-84,104]));
});
