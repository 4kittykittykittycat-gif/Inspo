import {blockData} from "./face_storage.mjs";
import {preparePlatform} from "./menus.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {reopenWorld} from "./storage.mjs";
import {placementProbe} from "./travel.mjs";
import {aim,aimAtShape,selectInput,waitForClient} from "./workbench.mjs";

const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const slot=s=>Number.isInteger(s) && s>=0 && s<256;
export function readStations(list) {
    if (!Array.isArray(list) || !list.length || list.length>4) throw Error("Expected 1 to 4 stations");
    return list.map(({block,item:source=block,screen,inputs,result,...rest})=>{
        if (!id(block) || !id(source) || typeof screen!=="string" || !/^[\w$]+$/.test(screen) ||
                !Array.isArray(inputs) || !inputs.length || inputs.length>5 || Object.keys(rest).length)
            throw Error("Invalid station");
        const seen=new Map();
        const stacks=inputs.map(({index,item,count=1,damage=0,...extra})=>{
            if (!slot(index) || !id(item) || !Number.isInteger(count) || count<1 || count>64 ||
                    !Number.isInteger(damage) || damage<0 || damage>65535 ||
                    (damage && count!==1) || Object.keys(extra).length) throw Error("Invalid station input");
            const previous=seen.get(index);
            if (previous && (previous.item!==item || damage || previous.damage)) throw Error("Conflicting inputs");
            const stack={index,item,count,damage};
            seen.set(index,stack);
            return stack;
        });
        const station={block,screen,inputs:stacks};
        if (source!==block) station.item=source;
        if (result===undefined) return station;
        const {index,item,count=1,repair=false,...extra}=result;
        if (!slot(index) || seen.has(index) || !id(item) || !Number.isInteger(count) || count<1 ||
                count>64 || typeof repair!=="boolean" || Object.keys(extra).length ||
                (repair && !stacks.some(s=>s.item===item && s.damage))) throw Error("Invalid station result");
        return {...station,result:{index,item,count,repair}};
    });
}

// Runs in the page. A slot number alone is ambiguous, as the input,
// result and player inventory can all start at container slot zero.
export function stationContents(menu,inputs,output,withdrawn=false) {
    if (!menu || menu.carried) return null;
    const occupied=menu.slots.filter(s=>!s.player && s.stack);
    // Before loading and after taking the result there is no repair preview.
    if (withdrawn) return occupied.length ? null : [];
    const target=new Map();
    for (const {index,item,count,damage} of inputs) {
        const old=target.get(index);
        target.set(index,{id:item,count:count+(old?.count||0),damage});
    }
    if (output) {
        const {index,item,count,repair}=output;
        const actual=menu.slots.find(s=>!s.player && s.index===index)?.stack;
        if (repair && !(Number.isInteger(actual?.damage) && actual.damage>=0 &&
                actual.damage<inputs.find(s=>s.item===item && s.damage).damage))
            return null;
        target.set(index,{id:item,count,damage:actual?.damage});
    }
    if (occupied.length!==target.size) return null;
    for (const [index,expected] of target) {
        const current=occupied.find(s=>s.index===index)?.stack;
        if (!current || current.id!==expected.id || current.count!==expected.count ||
                current.damage!==expected.damage) return null;
    }
    return occupied.map(({index,stack})=>({index,...stack}));
}

export function stationMove(menu,input,hotbar,withdraw=false) {
    if (menu.carried) throw Error("Occupied cursor before station transfer");
    const player=menu.slots.find(s=>s.player && s.slot===hotbar);
    const station=menu.slots.find(s=>!s.player && s.index===input.index);
    if (!player || !station) throw Error("Missing station or inventory slot");
    const from=withdraw ? station : player;
    const to=withdraw ? player : station;
    if (from.stack?.id!==input.item || from.stack.count<input.count ||
            (!withdraw && from.stack.count!==input.count) ||
            (to.stack && (withdraw || to.stack.id!==input.item)))
        throw Error("Unexpected stack before station transfer");
    return {from,to};
}

export function stationInWorld(data,inputs) {
    // Save the raw server reply too. A custom container can encode item
    // counts separately, so check quantities in the reloaded menu.
    return typeof data==="string" && inputs.every(s=>data.includes(JSON.stringify(s.item)));
}

// Place four stations around a common position. Only giving inputs and
// preparing the floor use commands. The player clicks to place each block,
// opens it with an empty hand and moves every stack through the real menu.
export async function runStations(driver,cases,report) {
    const {ask,chat,click,count,ev,inWorld,key,press,screen,shot,sleep,waitEv,worldMs}=driver;
    const entries=report.entries=[];
    const slots="("+screenProbe+")('station')";
    const contents=(s,empty=false)=>waitEv("("+stationContents+")("+slots+","+
        JSON.stringify(s.inputs)+","+(JSON.stringify(s.result)||"null")+","+empty+")",
        30000,"station slots for "+s.block);
    const total=item=>count("entity @s container.* "+item);
    const close=async()=>{
        await key("Escape","Escape",27);
        await waitEv(inWorld,30000,"closing station");
    };
    await preparePlatform(driver,report);
    const [x,y,z]=report.platform;
    const directions=[[0,1,0],[-1,0,90],[0,-1,180],[1,0,-90]];
    await chat("/experience add @s 30 levels");
    if (!await ask("entity @s[level=30..,gamemode=survival]")) throw Error("Missing survival levels");
    const block=s=>ask("block "+s.at.join(" ")+" "+s.block);
    const open=async s=>{
        await key("9","Digit9",57);
        await waitEv("EaglerMods.getState().player.selectedHotbarSlot===8",20000,"empty hand");
        if (await ask("items entity @s weapon.mainhand *")) throw Error("Station hand occupied");
        if (!await block(s)) throw Error("Missing station "+s.block);
        const hit=await aimAtShape(driver,report.platform,s.at);
        await press("right",110);
        await waitEv("!!"+screen,30000,"opening "+s.block);
        await sleep(650);
        const info=await ev("("+screenProbe+")('summary')");
        if (info?.name!==s.screen) throw Error("Unexpected "+s.block+" screen "+info?.name);
        return {info,hit};
    };
    const move=async(input,playerSlot,withdraw)=>{
        const {from,to}=stationMove(await ev(slots),input,playerSlot,withdraw);
        await click(...from.point,from.index);
        await waitEv("((s)=>s?.id==="+JSON.stringify(input.item)+"&&s.count==="+input.count+
            ")(("+slots+").carried)",20000,"station pickup "+input.item);
        await click(...to.point,to.index);
        // Check both ends, including the player slot, before the next click.
        await waitEv("((m)=>{const p=m.slots.find(s=>s.player&&s.slot==="+playerSlot+");return p&&!m.carried&&"+
            (withdraw?"p.stack?.id==="+JSON.stringify(input.item)+"&&p.stack.count==="+input.count:"!p.stack")+
            ";})("+slots+")",20000,"player stack after transfer");
    };
    const stored=async s=>{
        const data=await blockData(driver,s.at);
        if (!stationInWorld(data,s.inputs)) throw Error("Missing station data for "+s.block);
        for (const id of new Set(s.inputs.map(input=>input.item)))
            if (await total(id)) throw Error("Inputs still in inventory after closing "+s.block);
        return data;
    };
    for (const [i,spec] of cases.entries()) {
        const [dx,dz,yaw]=directions[i];
        const s={...spec,at:[x+dx,y,z+dz]};
        entries.push(s);
        const prefix="station-"+(i+1);
        const item=s.item??s.block;
        await selectInput(driver,item);
        if (await total(item)!==1 || await block(s)) throw Error("Unexpected station setup");
        s.floor=await aim(driver,report.platform,yaw,60,[x+dx,y-1,z+dz]);
        if (s.floor.face!=="UP") throw Error("Missed station floor");
        await press("right",120);
        if (!await block(s) || await total(item)!==0) throw Error("Failed to place "+s.block);
        await waitForClient(s.at,s.block,waitEv);
        s.mesh=await waitEv("((hit)=>hit.layers && hit)(("+placementProbe+")("+s.at.join(",")+"))",
            worldMs,"render section for "+s.block);
        for (const [j,{item,count,damage}] of s.inputs.entries()) {
            const component=damage?"[minecraft:damage="+damage+"]":"";
            await chat("/item replace entity @s hotbar."+(j+1)+" with "+item+component+" "+count);
            if (!await ask("items entity @s hotbar."+(j+1)+" "+item+component)) throw Error("No input "+item);
        }
        s.open=await open(s);
        await contents(s,true);
        for (const [j,input] of s.inputs.entries()) await move(input,j+1,false);
        s.loaded=await contents(s);
        await shot(prefix+"-loaded");
        await close();
        s.stored=await stored(s);
        await shot(prefix+"-closed");
    }
    await reopenWorld(driver,report);
    if (!await ask("entity @s[gamemode=survival]")) throw Error("Expected survival on rejoin");
    // Read every block before withdrawing anything into the player inventory.
    for (const s of entries) s.persisted=await stored(s);
    for (const [i,s] of entries.entries()) {
        const prefix="station-"+(i+1);
        s.reopen=await open(s);
        s.restored=await contents(s);
        if (JSON.stringify(s.loaded)!==JSON.stringify(s.restored)) throw Error("Changed contents in "+s.block);
        await shot(prefix+"-restored");
        const output=s.result?[s.result]:s.inputs;
        // Keep each result in a distinct slot and check it on the server.
        const destinations=[];
        for (const stack of output) {
            const menu=await ev(slots);
            const dest=menu.slots.find(slot=>slot.player && slot.slot>=9 && slot.slot<36 && !slot.stack);
            if (!dest) throw Error("No free slot to withdraw "+stack.item);
            await move(stack,dest.slot,true);
            destinations.push({slot:dest.slot,stack});
        }
        await contents(s,true);
        await shot(prefix+"-taken");
        await close();
        s.received=[];
        for (const {slot,stack} of destinations) {
            const damage=stack.repair?s.restored.find(entry=>entry.index===stack.index).damage:undefined;
            const component=stack.repair?"[minecraft:damage="+damage+"]":"";
            const amount=await count("entity @s inventory."+(slot-9)+" "+stack.item+component);
            if (amount!==stack.count) throw Error("Wrong server result for "+stack.item);
            s.received.push({item:stack.item,amount,slot,damage});
        }
        s.empty=await blockData(driver,s.at);
        if (s.inputs.some(input=>stationInWorld(s.empty,[input]))) throw Error("Station retained an input");
    }
}
