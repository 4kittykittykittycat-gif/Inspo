// Right-click a portable container in the inventory. The item, its cargo,
// cursor, hotbar positions and server components are separate controls.
import {screenProbe} from "./screen_probe.mjs";

const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) && v!=="minecraft:air";
export function readPortable(spec) {
    const {box,item,count,...rest}=spec||{};
    if (!id(box)||!id(item)||box===item||!Number.isInteger(count)||count<2||count>64||Object.keys(rest).length)
        throw Error("Expected separate portable container and cargo stack");
    return {box,item,count};
}

export function portableChecks({box,item,count},packed) {
    const contents=packed?[{slot:0,item:{id:item,count}}]:[];
    return ["entity @s[gamemode=survival]",
        "items entity @s hotbar.4 "+box+"[minecraft:container="+JSON.stringify(contents)+"]",
        "items entity @s container.* "+box,"items entity @s hotbar.5 "+item,"items entity @s container.* "+item];
}
export function portableReplies(lines,spec,packed) {
    return Array.isArray(lines)&&lines.length===5&&Array.from(lines).every((line,i)=>{
        const match=typeof line==="string" && line.match(/\[CHAT\] Test (failed|passed\. Count: (\d+))$/);
        return !!match && (i>=3 && packed ? match[1]==="failed" : match[2]===String(i<3?1:spec.count));
    });
}

// Only read player slots. An open block menu with the same item is not a
// substitute for manipulating the stack directly in the survival inventory.
export function portableView(m) {
    const slot=i=>m.slots.filter(s=>s.player && s.slot===i);
    const boxes=slot(4),sources=slot(5);
    if (boxes.length!==1 || sources.length!==1) throw Error("Missing or ambiguous portable storage slots");
    return {box:boxes[0],source:sources[0],cursor:m.carried};
}
export function portableState(v,spec,stage) {
    const {box,source,cursor}=v||{};
    if (box?.player!==true || box.slot!==4 || source?.player!==true || source.slot!==5 ||
        ![box,source].every(s=>Number.isInteger(s.index)&&s.index>=0) || box.index===source.index ||
        box.stack?.id!==spec.box || box.stack.count!==1 || !Array.isArray(box.stack.contents)) return false;
    const cargo=s=>s?.id===spec.item && s.count===spec.count;
    const inside=box.stack.contents;
    if (stage==="packed") return cursor===null && source.stack===null && inside.length===1 && cargo(inside[0]);
    if (inside.length) return false;
    if (stage==="held") return cargo(cursor) && source.stack===null;
    return stage==="loose" && cursor===null && cargo(source.stack);
}
export function portableEvidence(spec,row) {
    const state=(key,kind)=>portableState(row?.[key],spec,kind);
    return row?.initialScreen==="InventoryScreen" && row.restoredScreen==="InventoryScreen" &&
        state("loose","loose") && state("held","held") && state("packed","packed") &&
        state("restored","packed") && state("withdrawn","held") && state("returned","loose") &&
        portableReplies(row.before,spec,false) && portableReplies(row.after,spec,true) &&
        portableReplies(row.saved,spec,true) && portableReplies(row.final,spec,false);
}

export async function portableTransfer(driver,spec,row,withdraw) {
    const {ask,chat,click,ev,key,query,screen,shot,sleep,waitEv,inWorld}=driver;
    if (!withdraw) {
        if (await ask("items entity @s hotbar.4 *") || await ask("items entity @s hotbar.5 *"))
            throw Error("Occupied portable storage inputs");
        await chat("/item replace entity @s hotbar.4 with "+spec.box);
        await chat("/item replace entity @s hotbar.5 with "+spec.item+" "+spec.count);
    }
    const verify=async (key,packed)=>{
        const lines=row[key]=await query(portableChecks(spec,packed));
        if (!portableReplies(lines,spec,packed)) throw Error("Wrong portable storage contents "+key);
    };
    await verify(withdraw?"saved":"before",withdraw);
    await key("e","KeyE",69);
    await waitEv("("+screen+")==='InventoryScreen'",30000,"portable storage inventory");
    await sleep(300);
    const probe="("+screenProbe+")";
    row[withdraw?"restoredScreen":"initialScreen"]=(await ev(probe+"('summary')")).name;
    const view="("+portableView+")("+probe+"('contents',undefined,"+JSON.stringify(spec.box)+"))";
    const state=async (key,stage)=>{
        try {
            const check="(r=>("+portableState+")(r,"+JSON.stringify(spec)+",'"+stage+"') && r)("+view+")";
            return row[key]=await waitEv(check,20000,"portable storage "+key);
        } catch (e) {
            row.unexpected=await ev(view);
            throw e;
        }
    };
    const tap=(slot,button)=>click(...slot.point,slot.index,button);
    if (withdraw) {
        const before=await state("restored","packed");
        await shot("portable-restored");
        await tap(before.box,"right");
        const held=await state("withdrawn","held");
        await tap(held.source,"left");
        await state("returned","loose");
        await shot("portable-returned");
    } else {
        const before=await state("loose","loose");
        await shot("portable-loose");
        await tap(before.source,"left");
        const held=await state("held","held");
        await tap(held.box,"right");
        await state("packed","packed");
        await shot("portable-packed");
    }
    await key("Escape","Escape",27);
    await waitEv(inWorld,20000,"portable storage closed");
    await verify(withdraw?"final":"after",!withdraw);
}
