import {preparePlatform} from "./menus.mjs";
import {clientProperty} from "./pairs.mjs";
import {reopenWorld} from "./storage.mjs";
import {aimAtShape,waitForClient} from "./workbench.mjs";

// Only setup is allowed to place a sensor. Command steps use a single
// command with literal arguments. Its effects are checked independently.
export function readSignals(data) {
    const {block,mode={},property="power",query,steps}=data || {};
    const field=s=>typeof s==="string" && /^[a-z0-9_]+$/.test(s);
    const command=s=>typeof s==="string" && s.length<=200 && /^[a-z0-9_:.\-]+(?: [a-z0-9_:.\-]+)*$/.test(s);
    const reply=s=>typeof s==="string" && s.trim() && s.length<=200 && !/[\r\n]/.test(s);
    if (typeof block!=="string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(block) ||
        !mode || typeof mode!=="object" || Array.isArray(mode) || !field(property) ||
        !Object.entries(mode).every(([k,v])=>field(k)&&field(v)&&k!==property) || !command(query) ||
        !Array.isArray(steps) || steps.length<2 || Object.keys(data).some(k=>!["block","mode","property","query","steps"].includes(k)))
        throw Error("Expected a sensor, query and at least two command steps");
    const props=Object.entries(mode).map(([k,v])=>k+"="+v);
    const initial=block+(props.length?"["+props.join(",")+"]":"");
    for (const [i,step] of steps.entries()) {
        const {set,reply:answer,prefix,value,lit,reopen=false}=step || {};
        if (!command(set) || !reply(answer) || !reply(prefix) || !field(value) ||
            typeof lit!=="boolean" || typeof reopen!=="boolean" ||
            Object.keys(step).some(k=>!["set","reply","prefix","value","lit","reopen"].includes(k)) ||
            (i && (steps[i-1].lit===lit || steps[i-1].value===value || steps[i-1].prefix===prefix)))
            throw Error("Expected a changed signal and fresh replies at step "+(i+1));
    }
    return {block,initial,mode,property,query,steps};
}

export async function commandReply({chat,waitLog,log},command,answer,exact) {
    const mark=log.length;
    await chat("/"+command);
    const index=await waitLog(/\[CHAT\] /,30000,"reply to "+command,mark);
    const response=log[index].split("[CHAT] ").slice(1).join("[CHAT] ");
    if (exact ? response!==answer : !response.startsWith(answer))
        throw Error("Unexpected reply to "+command+": "+response);
    return response;
}

export async function checkSignals(driver,spec,result) {
    const {chat,ask,waitEv,sleep,shot}=driver;
    const {block,mode,initial,property,query,steps}=spec;
    await preparePlatform(driver,result);
    const [x,y,z]=result.platform;
    const source=result.source=[x,y,z+2],lamp=result.lamp=[x+1,y,z+2];
    const lampId="minecraft:redstone_lamp";
    const setup=async(at,id,predicate)=>{
        if (!await ask("block "+at.join(" ")+" minecraft:air")) throw Error("Occupied signal test position");
        await chat("/setblock "+at.join(" ")+" "+predicate);
        if (!await ask("block "+at.join(" ")+" "+predicate)) throw Error("Missing "+predicate);
        await waitForClient(at,id,waitEv);
    };
    await setup(source,block,initial);
    await setup(lamp,lampId,lampId);
    const verify=async(at,id,fields)=>{
        await waitForClient(at,id,waitEv);
        const properties=Object.entries(fields);
        const predicate=id+"["+properties.map(([key,v])=>key+"="+v).join(",")+"]";
        // Wait for one client state containing *all* requested properties.
        const view=`(${clientProperty})`;
        const state=await waitEv(properties.map(([key,value])=>
            `(${view}(${JSON.stringify(at)},"${key}","${value}"))`).join("&&"),60000,predicate);
        if (!await ask("block "+at.join(" ")+" "+predicate)) throw Error("Server disagrees on "+predicate);
        return state;
    };
    result.steps=[];
    for (const [i,step] of steps.entries()) {
        const row={};
        result.steps.push(row);
        row.reply=await commandReply(driver,step.set,step.reply,true);
        const observe=async label=>{
            const reading={};
            row[label]=reading;
            reading.reply=await commandReply(driver,query,step.prefix,false);
            reading.state=await verify(source,block,{...mode,[property]:step.value});
            reading.lamp=await verify(lamp,lampId,{lit:step.lit});
            reading.hit=await aimAtShape(driver,result.platform,source);
            await sleep(2000);
            await shot("signal-"+(i+1)+"-"+label);
        };
        await observe("changed");
        if (step.reopen) {
            await reopenWorld(driver,row);
            await observe("restored");
        }
    }
}
