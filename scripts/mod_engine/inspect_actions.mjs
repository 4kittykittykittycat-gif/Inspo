// Review aid only. The packet is authoritative, and no observation here
// awards a verdict. Keep failed and incomplete steps in execution order.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual as same,parseArgs} from "node:util";
import {readAttempt} from "./attempts.mjs";
import {digest} from "./batch_plan.mjs";
import {evidencePath,siteSnapshot} from "./evidence.mjs";
import {penComplete,validateAnimal,walkSample} from "./animals.mjs";

const identifier=value=>typeof value==="string" && value.includes(":");
const count=value=>Number.isSafeInteger(value) && value>=0;
const usedOne=cost=>count(cost?.before) && count(cost?.after) && cost.before-cost.after===1;
const steps=(list,observed,action)=>{
    const rows=[];
    for(let i=0;i<Math.max(list?.length||0,observed?.length||0);i++)
        rows.push(action(list?.[i],observed?.[i],i+1));
    return rows;
};

function evidence(shots,name,sequence) {
    const row={sequence,gaps:[],images:[]};
    function need(ok,label) {
        if(!ok) row.gaps.push(label);
    }
    function image(suffix){
        const file=name+"-"+suffix+".jpg";
        if(shots.has(file)) row.images.push(file);
        else row.gaps.push(file);
    }
    return {row,need,image};
}

function recipe(observe,expected,r,i,convert) {
    const {row,need,image}=observe(i);
    const {output,grid,count:n,table,place,pair,toggle,eat}=expected||r;
    row.output=output;
    row.expected=n;
    if (!expected || !r) {
        need(false,expected?"not reached":"unexpected observation");
        return row;
    }
    need(!r.error && identifier(output) && Object.entries(expected).every(([k,v])=>same(v,r[k])),"recipe plan");
    if(r.error) row.error=r.error;
    const slots=[],conditions=[];
    for (const [j,id] of grid.entries()) {
        if(!id) continue;
        slots.push({index:j+1,id,count:1});
        conditions.push("items entity @s "+(table?"inventory."+j:"hotbar."+(j+1))+" "+id);
    }
    const inputs=r.ingredientChecks;
    need(same(inputs?.conditions,conditions) && inputs?.replies?.length===slots.length &&
        inputs.replies.every(reply=>/\[CHAT\] Test passed\. Count: 1$/.test(reply)),"server ingredients");
    need(same(r.ingredients,slots),"grid");
    if (table) need(r.menu?.name==="CraftingScreen","table menu");
    if (convert) {
        need(r.conversion?.expected===convert && r.conversion.server===true,"table conversion");
        image("workbench-converted");
    }
    for (const key of ["preview","received"])
        need(r[key]?.id===output && r[key]?.count===n,key);
    row.inventory=[r.before,r.after];
    need(count(r.before) && count(r.after) && r.after===r.before+n,"crafted quantity");
    image("recipe-"+i);
    image("crafted-"+i);
    if(place) {
        need(r.placed===true && count(r.afterUse) && r.afterUse===r.after-1,"placement and cost");
        row.inventory.push(r.afterUse);
        const at=r.blockHit?.target;
        need(at?.length===3 && at.every(Number.isSafeInteger) &&
            same(r.floorHit?.target,[at[0],at[1]-1,at[2]]) && r.floorHit?.face==="UP","placement target");
        image("built-"+i);
        if(pair) {
            const other=r.neighbor;
            need(other?.at?.length===3 && at?.length===3 && same(other.at,[at[0]+1,at[1],at[2]]) &&
                same(other.hit?.target,other.at) && count(other.remaining) && other.remaining===r.afterUse-1,
                "adjacent placement and cost");
            need(other?.removed===true && same(other.removalHit?.target,other.at),"adjacent removal");
            row.inventory.push(other?.remaining);
            for (const label of ["pair","single"]) image(label+"-"+i);
        }
        if(toggle) {
            need(r.initialState===true && r.changed===true && r.reset===true &&
                same(r.changedHit?.target,at),"both state transitions");
            image("changed-"+i);
        }
        need(r.removed===true && same(r.removalHit?.target,at),"removal");
        image("removed-"+i);
    }
    if(eat) {
        row.food=[r.foodBefore,r.foodAfter];
        row.inventory.push(r.remaining);
        need(count(r.remaining) && r.remaining===r.after-1 && count(r.foodBefore) &&
            count(r.foodAfter) && r.foodAfter>r.foodBefore,"consumption and hunger");
        for (const label of ["hungry","ate"]) image(label+"-"+i);
        if (r.duringUse) image("eating-"+i);
    }
    return row;
}

function animal(observe,expected,r,i,ticking) {
    const {row,need,image}=observe(i);
    row.type=(expected||r).type;
    row.variant=(expected||r).variant?.id;
    if (!expected || !r) {
        need(false,expected?"not reached":"unexpected observation");
        return row;
    }
    // The walk requirement comes from the frozen plan. Older recordings
    // stored the observations under motion without duplicating the option.
    need(Object.entries(expected).every(([k,v])=>
        (k==="walk" && !Object.hasOwn(r,k)) || same(v,r[k])),"animal plan");
    row.uuid=r.first?.uuid;
    row.renderer=r.first?.renderer;
    row.label=r.label;
    need(r.spawn===true && usedOne(r.eggCost) && usedOne(r.tagCost),"egg, spawn and name tag costs");
    need(r.tagTarget?.targeted===true && r.aim?.targeted===true && r.restoredAim?.targeted===true,
        "target before naming and after reload");
    need(r.next?.ticks>=r.first?.ticks+8,"living ticks");
    need(r.label==="Visitor"+i,"name");
    for (const key of ["first","next","aim","tagTarget","named","restored","restoredAim"]) {
        try {
            validateAnimal(r[key],r.first,["named","restored","restoredAim"].includes(key)?r.label:undefined);
            need(r[key].id===expected.type,key+" type");
        } catch (error) { need(false,key+" "+error.message); }
    }
    if (expected.variant)
        need(r.first?.variant===expected.variant.id && r.serverVariant===true,"variant at spawn");
    for(const key of ["beforeSave","afterSave"]) {
        const check=r[key];
        need(check && penComplete(check,expected),key+" pen");
        if (ticking) need(check?.active?.status==="ENTITY_TICKING" && check.active.entities===true &&
            check.active.spectator===false && check.active.clientLoaded===true,key+" ticking");
    }
    const base="animal-"+i;
    for (const suffix of ["","-named","-restored"]) image(base+suffix);
    if (expected.walk) {
        const moved=r.motion?.moved;
        need(r.motion?.server===true && r.named?.position?.length===3 && moved?.position?.length===3 &&
            walkSample(r.named,moved),"server movement and client walk cycle");
        try { validateAnimal(moved,r.first,r.label); }
        catch (error) { need(false,"motion "+error.message); }
        image(base+"-moved");
    }
    return row;
}

export function inspectActions(report,shots) {
    const names=new Set(shots);
    const observe=i=>evidence(names,report.name,i);
    const {check,interactions:actions}=report;
    const table=check.recipes?.findIndex(r=>r.table);
    const recipes=steps(check.recipes,actions?.recipes,(expected,r,i)=>
        recipe(observe,expected,r,i,i===table+1 && check.workbenchConversion));
    const animals=steps(check.entities,actions?.entities?.animals,(expected,r,i)=>
        animal(observe,expected,r,i,check.waitTicking));
    const indexed=new Set();
    for (const row of [...recipes,...animals]) for(const file of row.images) indexed.add(file);
    return {recipes,animals,otherImages:shots.filter(file=>!indexed.has(file))};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
    const {values:{site},positionals}=parseArgs({allowPositionals:true,options:{site:{type:"string"}}});
    if (!site || !positionals.length) throw Error("Pass --site build/site build/pack-PREFIX-NAME [...]");
    const sites=new Map(),snapshot=siteSnapshot(site,sites);
    const bytes=readFileSync(new URL("./corpus-26.3.lock.json",import.meta.url));
    const context={site:snapshot.site,sites,lock:JSON.parse(bytes),corpus:digest(bytes)};
    const read=p=>JSON.parse(readFileSync(evidencePath(p)));
    const results=positionals.map(out=>{
        const attempt=readAttempt(evidencePath(out),context);
        if (!attempt || out!=="build/pack-"+attempt.build) throw Error("Wrong distribution or run directory "+out);
        const report=read(attempt.evidence),obs=read(out+"/observations.json");
        if (!same(obs.interactions,report.interactions)) throw Error("Interaction evidence differs for "+out);
        return {out,attempt,missingResources:obs.missingResources,failures:report.interactions?.failures,
            ...inspectActions(report,obs.shots)};
    });
    console.log(JSON.stringify({site:snapshot.site,results},null,2));
}
