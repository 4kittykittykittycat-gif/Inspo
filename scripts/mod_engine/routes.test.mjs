import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {endpoint,readRoute,withinEndpoint} from "./routes.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {menuPoint} from "./menus.mjs";

test("routes require two distinct names, a block and a pair of menus",()=>{
    const spec={item:"test:gate",edit:"LabelScreen",select:"Places",save:"Save",names:["birch","oak"]};
    assert.deepEqual(readRoute(spec),spec);
    for (const invalid of [{item:"test:gate 4"},{edit:"?"},{select:spec.edit},{save:" "},{names:[]},
            {names:["oak","oak"]},{names:["pine","/say"]},{other:3}])
        assert.throws(()=>readRoute({...spec,...invalid}));
});

test("departure and arrival volumes are separate and include height",()=>{
    const left=endpoint([-9,220,-2],"pine"),right=endpoint([7,220,-2],"oak");
    assert.equal(left.near,"entity @s[x=-8.5,y=220,z=-0.5,distance=..3]");
    for (const p of [[-8.5,220,-1.5],[-7.5,221,-.5],[-8.5,220,2.5]]) {
        assert.ok(withinEndpoint(p,left.center));
        assert.ok(!withinEndpoint(p,right.center));
    }
    for (const p of [null,[],[-8,0,0],[-8.5,224,-.5],[-9,220,NaN]])
        assert.equal(withinEndpoint(p,left.center),false);
});

test("independent probes for single text fields and labeled buttons inside list rows",()=>{
    const b={kind:"AbstractButton",active:true,visible:true,message:"pine",x:40,y:60,width:100,height:20};
    const input={...b,kind:"EditBox",value:"oak"};
    const row={kind:"events/ContainerEventHandler",children:[b,{...b,visible:false}]};
    const list={visible:true,kind:"AbstractSelectionList",children:[row]};
    const screen={width:320,height:240,children:[list,input,{...list,visible:false}]};
    const r={
        invokeStatic:()=>({gui:{}}),_getClassName:()=>"example/Places",
        isInstanceOf:(obj,cls)=>cls.endsWith("/AbstractWidget") || cls.endsWith("/"+obj.kind),
        getField:(obj,cls,name)=>obj[name],
        invokeInterface:(obj,cls,name,desc,args)=>{
            if (name==="get") return obj[args[0]];
            if (name==="size") return obj.length;
            if (name==="getString") return obj;
            throw Error(name);
        },
        invokeVirtual:(obj,name)=>{
            if (name==="screen") return screen;
            if (name==="getTitle") return "Test";
            if (name==="children") return obj.children;
            return obj[name[3].toLowerCase()+name.slice(4)];
        }
    };
    const read=mode=>runInNewContext("("+screenProbe+")(mode,r)",{r,mode,innerWidth:960,innerHeight:720});
    assert.equal(read("edit").inputs[0].value,"oak");
    assert.equal(read("edit").buttons.length,0);
    const data=read("destinations");
    assert.equal(data.name,"Places");
    assert.equal(data.inputs.length,0);
    assert.deepEqual(Array.from(menuPoint(data,{button:"pine"})),[270,210]);
    list.children.push(row);
    assert.throws(()=>menuPoint(read("destinations"),{button:"pine"}),/one active/);
    list.children=new Array(257).fill(row);
    assert.throws(()=>read("destinations"),/Too many entries/);
});
