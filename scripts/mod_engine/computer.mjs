import {blockData} from "./face_storage.mjs";
import {clientProperty} from "./pairs.mjs";
import {reopenWorld} from "./storage.mjs";
import {aim,waitForClient} from "./workbench.mjs";

export function readComputer(value) {
    const keys=["screen","owner","terminal","buffer"];
    if (!value || Object.keys(value).length!==keys.length || !keys.every(k=>
            typeof value[k]==="string" && value[k].length<=200 && /^(?:[\w$]+\/)+[\w$]+$/.test(value[k])))
        throw Error("Invalid terminal class names");
    return value;
}

// Read the lines sent to the open client. All changes go through the
// keyboard and the computer's own shell in the game.
export function terminalLines(types,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",gui="net/minecraft/client/gui/";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const view=r.getField(client,mc,"gui","L"+gui+"Gui;");
    const call=(obj,method,desc,args=[])=>r.invokeVirtual(obj,method,desc,args);
    const screen=call(view,"screen","()L"+gui+"screens/Screen;");
    if (!screen || !r.isInstanceOf(screen,types.screen)) return null;
    const terminal=r.getField(screen,types.owner,"terminalData","L"+types.terminal+";");
    if (!terminal) return null;
    const h=call(terminal,"getHeight","()I");
    if (!Number.isInteger(h) || h<2 || h>100) throw Error("Invalid terminal height");
    return Array.from({length:h},(_,i)=>{
        const line=call(terminal,"getLine","(I)L"+types.buffer+";",[i]);
        return String(call(line,"toString","()Ljava/lang/String;")).trimEnd();
    });
}

export const commands=[
    ["label set webcraft",'Computer label set to "webcraft"'],
    ["redstone set top true"],
    ["redstone set top false"],
    ["label get",'Computer label is "webcraft"']
];

export function shellReady(lines,command,reply) {
    if (!Array.isArray(lines) || !lines.length || !lines.every(t=>typeof t==="string")) return false;
    const nonempty=lines.filter(s=>s.length);
    if (!/^>\s*$/.test(nonempty.at(-1))) return false;
    if (!command) return nonempty.some(s=>s.startsWith("CraftOS "));
    const i=nonempty.length-(reply?3:2);
    return nonempty[i]==="> "+command && (!reply || nonempty[i+1]===reply);
}

export function computerId(data) {
    if (typeof data!=="string") return null;
    const ids=[...data.matchAll(/(?:^|[,{ ])"?ComputerId"?\s*:\s*(\d+)(?=[,} ])/g)];
    if (ids.length!==1 || !Number.isSafeInteger(+ids[0][1])) return null;
    return +ids[0][1];
}

const lamp="minecraft:redstone_lamp";
export const phases=["initial","powered","reset","rejoined"];

export function programEvidence(report,at) {
    if (!report || !Array.isArray(at) || !report.disconnected || !report.reopened ||
            !report.world || !shellReady(report.boot)) return false;
    const id=computerId(report.saved?.data);
    if (id===null || computerId(report.loaded?.data)!==id ||
            report.saved.server!==true || report.loaded.server!==true) return false;
    return phases.every((name,i)=>{
        const row=report[name],lit=i===1;
        return row?.lit===lit && row.server===true &&
            row.client==="Block{"+lamp+"}[lit="+lit+"]" &&
            row.hit?.target?.length===3 && row.hit.target.every((v,j)=>v===at[j]) &&
            shellReady(row.lines,...commands[i]);
    });
}

// A world load may take many minutes. These checks start after the player
// has already crafted, placed and opened the block in a ticking world.
export async function waitTerminal(driver,read,report,command,reply) {
    const {waitEv,worldMs,ev,screen}=driver;
    const timeout=Math.min(worldMs,command?30000:120000);
    const expression="((v)=>("+shellReady+")(v,"+JSON.stringify(command)+","+
        JSON.stringify(reply)+") && v)("+read+")";
    try {
        return await waitEv(expression,timeout,"terminal "+(command||"boot"));
    } catch (error) {
        const pending=report.incomplete={command:command||null,timeout};
        try {
            const state=await ev("({screen:("+screen+"),lines:("+read+")})",5000);
            Object.assign(pending,state);
        } catch (diagnostic) {
            pending.readError=String(diagnostic.message || diagnostic);
        }
        throw error;
    }
}

export async function programComputer(driver,types,station,block,report,n) {
    const {key,press,chat,ask,waitEv,sleep,shot,inWorld,typeText}=driver;
    const {test,position}=station,[x,y,z]=test;
    const light=[x,y+1,z],where=light.join(" ");
    const read="("+terminalLines+")("+JSON.stringify(types)+")";
    const lines=(command,reply)=>waitTerminal(driver,read,report,command,reply);
    const data=async entry=>{
        entry.data=await blockData(driver,test);
        const id=computerId(entry.data);
        if (id===null) throw Error("Missing unique computer ID");
        entry.server=await ask("block "+test.join(" ")+" "+block+'{ComputerId:'+id+',Label:"webcraft"}');
        if (!entry.server) throw Error("Missing server computer label");
    };
    if (!await ask("block "+where+" minecraft:air")) throw Error("Occupied lamp position");
    await chat("/setblock "+where+" "+lamp);
    await waitForClient(light,lamp,waitEv);
    for (const [i,name] of phases.entries()) {
        const row=report[name]={lit:i===1};
        if (name==="rejoined") {
            await data(report.saved={});
            await reopenWorld({...driver,shot:s=>shot("computer-"+n+"-"+s)},report);
            await waitForClient(test,block,waitEv);
            await data(report.loaded={});
            if (computerId(report.saved.data)!==computerId(report.loaded.data))
                throw Error("Computer ID changed on rejoin");
        }
        row.hit=await aim(driver,position,0,57,test);
        await press("right",90);
        if (!i) report.boot=await lines();
        else await lines();
        const [command,reply]=commands[i];
        await typeText(command);
        await key("Enter","Enter",13);
        row.lines=await lines(command,reply);
        await sleep(400);
        await shot("computer-"+n+"-"+name+"-screen");
        await key("Escape","Escape",27);
        await waitEv(inWorld,15000,"leave terminal");
        await waitForClient(light,lamp,waitEv);
        row.client=await waitEv("("+clientProperty+")(["+light+"],'lit',"+row.lit+")",30000,"lamp "+name);
        row.server=await ask("block "+where+" "+lamp+"[lit="+row.lit+"]");
        if (!row.server) throw Error("Server lamp disagreement at "+name);
        await aim(driver,position,0,6,light);
        await sleep(750);
        await shot("computer-"+n+"-"+name);
    }
    if (!programEvidence(report,test)) throw Error("Incomplete computer observations");
    await chat("/setblock "+where+" minecraft:air");
    await waitForClient(light,"minecraft:air",waitEv);
}
