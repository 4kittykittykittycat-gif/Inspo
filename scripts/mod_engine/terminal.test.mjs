import test from "node:test";
import assert from "node:assert/strict";
import {readTerminal,terminalCell} from "./terminal.mjs";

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
