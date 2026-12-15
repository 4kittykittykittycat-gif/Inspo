import {preparePlatform,selectedComponents} from "./menus.mjs";
import {inputSlot,waitSlotClick} from "./inventory_moves.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {aim,selectInput,waitForClient} from "./workbench.mjs";
import {clientBlocks} from "./template_evidence.mjs";
import {placementProbe} from "./travel.mjs";

const air="minecraft:air",stone="minecraft:stone",wood="minecraft:oak_planks";
export function readTools(data) {
    if (!Array.isArray(data) || !data.length) throw Error("Expected crafted area tools");
    return data.map(test=>{
        if (!test || !["mine","extend"].includes(test.action) || typeof test.item!=="string" ||
                !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(test.item) ||
                Object.keys(test).some(k=>!["action","item","cycle"].includes(k)))
            throw Error("Invalid tool test");
        if ("cycle" in test) {
            const c=test.cycle;
            if (!c || Object.keys(c).length!==3 || typeof c.key!=="string" || !/^[a-z]$/.test(c.key) ||
                    typeof c.field!=="string" || !/^[a-z0-9_]+$/.test(c.field) ||
                    !Number.isInteger(c.steps) || c.steps<1 || c.steps>12)
                throw Error("Expected a key, integer data field and step count");
        }
        return {...test,crafted:true};
    });
}

// Install the observer *before* dispatch. On a busy renderer a protocol
// round trip after keydown can miss the first tick and turn a tap into a
// long press. Ignore unrelated input and ticks that precede the real event.
export function armTickPress(code) {
    if (globalThis.__webcraftTickPress) throw Error("Overlapping key press");
    const trace={code,ticks:0,down:null,up:null,first:null,last:null};
    let signal,done=false;
    const ready=new Promise(resolve=>{ signal=resolve; });
    function start(e) {
        if (e.isTrusted && e.code===code && !e.repeat && trace.down===null) trace.down=performance.now();
    }
    function end(e) {
        if (e.isTrusted && e.code===code && trace.down!==null && trace.up===null) trace.up=performance.now();
    }
    const off=EaglerMods.onTick((_,tick)=>{
        if (trace.down===null || trace.up!==null) return;
        trace.ticks++;
        trace.last=tick;
        if (trace.ticks===1) {
            trace.first=tick;
            signal(true);
        }
    });
    function finish() {
        if (!done) {
            done=true;
            clearTimeout(timer);
            removeEventListener("keydown",start,true);
            removeEventListener("keyup",end,true);
            off();
            signal(false);
        }
        delete globalThis.__webcraftTickPress;
        return trace;
    }
    addEventListener("keydown",start,true);
    addEventListener("keyup",end,true);
    const timer=setTimeout(finish,6500);
    globalThis.__webcraftTickPress={ready,finish};
    return true;
}

export function observedTap(trace,code) {
    return !!trace && trace.code===code && Number.isFinite(trace.down) && Number.isFinite(trace.up) &&
        trace.up>=trace.down && Number.isInteger(trace.ticks) && trace.ticks>0 &&
        Number.isInteger(trace.first) && Number.isInteger(trace.last) && trace.last>=trace.first;
}

export function toolMode(field,index) {
    return new RegExp("(?:^|[,{])\\s*"+field+":\\s*"+index+"(?=[,}])");
}

export async function selectMode({chord,ev,waitEv,ask,sleep},entry) {
    const {key:letter,field,steps}=entry.cycle;
    const code=letter.toUpperCase();
    const custom="minecraft:custom_data";
    entry.modes=[];
    entry.presses=[];
    for (let i=1;i<=steps;i++) {
        const physical="Key"+code;
        await ev("("+armTickPress+")("+JSON.stringify(physical)+")");
        let trace;
        try {
            await chord([code],async()=>{
                if (!await ev("globalThis.__webcraftTickPress?.ready",7000))
                    throw Error("No client tick during key press");
            },false);
        } finally {
            trace=await ev("globalThis.__webcraftTickPress?.finish() ?? null");
            entry.presses.push(trace);
        }
        if (!observedTap(trace,physical)) throw Error("Incomplete tool input "+i);
        const matches=toolMode(field,i);
        const stack=await waitEv(`(s=>s?.item===${JSON.stringify(entry.item)} &&
            ${matches}.test(s.components["${custom}"]) && s)((${selectedComponents})(["${custom}"]))`,
            10000,"client tool mode "+i);
        await sleep(350);
        if (!await ask(`items entity @s weapon.mainhand ${entry.item}[${custom}~{${field}:${i}}]`))
            throw Error("Server did not select tool mode "+i);
        entry.modes.push(stack);
    }
}

export function plane([x,y,z],depth) {
    return Array.from({length:9},(_,n)=>[x+n%3-1,y+Math.floor(n/3),z+depth]);
}

export function toolMove(menu,source,item) {
    const from=menu.slots.find(s=>s.player && s.slot===source);
    const dest=menu.slots.find(s=>s.player && s.slot===6);
    if (menu.carried || !Number.isInteger(source) || source<9 || source>=36 ||
            from?.stack?.id!==item || from.stack.count!==1 || !dest || dest.stack)
        throw Error("Missing crafted tool, occupied cursor or hotbar");
    return {from,dest};
}

// Take the actual result from the previously recorded crafting destination.
export async function takeTool(driver,entry) {
    const {chat,ask,click,ev,key,screen,inWorld,waitEv,sleep}=driver;
    const {item,source}=entry;
    if (!await ask("items entity @s inventory."+(source-9)+" "+item)) throw Error("Missing server tool");
    await chat("/item replace entity @s hotbar.6 with "+air);
    if (await ask("items entity @s hotbar.6 *")) throw Error("Occupied tool destination");
    const menu=()=>ev("("+screenProbe+")('slots')");
    await key("e","KeyE",69);
    await waitEv(`/InventoryScreen/.test(${screen} || "")`,30000,"tool inventory");
    await sleep(400);
    const {from,dest}=toolMove(await menu(),source,item);
    await click(...from.point,from.index);
    await waitSlotClick(menu,sleep,from,dest,true);
    await click(...dest.point,dest.index);
    await waitSlotClick(menu,sleep,from,dest,false);
    await key("Escape","Escape",27);
    await waitEv(inWorld,30000,"tool inventory closed");
    if (await ask("items entity @s inventory."+(source-9)+" *")) throw Error("Tool source still occupied");
    await key("7","Digit7",55);
    await waitEv(`EaglerMods.getState().player.mainHand===${JSON.stringify(item)}`,20000,"holding crafted tool");
    if (!await ask("items entity @s weapon.mainhand "+item)) throw Error("Missing equipped tool");
}

export function planeAgrees(blocks,expected,replies) {
    return [blocks,expected,replies].every(a=>Array.isArray(a) && a.length===9) &&
        expected.every((id,n)=>blocks[n]===id && /\[CHAT\] Test passed$/.test(replies[n]));
}

export async function checkPlane({waitEv,ev,query},cells,expected,record,states=expected) {
    if (states!==expected) {
        if (states.length!==9 || !states.every((s,i)=>s===expected[i] ||
                s.startsWith(expected[i]+"[") && s.endsWith("]"))) throw Error("Mismatched block properties");
        record.states=states;
    }
    const sample=JSON.stringify(cells.map(at=>({at})));
    const ids=`(${clientBlocks})(${sample})`;
    const matches=`(v=>v.length===9 && v.every((id,i)=>id===${JSON.stringify(expected)}[i]) && v)(${ids})`;
    record.expected=expected;
    try {
        record.blocks=await waitEv(matches,30000,"nine matching blocks on client");
    } catch (e) {
        // A client timeout is a failure even if the world catches up
        // during diagnostics. Capture both sides to localize the fault.
        if (!/timeout waiting for nine matching blocks on client/.test(e.message)) throw e;
        record.clientTimeout=e.message;
        record.blocks=await ev(ids);
    }
    const start=Date.now();
    record.replies=await query(cells.map((at,i)=>"block "+at.join(" ")+" "+states[i]));
    record.queryMs=Date.now()-start;
    if (record.clientTimeout || !planeAgrees(record.blocks,expected,record.replies))
        throw Error(record.clientTimeout || "Area tools disagree with server");
}

// A single input faces the center of a vertical 3x3 wall. A pickaxe control
// distinguishes ordinary mining from an area effect. The building check
// also requires the original wall and the exact survival inventory charge.
export async function useTools(driver,cases,recipes,report) {
    const {chat,ask,count,waitEv,key,press,shot,sleep,worldMs}=driver;
    await preparePlatform(driver,report);
    const wall=report.wall=plane(report.platform,3),front=report.front=plane(report.platform,2);
    const full=id=>Array(9).fill(id);
    const rows=report.results=[];
    const tests=cases.some(t=>t.action==="mine") ? [{action:"control",item:"minecraft:diamond_pickaxe"},...cases] : cases;
    for (const test of tests) {
        const entry={...test};
        rows.push(entry);
        const extending=test.action==="extend", material=extending ? wood : stone;
        const prefix="tool-"+rows.length;
        await chat("/fill "+front[0].join(" ")+" "+wall[8].join(" ")+" "+air);
        await chat("/fill "+wall[0].join(" ")+" "+wall[8].join(" ")+" "+material);
        if (!await ask("entity @s[gamemode=survival]",worldMs)) throw Error("Expected survival");
        await checkPlane(driver,wall,full(material),entry.wallBefore={});
        await checkPlane(driver,front,full(air),entry.frontBefore={});
        const stock=()=>count("entity @s container.* "+wood);
        if (extending) {
            await chat("/item replace entity @s hotbar.4 with "+wood+" 12");
            entry.before=await stock();
            if (entry.before!==12) throw Error("Unexpected material stock");
        }
        if (test.crafted) {
            entry.source=inputSlot(test,recipes);
            await takeTool(driver,entry);
        } else {
            await selectInput(driver,test.item);
        }
        entry.hit=await aim(driver,report.platform,0,0,wall[4]);
        if (entry.hit.face!=="NORTH") throw Error("Wrong face for area test");
        if (entry.cycle) await selectMode(driver,entry);
        await waitEv(`(${placementProbe})(${wall[4].join(",")}).layers`,30000,"rendered section for wall");
        await sleep(900);
        await shot(prefix+"-before");
        if (extending) {
            await press("right",0);
            await checkPlane(driver,front,full(material),entry.frontAfter={});
            entry.after=await stock();
            if (entry.after!==entry.before-9) throw Error("Expected nine building materials consumed");
            await checkPlane(driver,wall,full(material),entry.wallAfter={});
        } else {
            await press("left",()=>waitForClient(wall[4],air,waitEv,15000));
            const expected=full(test.crafted?air:material);
            expected[4]=air;
            await checkPlane(driver,wall,expected,entry.wallAfter={});
        }
        if (!await ask("items entity @s weapon.mainhand "+test.item)) throw Error("Tool lost after use");
        await sleep(900);
        await shot(prefix+"-after");
        await key("1","Digit1",49);
    }
}
