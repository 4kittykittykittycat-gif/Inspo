// Index current observations without assigning any target a verdict.
import {profileStages} from "./recording_evidence.mjs";
import {validGridSteps} from "./crafting.mjs";
import {readStatue,statueEvidence,statuePhases} from "./statue.mjs";
import {smithingEvidence} from "./smithing.mjs";
import {galleryEvidence,readGallery} from "./gallery.mjs";
import {readCutting,cuttingEvidence} from "./stonecutting.mjs";
import {readShaping,shapingEvidence} from "./shaping.mjs";
import {readHabitat,habitatEvidence} from "./habitat.mjs";
import {readPasture,passengerEvidence,herdEvidence} from "./pasture.mjs";
import {readWorkshop,workshopEvidence} from "./workshop.mjs";
import {readRecovery,recoveryEvidence} from "./recovery.mjs";
import {drawerReview,terminalReview} from "./storage_evidence.mjs";
import {stationReview} from "./station_evidence.mjs";
import {readStarter,starterEvidence} from "./starter.mjs";
import {marketReview} from "./market_evidence.mjs";
import {merchantName,tradeMatches} from "./market.mjs";
import {exhibitEvidence,exhibitPhases} from "./exhibit.mjs";
import {programEvidence,phases as computerPhases} from "./computer.mjs";
import {isDeepStrictEqual as same} from "node:util";
import {mealEvidence} from "./food.mjs";
import {penComplete,validateAnimal,walkPortrait,walkSample} from "./animals.mjs";
import {aimedAtHalf,slabTrial,pickupRoute} from "./slabs.mjs";
import {saveMembers,saveFloor,saveCrop} from "./shared_save.mjs";
import {confirmInsert,portalPlan,readPortal} from "./portal.mjs";
import {confirmAssignment,firstFreeKey} from "./key_options.mjs";
import {settingEvidence} from "./settings_trial.mjs";
import {physicalKey,readInputs,viewTransition} from "./key_trials.mjs";
import {decayDelay,leafPlot,matchesCut,plot,stages,trees,treeTrial} from "./harvest.mjs";
import {matchesOrbs,orbPhases,orbQueries,orbReplies} from "./orbs.mjs";
import {climbingEvidence} from "./ladder.mjs";
import {atStop,jumpPeak,motionPlan,movementStops,obstacleChecks,stopCondition} from "./movement.mjs";
import {veinTrials,verifyVeinRow} from "./vein.mjs";
import {pairLayout,pairReplies,readPairs} from "./pairs.mjs";
import {inputSlot} from "./inventory_moves.mjs";
import {observedTap,plane,planeAgrees,readTools,toolMode} from "./area_tools.mjs";

const blocksMatch=(obs,ids)=>!obs?.clientTimeout && same(obs?.expected,ids) &&
    planeAgrees(obs.blocks,ids,obs.replies);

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

function recipe(observe,expected,r,i,convert,progress) {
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
    if (progress || r.gridSteps!==undefined || r.beforeReply!==undefined) {
        need(validGridSteps(grid,r.gridSteps,table),"ingredient transfers");
        if (conditions.length<9) {
            const initial=typeof r.beforeReply==="string" &&
                r.beforeReply.match(/\[CHAT\] Test (failed|passed\. Count: ([1-9]\d*))$/);
            need(!!initial && Number(initial[2]||0)===r.before,"initial output count");
        }
    }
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
    if (expected.exhibit) {
        need(exhibitEvidence(r,r.showcase),"display placement, saved equipment and retrieval");
        for (const phase of [...exhibitPhases,"pause","saved","world-list","reopened"]) image("exhibit-"+i+"-"+phase);
    }
    if(place) {
        need(r.placed===true && count(r.afterUse) && r.afterUse===r.after-1,"placement and cost");
        row.inventory.push(r.afterUse);
        const at=r.blockHit?.target;
        need(at?.length===3 && at.every(Number.isSafeInteger) &&
            same(r.floorHit?.target,[at[0],at[1]-1,at[2]]) && r.floorHit?.face==="UP","placement target");
        image("built-"+i);
        if (expected.computer) {
            need(programEvidence(r.program,at),"terminal, redstone and persisted computer");
            for(const phase of computerPhases) {
                image("computer-"+i+"-"+phase+"-screen");
                image("computer-"+i+"-"+phase);
            }
            for(const step of ["saved","world-list","reopened"]) image("computer-"+i+"-"+step);
        }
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

function animal(observe,expected,r,i,ticking,arrivals,portraits,group) {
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
    if (expected.resistance || r.resistance || group?.protected || group?.cleared)
        need(expected.resistance===true && r.resistance===true && group?.protected===true &&
            group.cleared===true,"player resistance setup and cleanup");
    row.uuid=r.first?.uuid;
    row.renderer=r.first?.renderer;
    row.label=r.label;
    need(r.spawn===true && usedOne(r.eggCost) && usedOne(r.tagCost),"egg, spawn and name tag costs");
    need(r.tagTarget?.targeted===true && r.aim?.targeted===true && r.restoredAim?.targeted===true,
        "target before naming and after reload");
    if (arrivals) {
        need(r.namedAim?.targeted===true,"target after naming");
        try {validateAnimal(r.namedAim,r.first,r.label);}
        catch (error) {need(false,"named target "+error.message);}
        const views=(expected.water?r.swimmerViews:r.trackingViews)??[];
        const vector=p=>Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
        const exact=v=>v && v.uuid===r.first?.uuid && vector(v.player) && vector(v.arrived) &&
            Math.hypot(...v.player.map((n,j)=>n-v.arrived[j]))<.06 &&
            Number.isInteger(v.attempts) && v.attempts>=1 && v.attempts<=3 &&
            [6,18].includes(v.frames) && typeof v.targeted==="boolean";
        need(Array.isArray(views) && views.every(exact),"camera arrivals");
        if (expected.water && Array.isArray(views)) {
            const hits=views.filter(v=>v?.targeted);
            const targets=[r.aim,r.tagTarget,r.namedAim,...(expected.walk && portraits?[r.motion?.sight]:[]),r.restoredAim,
                ...(expected.meal?[r.mealTarget]:[])];
            need(hits.length===targets.length && targets.every((target,j)=>
                hits[j].ticks===target?.ticks && vector(hits[j].to) && same(hits[j].to,target?.position)),
                "swimming targets with arrival records");
        }
    }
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
    if (expected.meal || r.meal || r.mealTarget || r.mealUse) {
        need(same(expected.meal,r.meal) && mealEvidence(expected.meal,r.mealUse),"meal exchange and food use");
        need(group?.disconnected===true && group.reopened===true && !!group.world &&
            r.mealTarget?.targeted===true && r.mealTarget.ticks>=r.restoredAim?.ticks,"meal after reloading");
        try {validateAnimal(r.mealTarget,r.restored,r.label);}
        catch (error) {need(false,"meal target "+error.message);}
        for (const prefix of ["filled","hungry","eating","ate"]) image(prefix+"-"+base);
    }
    for (const suffix of ["","-named","-restored"]) image(base+suffix);
    if (expected.walk) {
        const moved=r.motion?.moved;
        need(r.motion?.server===true && r.named?.position?.length===3 && moved?.position?.length===3 &&
            walkSample(r.named,moved),"server movement and client walk cycle");
        try { validateAnimal(moved,r.first,r.label); }
        catch (error) { need(false,"motion "+error.message); }
        if (portraits || r.motion?.sight || r.motion?.after) {
            try {walkPortrait(r);}
            catch (error) {need(false,"motion image "+error.message);}
            need(r.motion?.confirmed===true,"server displacement after photograph");
        }
        image(base+"-moved");
    }
    return row;
}

function slab(observe,expected,r,i) {
    const {row,need,image}=observe(i);
    const {block,tool,upper}=expected||r;
    Object.assign(row,{block,tool,upper});
    if (!expected || !r) {
        need(false,expected?"not reached":"unexpected observation");
        return row;
    }
    const platform=r.platform;
    need(r.block===block && r.tool===tool && r.upper===upper && !r.error,"slab plan");
    if (!Array.isArray(platform) || platform.length!==3 || !platform.every(Number.isSafeInteger)) {
        need(false,"platform");
        return row;
    }
    const trial=slabTrial(platform,upper),[x,y,z]=trial.at;
    const state=(s,type)=>typeof s==="string" && s.startsWith("Block{"+block+"}[") &&
        s.endsWith("]") && s.slice(s.indexOf("[")+1,-1).split(",").includes("type="+type);
    need(same(r.trial,trial) && r.initial==="minecraft:air" && count(r.before) && r.before>=2,"initial state");
    need(r.placements?.length===2,"placement count");
    for (const [j,type] of ["bottom","double"].entries()) {
        const step=r.placements?.[j];
        need(step?.type===type && step.hit?.face==="UP" && same(step.hit.target,[x,y-1+j,z]) &&
            step.total===r.before-1-j && state(step.state,type),type+" placement");
    }
    need(aimedAtHalf(r.hit,trial) && aimedAtHalf(r.finalHit,trial),"selected half");
    need(state(r.remaining,trial.remain) && r.remaining===r.confirmed,"remaining half");
    need(aimedAtHalf(r.last,slabTrial(platform,!upper)) && r.removed==="minecraft:air","second break");
    need(same(r.pickups,[r.before-1,r.before]),"separate slab pickups");
    need(Array.isArray(r.routes) && r.routes.length===2 && r.routes.every((steps,j)=>{
        const points=pickupRoute(trial.at,j===1 ? 0 : upper ? .5 : 1);
        return Array.isArray(steps) && steps.length>0 && steps.length<=points.length &&
            steps.every((s,k)=>same(s?.at,points[k]) && s.total===r.before-2+j+Number(k===steps.length-1));
    }),"survival pickup routes");
    row.inventory=[r.before,r.placements?.[0]?.total,r.placements?.[1]?.total,r.pickups?.[0],r.pickups?.[1]];
    for (const suffix of ["double","single","removed"]) image("slab-"+i+"-"+suffix);
    return row;
}

function shared(observe,check,actions) {
    const {row,need,image}=observe(1);
    const s=actions?.sharedSave;
    let planned=[];
    try {
        planned=saveMembers({faceStorage:check.faceBlock,terminal:check.terminal,market:check.market,
            armor:check.armor?.length,crops:saveCrop(check.crops),
            entities:check.entities?.length,stations:check.stations?.length});
    } catch { need(false,"missing persistence plan"); }
    row.members=planned;
    need(same(check.sharedSave,planned) && same(s?.members,planned),"save participants");
    need(s?.disconnected===true && s.reopened===true && typeof s.world==="string" && s.world.length>0,
        "world reopened");
    const before=s?.prepared,after=s?.confirmed;
    need(Array.isArray(before) && before.length===planned.length &&
        Array.isArray(after) && after.length===planned.length,"complete save boundaries");
    let time=0;
    for (const [i,k] of planned.entries()) {
        const prep=before?.[i],entry=actions?.[k],p=prep?.platform;
        need(prep?.name===k && count(prep.ms) && prep.ms>=time,k+" preparation");
        need(Array.isArray(p) && p.length===3 && p.every(Number.isSafeInteger) &&
            p[1]===saveFloor(i) && same(p,entry?.platform),k+" save platform");
        need(entry?.sharedSave===true && entry.disconnected===true && entry.reopened===true &&
            entry.world===s?.world && !entry.error,k+" restored world");
        if (k==="armor") {
            need(entry?.pieces?.length===check.armor.length &&
                check.armor.every((spec,j)=>entry.pieces[j]?.item===spec.item &&
                    entry.pieces[j]?.slot===spec.slot) && entry.restored===entry.pieces.at(-1)?.armor &&
                entry.restored>entry.initial,"equipped armor on return");
            image("armor-restored");
        }
        if (k==="crops") {
            const j=check.crops.findIndex(plot=>plot.reload),plot=entry?.plots?.[j];
            need(plot?.sharedSave===true && plot.disconnected===true && plot.reopened===true &&
                plot.world===s?.world && plot.block===check.crops[j].block &&
                plot.restored?.value===check.crops[j].mature && plot.after>plot.before && plot.final?.value===0,
                "crop age and harvest on return");
            image("crop-"+(j+1)+"-ripe");
            image("crop-"+(j+1)+"-collected");
        }
        time=prep?.ms;
    }
    row.reloadMs=s?.reloadMs;
    need(count(s?.reloadMs),"reload duration");
    time+=s?.reloadMs;
    for (const [i,k] of [...planned].reverse().entries()) {
        const item=after?.[i];
        need(item?.name===k && count(item.ms) && item.ms>=time,k+" confirmation");
        time=item?.ms;
    }
    for (const name of ["pause","saved","world-list","reopened"]) image("shared-"+name);
    return row;
}

function auditPortal(observe,spec,run) {
    const {row,need,image}=observe(1);
    if (!spec || !run) {
        need(false,spec?"not reached":"unexpected observation");
        return row;
    }
    if (run.error) row.error=run.error;
    if (!Array.isArray(run.platform) || run.platform.length!==3 || !run.platform.every(Number.isSafeInteger)) {
        need(false,"platform");
        return row;
    }
    const {frames,center}=portalPlan(run.platform,readPortal(spec));
    const empty=frames.map(f=>({...f,final:null}));
    const partial=[...frames.slice(0,-1),empty.at(-1)];
    function confirm(sample,positions,key,interior) {
        const chunks=[];
        for (let i=0;i<positions.length;i+=9) {
            const conditions=positions.slice(i,i+9).map(p=>"block "+p.at.join(" ")+" "+(interior || p.final || p.initial));
            chunks.push(conditions);
        }
        need(sample?.server?.length===chunks.length && chunks.every((conditions,j)=>{
            const part=sample.server[j];
            return same(part?.conditions,conditions) && part.replies?.length===conditions.length &&
                part.replies.every(line=>/\[CHAT\] Test passed$/.test(line));
        }),key+" server");
        // clientProperty returns the observed state text including its block ID.
        const expected=positions.map(p=>interior || "Block{"+(p.final ? spec.frame : "minecraft:end_portal_frame")+
            "}[eye="+!!p.final+",facing="+p.facing+"]");
        need(same(sample?.client,expected),key+" client");
    }
    for (const [key,plan] of Object.entries({initial:empty,before:partial,restored:partial,completed:frames}))
        confirm(run[key],plan,key);
    for (const key of ["empty","inactive","closed","portal"])
        confirm(run[key],center,key,key==="portal"?"minecraft:end_portal":"minecraft:air");
    const uses=[...frames.slice(0,-1),{...empty.at(-1),item:frames[0].item},frames.at(-1)];
    need(run.uses?.length===uses.length,"interaction count");
    for (const [j,frame] of uses.entries()) {
        const step=run.uses?.[j],key="use "+(j+1),accept=!!frame.final;
        need(step?.item===frame.item && same(step.at,frame.at) && step.hit?.face==="UP" &&
            same(step.hit.target,frame.at) && step.accepted===accept,key+" target");
        need(count(step?.before) && step.before>0 && count(step.after) &&
            step.before-step.after===Number(accept),key+" cost");
        try { confirmInsert(step?.events,frame,"UP"); }
        catch { need(false,key+" callbacks"); }
        confirm(step?.state,[frame],key);
    }
    need(run.disconnected===true && run.reopened===true && typeof run.world==="string" && run.world.length>0,
        "portal save");
    need(run.activeChunk?.status==="ENTITY_TICKING" && run.activeChunk.entities===true &&
        run.activeChunk.spectator===false && run.activeChunk.clientLoaded===true,"ticking on return");
    for (const id of ["portal-duplicate","pause","saved","world-list","reopened","portal-restored","portal-complete"])
        image(id);
    return row;
}

function auditInput(observe,spec,run,trial,i) {
    const {row,need,image}=observe(i);
    row.binding=spec?.binding;
    const {before,active,restored,confirmed,letter,rebind,configuration,...data}=trial || {};
    need(!!spec && same(spec,data),"requested key trial");
    try {
        readInputs([spec]);
        let bindings=run.bindings;
        for (const prior of run.trials.slice(0,i-1)) if (prior.rebind) bindings=prior.rebind.bindings;
        if (spec.assign) {
            image("binding-"+i+"-before");
            image("binding-"+i+"-after");
            need(rebind?.selected?.selected===spec.binding && !!rebind.path?.at(-1)?.point &&
                confirmAssignment(bindings,rebind.bindings,spec.binding,firstFreeKey(bindings,spec.assign)),"key assignment");
            bindings=rebind?.bindings;
        } else need(!rebind,"unexpected remap");
        need(count(run.mappingCount) && run.mappingCount===bindings.length &&
            physicalKey(bindings,spec.binding)===letter,"unique binding");
        need(viewTransition(spec,before,before,false),"before");
        need(viewTransition(spec,before,active,true),"active");
        need(viewTransition(spec,before,restored,false),"restored");
        if (spec.settings) {
            const prior=run.trials[i-2];
            need(settingEvidence(spec.settings,configuration,prior) &&
                physicalKey(bindings,prior.binding)===prior.letter,"saved setting and camera");
            for (const name of ["selection","before","changed","saved","reopened"]) image("option-"+i+"-"+name);
            for (const name of ["before","active","restored"]) image("input-"+i+"-configured-"+name);
        } else need(configuration===undefined,"unexpected setting edit");
    } catch { need(false,"unresolved key trial"); }
    need(confirmed===true,"survival and target");
    for(const phase of ["before","active","restored"]) image("input-"+i+"-"+phase);
    return Object.assign(row,{letter,before,active,restored});
}

function harvestEvidence(observe,spec,run,ticking) {
    const rows=[];
    const at=run?.platform;
    const ready=Array.isArray(at) && at.length===3 && at.every(Number.isSafeInteger);
    function check(prefix,entry,quantity,center) {
        const {row,need,image}=observe(rows.length+1);
        rows.push(Object.assign(row,{action:prefix,yield:entry?.after-entry?.before}));
        need(ready && count(run.speed) && run.speed===run.restored,"platform and random ticks");
        if (ticking) need(run?.active?.status==="ENTITY_TICKING" && run.active.entities===true &&
            run.active.spectator===false && run.active.clientLoaded===true,"ticking");
        need(ready && same(entry?.hit?.target,center) && entry?.hit?.layers===true,"target");
        need(entry?.quantity===quantity && count(entry.before) && count(entry.after) &&
            entry.after-entry.before===quantity && entry.samples?.at(-1)===entry.after &&
            entry.samples.every((n,i,list)=>count(n) && n>=(i ? list[i-1] : entry.before)),"survival pickup");
        for (const phase of ["before","after","collected"]) image(prefix+"-"+phase);
        return need;
    }
    if(spec?.field || run?.field) {
        const f=run?.field,single=spec?.field==="single",cells=ready && plot(at);
        const need=check("field",f,single ? 1 : 8,cells?.[4]);
        need(!!spec?.field && same(f?.cells,cells) && blocksMatch(f?.crop,Array(9).fill("minecraft:wheat")),"field");
        for(const [stage,expected] of [["ripe",stages(true)],["replanted",stages(false,single)]]) {
            const age=f?.[stage];
            need(same(age?.expected,expected) && Array.isArray(age?.client) &&
                planeAgrees(age.client.map(c=>c?.value),expected,age.replies),stage);
        }
    }
    function checkCut(need,trial,base,crouch) {
        const valid=(e,type,side,pos)=>ready && e?.type===type && e.side===side &&
            same(e.at,pos) && count(e.tick) && matchesCut(e,pos,crouch);
        const {pose,attacks,breakEvent}=trial || {};
        const server=Array.isArray(attacks) && attacks.find(e=>valid(e,"HIT","server",base));
        need(server && attacks.length===2 && attacks.some(e=>valid(e,"HIT","client",base)) &&
            valid(pose,"POSE","server",at) && valid(breakEvent,"BREAK","server",base) &&
            server.tick>=pose.tick && breakEvent.tick>=server.tick,"pose and break events");
    }
    if(spec?.tree || run?.tree) {
        const cells=ready && trees(at),base=cells?.[0],trials=run?.tree?.trials;
        const logs=[...Array(6).fill("minecraft:oak_log"),...Array(3).fill("minecraft:oak_leaves")];
        for(const [i,prefix] of ["trunk-control","trunk"].entries()) {
            const trial=trials?.[i],plan=treeTrial(spec?.tree || {},i===0);
            const need=check(prefix,trial,plan.quantity,base);
            need(!!spec?.tree && same(run?.tree?.cells,cells) && trials?.length===2 &&
                Object.entries(plan).every(([k,v])=>same(trial?.[k],v)),"tree plan");
            need(blocksMatch(trial?.beforeBlocks,logs) && blocksMatch(trial?.afterBlocks,plan.expected),"tree blocks");
            checkCut(need,trial,base,plan.crouch);
        }
    }
    if (spec?.decay || run?.decay) {
        const trial=run?.decay,prior=ready && leafPlot(at,false),after=ready && leafPlot(at,true);
        const base=prior?.cells?.[0],need=check("decay",trial,1,base);
        need(spec?.decay===true && ready && same(trial?.cells,prior.cells) && trial?.crouch===false &&
            trial.speed===0 && trial.endSpeed===0,"decay plan and zero random ticks");
        for (const [name,plan] of [["prior",prior],["final",after]]) {
            const obs=trial?.[name];
            need(ready && blocksMatch(obs,plan.ids) && same(obs?.states,plan.states),name+" supports and persistent leaves");
        }
        checkCut(need,trial,base,false);
        try {
            need(decayDelay(trial.lines,trial.breakEvent.tick,prior.cells[1])===trial.delay,"observed decay delay");
        } catch {need(false,"continuous decay trace");}
    }
    return rows;
}

function auditOrbs(observe,run) {
    const {row,need,image}=observe(1);
    if (!Array.isArray(run?.platform) || run.platform.length!==3 || !run.platform.every(Number.isSafeInteger)) {
        need(false,"XP platform");
        return row;
    }
    const [x,y,z]=run.platform,center=[x+.5,y,z+10.5];
    need(same(run.center,center),"orb cell");
    need(run.reopened===true && run.disconnected===true && typeof run.world==="string" && !!run.world,"orb save");
    for (const phase of orbPhases) {
        const entry=run[phase];
        need(same(entry?.conditions,orbQueries(center,phase)) && orbReplies(entry?.replies,phase),phase+" server");
        need(matchesOrbs(entry?.client,phase,center,run.merged?.client?.orbs?.[0]?.id),phase+" client");
        image("orbs-"+phase);
    }
    for (const name of ["pause","saved","world-list","reopened"]) image("orbs-"+name);
    row.xp=run.collected?.client?.xp;
    return row;
}

function auditVein(observe,spec,run) {
    const {row,need,image}=observe(1);
    try {
        const trials=veinTrials(spec);
        if (!Array.isArray(run?.platform) || run.platform.length!==3 || !run.platform.every(Number.isSafeInteger)) {
            need(false,"vein platform");
            return row;
        }
        const [x,y,z]=run.platform,cells=plane(run.platform,3);
        need(same(run.cells,cells) && same(run.guard,[x+3,y+1,z+3]),"mining cells");
        need(run.letter===physicalKey(run.bindings,spec.binding),"vein binding");
        need(Array.isArray(run.trials) && run.trials.length===trials.length && count(run.initial),"mining controls");
        let stock=run.initial;
        for (const [i,trial] of trials.entries()) {
            const label="vein-"+(i+1);
            need(verifyVeinRow(run.trials?.[i],cells,spec,trial,stock),label+" input, blocks, durability and drops");
            image(label+"-before");
            image(label+"-after");
            stock+=trial.cost;
        }
    } catch (error) {
        need(false,"vein evidence "+error.message);
    }
    return row;
}

function auditMovement(observe,expected,run) {
    const {row,need,image}=observe(1);
    try {
        const spec=motionPlan(expected);
        if (!Array.isArray(run?.platform) || run.platform.length!==3 || !run.platform.every(Number.isSafeInteger)) {
            need(false,"movement platform");
            return row;
        }
        const stops=movementStops(spec);
        need(Array.isArray(run.stops) && run.stops.length===stops.length,"movement stops");
        need(same(run.blocks,obstacleChecks(run.platform,spec)),"obstacle checks");
        for (const [i,[name,dz,low=false,inventory=false]] of stops.entries()) {
            const stop=run.stops?.[i];
            need(stop?.name===name && stop.server===true && stop.condition===stopCondition(run.platform,dz) &&
                atStop(stop.player,run.platform,dz,low,inventory),name+" position");
            if (["standing","low","tunnel","upright"].includes(name))
                need(stop?.player?.pose===(low?spec.crawl.pose:"STANDING"),name+" pose");
            image("motion-"+name);
        }
        if (spec.fence) {
            need(run.jumps?.length===2,"control and fence");
            for (const [i,cross] of [false,true].entries()) {
                const jump=run.jumps?.[i];
                need(jump?.cross===cross && Number.isFinite(jump.peak) &&
                    jump.peak===jumpPeak(jump.path,run.platform,cross),"jump path "+i);
            }
        }
        if (spec.ladder || run.ladder) {
            need(spec.ladder && climbingEvidence(run.platform,run.ladder),"continuous ladder motion and controls");
            image("ladder-lane");
            for (const pitch of [0,89]) for (const stop of ["top","ground"]) image("ladder-"+stop+"-"+pitch);
        }
        if (spec.crawl) {
            const {binding}=spec.crawl,assign=firstFreeKey(run.before,spec.crawl.assign);
            need(run.assignment?.selected?.selected===binding && run.assignment.path?.at(-1)?.point &&
                confirmAssignment(run.before,run.after,binding,assign) &&
                physicalKey(run.after,binding)===assign,"crawl controls");
            image("binding-crawl-before");
            image("binding-crawl-after");
        }
    } catch(error) {
        need(false,"motion evidence "+error.message);
    }
    return row;
}

function startingInventory(observe,spec,run,item) {
    const {row,need,image}=observe(1);
    try {
        readStarter(spec);
        need(!!item && item!==spec.food && !Object.values(spec.equipment).includes(item),"separate inventory probe");
        need(starterEvidence(spec,run),"server and inventory slots, eating and persistence");
    } catch {
        need(false,"starting inventory specification");
    }
    row.food=[run?.foodBefore,run?.foodAfter];
    row.counts=[run?.join?.total,run?.remaining,run?.restored?.total];
    for (const suffix of ["starter-join","hungry-starter","ate-starter","starter-pause","starter-saved",
            "starter-world-list","starter-reopened","starter-restored"]) image(suffix);
    if (run?.duringUse) image("eating-starter");
    return row;
}

function namedTrade(observe,spec,run) {
    const {row,need,image}=observe(1);
    const a=run?.named,b=run?.rejoin?.named;
    need(spec?.named===true,"named merchant requested");
    try {
        validateAnimal(run.first);
        validateAnimal(a.mob,run.first,merchantName(a.mob));
        validateAnimal(b.mob,run.first,merchantName(a.mob));
        row.name=merchantName(a.mob);
        const [x,y,z]=run.platform;
        const region="type=minecraft:villager,x="+(x+.5)+",y="+y+",z="+(z+2.5)+",distance=..0.8";
        const selector="entity @e["+region+",name="+JSON.stringify(row.name)+"]";
        need([a,b].every(v=>v.server===true && v.name===row.name && v.selector===selector),
            "server name before and after trade");
        const t=run.selected;
        need(spec.offers.some(o=>tradeMatches(t,o,0)) && run.beforeSave?.matched && run.afterSave?.matched &&
            run.remainingPayment===0 && run.received===t.result.count && run.rejoin?.remainingPayment===0 &&
            run.rejoin?.received===t.result.count && run.rejoin?.professionAndXp &&
            run.restored?.rows?.some(o=>tradeMatches(o,t,1)) && run.restored?.xp===t.xp,
            "trade usage, XP and inventory");
        need(run.disconnected && run.reopened && run.world,"rejoined market");
    } catch {
        need(false,"same live merchant and offer");
    }
    for (const suffix of ["direct","open","preview","taken","restored"]) image("market-"+suffix);
    return row;
}

function auditPair(observe,spec,out,i,recorded) {
    const {row,need,image}=observe(i);
    row.item=spec?.item;
    for (const label of spec?.toggle?["joined","active","separated"]:["joined","separated"])
        image("pair-"+i+"-"+label);
    try {
        const [test]=readPairs([spec]);
        const [x,y,z]=out.platform;
        const layout=pairLayout(out.platform,test);
        const hit=(h,at)=>same(h?.target,at) && h.layers===true &&
            ["UP","DOWN","NORTH","SOUTH","EAST","WEST"].includes(h.face);
        need(same(spec,test) && ["block","item","toggle","diagonal"].every(k=>same(test[k],out[k])) &&
            !out.error && out.removed===true,"complete pair");
        need(out.platform.length===3 && [x,y,z].every(Number.isSafeInteger) &&
            count(out.before) && out.before>=2 && out.sites.length===2 && layout.every((l,j)=>{
                const s=out.sites[j];
                return same(l.at,s.at) && same(l.position,s.position) && l.property===s.property &&
                    s.remaining===out.before-j-1 && hit(s.floor,[s.at[0],y-1,s.at[2]]) && s.floor.face==="UP";
            }),"positions and two placement costs");
        need(hit(out.target,layout[1].at) && hit(out.removal,layout[1].at) && hit(out.last,layout[0].at),
            "placement and removal targets");
        const check=(phase,states,value,sites=layout)=>{
            need(Array.isArray(states) && states.length===sites.length && sites.every(({property},j)=>{
                const state=states[j],prefix="Block{"+spec.block+"}[";
                return typeof state==="string" && state.startsWith(prefix) && state.endsWith("]") &&
                    state.slice(prefix.length,-1).split(",").includes(property+"="+value);
            }),phase+" properties");
            if (recorded || out.reads) need(pairReplies(sites,spec.block,value,out.reads?.[phase]),phase+" on server");
        };
        check("initial",[out.initial],false,[layout[0]]);
        check("joined",out.joined,!!spec.diagonal);
        if (spec.toggle) {
            need(hit(out.newTarget,layout[1].at),"reset target");
            check("activated",out.activated,true);
            check("reset",out.reset,false);
        }
        check("separated",[out.separated],false,[layout[0]]);
    } catch { need(false,"valid pair"); }
    return row;
}

function auditTools(observe,plan,run,recipes,toolPresses) {
    let specs;
    try {
        // readTools adds "crafted" to normalized plans. Recheck the original
        // fields so a stored plan cannot choose a control instead of a craft.
        specs=readTools(plan.map(({crafted,...rest})=>rest));
        if (!same(specs,plan)) throw Error("Expected crafted tools");
        if (specs.some(s=>s.action==="mine")) specs.unshift({action:"control",item:"minecraft:diamond_pickaxe"});
    } catch {
        const {row,need}=observe(1);
        need(false,"valid area tests");
        return [row];
    }
    const base=run?.platform;
    const valid=Array.isArray(base) && base.length===3 && base.every(Number.isSafeInteger) &&
        same(run.wall,plane(base,3)) && same(run.front,plane(base,2));
    const full=block=>Array(9).fill(block);
    return steps(specs,run?.results,(spec,out,i)=>{
        const {row,need,image}=observe(i);
        row.item=spec?.item;
        need(valid,"two aligned 3x3 planes");
        image("tool-"+i+"-before");
        image("tool-"+i+"-after");
        if (!spec || !out) {
            need(false,"one trial per tool and control");
            return row;
        }
        need(["item","action","cycle","crafted"].every(k=>same(spec[k],out[k])),"matching trial");
        if (spec.crafted) {
            try {
                need(out.source===inputSlot(spec,recipes),"craft destination");
            } catch { need(false,"unique crafted stack"); }
        }
        need(valid && out.hit?.face==="NORTH" && same(out.hit.target,run.wall[4]),"center block and face");
        if (spec.cycle) {
            const {steps:n,field}=spec.cycle;
            if (toolPresses || out.presses!==undefined)
                need(Array.isArray(out.presses) && out.presses.length===n &&
                    out.presses.every(t=>observedTap(t,"Key"+spec.cycle.key.toUpperCase())),"observed key presses");
            need(Array.isArray(out.modes) && out.modes.length===n &&
                out.modes.every((m,j)=>m?.item===spec.item &&
                    toolMode(field,j+1).test(m.components?.["minecraft:custom_data"])),"ordered modes");
        }
        const extend=spec.action==="extend";
        const material=extend?"minecraft:oak_planks":"minecraft:stone";
        const expected=full(spec.action==="mine"?"minecraft:air":material);
        if (spec.action==="control") expected[4]="minecraft:air";
        need(blocksMatch(out.wallBefore,full(material)),"original wall");
        need(blocksMatch(out.frontBefore,full("minecraft:air")),"empty foreground");
        need(blocksMatch(out.wallAfter,expected),"resulting wall");
        if (extend) {
            need(out.before===12 && out.after===3,"nine materials consumed");
            need(blocksMatch(out.frontAfter,full(material)),"completed second plane");
        }
        return row;
    });
}

function auditStatue(observe,spec,run) {
    const {row,need,image}=observe(1);
    try {
        need(statueEvidence(readStatue(spec),run),"stand identities, menu edits and hand transfers");
    } catch {need(false,"valid statue case");}
    for (const suffix of [...statuePhases,"pause","saved","world-list","reopened"]) image("statue-"+suffix);
    for (const name of ["change","undo"]) for (const phase of ["open","style","toggled"])
        image("statue-"+name+"-"+phase);
    return row;
}

function auditSmithing(observe,spec,run) {
    const {row,need,image}=observe(1);
    need(smithingEvidence(spec,run),"smithing ingredients, slot transfers, equipment and restored data");
    if (spec?.compare) for (const phase of ["try","plain","return"]) image("smith-"+phase);
    for (const suffix of ["preview","forge","equip","worn","pause","saved","world-list","reopened",
            "restored","inventory-restored","remove"]) image("smith-"+suffix);
    return row;
}

function auditGallery(observe,spec,run) {
    const {row,need,image}=observe(1);
    try {
        const art=readGallery(spec);
        need(galleryEvidence(art,run),"live and saved paintings, dimensions, positions and payments");
        for (let i=1;i<=art.length;i++)
            for (const phase of ["mounted","restored","collected"]) image("gallery-"+phase+"-"+i);
    } catch {need(false,"valid gallery trial");}
    for (const suffix of ["pause","saved","world-list","reopened"]) image("gallery-"+suffix);
    return row;
}

function auditCutting(observe,check,actions) {
    const {row,need,image}=observe(1);
    try {
        const trial=readCutting(check.stonecutting,check.recipes);
        need(cuttingEvidence(trial,actions?.stonecutting,actions?.recipes),
            "crafted source, stonecutter transitions, consumption, placement and reload");
        for (let i=1;i<=trial.cuts.length;i++) {
            image("cut-preview-"+i);
            image("cut-inventory-"+i);
        }
    } catch {need(false,"valid stonecutter trial");}
    for (const suffix of ["pause","saved","world-list","reopened","restored"]) image("cut-"+suffix);
    image("built-cut");
    image("removed-cut");
    return row;
}

function auditShaping(observe,spec,run,recipes) {
    const {row,need,image}=observe(1);
    try {
        const trial=readShaping(spec);
        need(shapingEvidence(trial,run,recipes),"crafted tool, menu transitions, saved contents and adjacent blocks");
        for (let i=1;i<=trial.choices.length;i++) image("shape-choice-"+i);
    } catch {need(false,"valid shaping trial");}
    for (const suffix of ["loaded","pause","saved","world-list","reopened","restored","taken"]) image("shape-"+suffix);
    for (const prefix of ["built","pair","single","removed"]) image(prefix+"-shape");
    return row;
}

function auditHabitat(observe,spec,run) {
    const {row,need,image}=observe(1);
    try {
        need(habitatEvidence(readHabitat(spec),run),"spawn costs, blocked and positive controls, identities and reload");
    } catch {need(false,"valid habitat trial");}
    for (const suffix of ["adult","offspring","blocked","control","pause","saved","world-list","reopened","restored"])
        image("habitat-"+suffix);
    return row;
}

function auditPasture(observe,spec,run) {
    const {row,need,image}=observe(1);
    try {
        readPasture(spec);
        need(same(Object.keys(run).sort(),Object.keys(spec).sort()),"livestock checks");
        if (spec.passenger) {
            need(passengerEvidence(run.passenger),"release and restored identities");
            for (const key of ["initial","control","released","pause","saved","world-list","reopened","restored"])
                image("passenger-"+key);
        }
        if (spec.herd) {
            need(herdEvidence(run.herd),"grass, direct hit and unhurt herd response");
            for (const key of ["grass","before","after"]) image("herd-"+key);
        }
    } catch {
        need(false,"valid livestock trial");
    }
    return row;
}

function auditWorkshop(observe,spec,run) {
    const {row,need,image}=observe(1);
    try {
        const expected=readWorkshop(spec);
        need(workshopEvidence(expected,run),"grindstone inputs, control, payment and saved items");
    } catch {
        need(false,"valid workshop trial");
    }
    if (Array.isArray(run?.grind?.steps)) row.levels=run.grind.steps.map(s=>s?.levels);
    if (spec?.portable) for (const suffix of ["loose","packed","restored","returned"]) image("portable-"+suffix);
    for (const shot of ["grind-control","grind-transfer","grind-paid","workshop-pause",
            "workshop-saved","workshop-world-list","workshop-reopened"]) image(shot);
    return row;
}

function auditRecovery(observe,spec,run) {
    const {row,need,image}=observe(1);
    try {
        readRecovery(spec);
        need(recoveryEvidence(spec,run),"survival controls and rejoined inventory");
    } catch {
        need(false,"valid recovery trial");
    }
    if (spec?.repair) {
        row.xp=[run?.repair?.control?.bar?.xp,run?.repair?.after?.bar?.xp,run?.restored?.tool?.bar?.xp];
        image("repair-control");
        image("repair-used");
    }
    if (spec?.inventoryTotem) {
        row.health=[run?.inventoryTotem?.unhurt,run?.inventoryTotem?.wounded,run?.inventoryTotem?.health];
        for (const step of ["stored","control","used"]) image("totem-"+step);
    }
    if (spec?.voidReturn) {
        const frames=run?.voidReturn?.path;
        if (Array.isArray(frames)&&frames.length>0&&frames.length<=1024) {
            const heights=frames.map(p=>p?.y);
            row.heights=[Math.min(...heights),Math.max(...heights),heights.at(-1)];
        }
        image("fall-start");
        image("fall-returned");
    }
    for (const step of ["pause","saved","world-list","reopened"]) image("recovery-"+step);
    return row;
}

const categories=["stations","market","statue","gallery","smithing","shaping","stonecutting","habitat","pasture","tools","pairs","faceStorage","terminal","recovery","workshop","starter","namedTrade","recipes","animals","slabs","sharedSave","portal","keyTrials","harvest","xpOrbs","vein","movement"];

export function inspectActions(report,shots) {
    const names=new Set(shots);
    const observe=i=>evidence(names,report.name,i);
    const {check,interactions:actions}=report;
    const table=check.recipes?.findIndex(r=>r.table);
    const recipes=steps(check.recipes,actions?.recipes,(expected,r,i)=>
        recipe(observe,expected,r,i,i===table+1 && check.workbenchConversion,check.recipeProgress));
    const animals=steps(check.entities,actions?.entities?.animals,(expected,r,i)=>
        animal(observe,expected,r,i,check.waitTicking,check.cameraArrivals,check.walkPortraits,actions?.entities));
    const trials=check.slabs?.flatMap(spec=>[true,false].map(upper=>({...spec,upper})));
    const slabs=steps(trials,actions?.slabs,(expected,r,i)=>slab(observe,expected,r,i));
    const sharedSave=check.sharedSave || actions?.sharedSave ? [shared(observe,check,actions)] : [];
    const portal=check.portal || actions?.portal ? [auditPortal(observe,check.portal,actions?.portal)] : [];
    const keyTrials=steps(check.keyTrials,actions?.keyTrials?.trials,(spec,r,i)=>
        auditInput(observe,spec,actions?.keyTrials,r,i));
    const harvest=harvestEvidence(observe,check.harvest,actions?.harvest,check.waitTicking);
    const xpOrbs=check.xpOrbs || actions?.xpOrbs ? [auditOrbs(observe,actions?.xpOrbs)] : [];
    const vein=check.vein || actions?.vein ? [auditVein(observe,check.vein,actions?.vein)] : [];
    const movement=check.movement || actions?.movement ? [auditMovement(observe,check.movement,actions?.movement)] : [];
    const starter=check.starter || actions?.scenario?.starter ?
        [startingInventory(observe,check.starter,actions?.scenario?.starter,actions?.item)] : [];
    const market=check.market || actions?.market ? [marketReview(observe,check,actions?.market)] : [];
    const namesake=check.market?.named || actions?.market?.named ?
        [namedTrade(observe,check.market,actions?.market)] : [];
    const workshop=check.workshop || actions?.workshop ? [auditWorkshop(observe,check.workshop,actions?.workshop)] : [];
    const recovery=check.recovery || actions?.recovery ? [auditRecovery(observe,check.recovery,actions?.recovery)] : [];
    const statue=check.statue || actions?.statue ? [auditStatue(observe,check.statue,actions?.statue)] : [];
    const smithing=check.smithing || actions?.smithing ? [auditSmithing(observe,check.smithing,actions?.smithing)] : [];
    const gallery=check.gallery || actions?.gallery ? [auditGallery(observe,check.gallery,actions?.gallery)] : [];
    const stonecutting=check.stonecutting || actions?.stonecutting ? [auditCutting(observe,check,actions)] : [];
    const shaping=check.shaping || actions?.shaping ? [auditShaping(observe,check.shaping,actions?.shaping,actions?.recipes)] : [];
    const habitat=check.habitat || actions?.habitat ? [auditHabitat(observe,check.habitat,actions?.habitat)] : [];
    const pasture=check.pasture || actions?.pasture ? [auditPasture(observe,check.pasture,actions?.pasture)] : [];
    const faceStorage=check.faceBlock || actions?.faceStorage ? [drawerReview(observe,check,actions?.faceStorage)] : [];
    const terminal=check.terminal || actions?.terminal ? [terminalReview(observe,check,actions?.terminal)] : [];
    const pairs=steps(check.pairs,actions?.pairs,(spec,out,i)=>auditPair(observe,spec,out,i,check.pairReads));
    const tools=check.tools || actions?.tools ? auditTools(observe,check.tools,actions?.tools,actions?.recipes,check.toolPresses) : [];
    const stations=steps(check.stations,actions?.stations?.entries,(spec,s,i)=>
        stationReview(observe,spec,s,i,actions?.stations));
    const rows={stations,market,statue,gallery,smithing,shaping,stonecutting,habitat,pasture,tools,pairs,faceStorage,terminal,recovery,workshop,starter,namedTrade:namesake,recipes,animals,slabs,sharedSave,portal,keyTrials,harvest,xpOrbs,vein,movement},indexed=new Set();
    for (const key of categories) for (const row of rows[key]) for(const file of row.images) indexed.add(file);
    return {...rows,otherImages:shots.filter(file=>!indexed.has(file))};
}

function methodNames(slug,row,key) {
    if (!row || typeof row!=="object" || Array.isArray(row)) throw Error("Invalid target for "+slug);
    const names=row[key];
    if (names===undefined) return [];
    if (!Array.isArray(names) || !names.every(v=>typeof v==="string" && v) ||
            new Set(names).size!==names.length) throw Error("Invalid method list for "+slug);
    return names;
}

// Merge only lookup terms. The same method in two phases or on two
// targets still needs separate evidence. Validate before deduplicating.
export function combineReferences(reviews,corpus) {
    const terms=Object.create(null);
    for (const review of reviews) {
        if (review?.corpus!==corpus || !review.targets || typeof review.targets!=="object" ||
                Array.isArray(review.targets) || !Object.keys(review.targets).length)
            throw Error("Use a reviewed packet from the same locked corpus");
        for (const [slug,row] of Object.entries(review.targets)) {
            for (const [,,,key] of profileStages) {
                const names=methodNames(slug,row,key);
                if (!names.length) continue;
                const group=terms[slug]??={};
                group[key]=[...new Set([...(group[key]??[]),...names])];
            }
        }
    }
    return terms;
}

// A prior review supplies search terms only. Check exact method names
// in their original phases. Never copy a previous claim or its verdict.
export function referenceSamples(slugs,profiles,reference) {
    const wanted=new Set(slugs),unsampled=[],searches=[];
    let found=0;
    for (const [slug,row] of Object.entries(reference)) {
        if (!wanted.has(slug)) continue;
        for (const [phase,,,key] of profileStages) {
            for (const method of methodNames(slug,row,key)) {
                const methods=profiles?.[phase]?.methods;
                const samples=methods && Object.hasOwn(methods,method) ? methods[method] : undefined;
                const item={slug,phase,method};
                if (count(samples) && samples>0) {
                    found++;
                    searches.push({...item,samples});
                } else {
                    searches.push(item);
                    unsampled.push(item);
                }
            }
        }
    }
    const named=new Set(searches.map(s=>s.slug));
    return {requested:searches.length,found,missing:unsampled.length,firstMissing:unsampled[0],
        withoutRequests:slugs.filter(s=>!named.has(s)),searches};
}

// The driver can exit cleanly even if a required image or an intermediate
// observation was not written. Inspect the plan and all actual rows once
// per run, independent of the number of targets sharing that evidence.
export function actionProblems(report,shots) {
    const c=report.check,requested={...c,faceStorage:c.faceBlock,animals:c.entities,namedTrade:c.market?.named};
    const active=k=>Array.isArray(requested[k])?requested[k].length>0:!!requested[k];
    if (!categories.some(active)) return [];
    const audit=inspectActions(report,shots);
    return categories.filter(k=>active(k) && !audit[k].length || audit[k].some(r=>r.gaps.length))
        .map(k=>k+" evidence");
}

// Compress only the display, after checking the same files and every row.
// Keep the number of gaps even when several problems share a single row.
export function briefActions(packet) {
    const {attempt,failures,missingResources,otherImages}=packet;
    const rows={},missing=missingResources ?? [];
    let gaps=0,firstGap;
    for (const name of categories) {
        if (!packet[name]?.length) continue;
        rows[name]=packet[name].length;
        for (const row of packet[name]) {
            gaps+=row.gaps.length;
            if (row.gaps.length) firstGap??={name,sequence:row.sequence,gap:row.gaps[0]};
        }
    }
    const {searches,hints,...sampleSummary}=packet.samples || {};
    return {build:attempt.build,status:attempt.status,targets:attempt.slugs.length,
        ...(searches ? {samples:sampleSummary} : {}),
        ...(packet.activity ? {activity:packet.activity} : {}),
        seconds:Math.round(attempt.elapsedMs/1000),flags:attempt.flags,
        firstIssue:attempt.error || Object.entries(attempt.issues || {})[0],
        ...(packet.runtime ? {runtime:packet.runtime} : {}),
        failures:failures?.length ?? 0,firstFailure:failures?.[0],missing:missing.length,firstMissing:missing[0],
        ...(packet.market?.[0]?.exchange ? {exchange:packet.market[0].exchange} : {}),
        rows,gaps,firstGap,otherImages:otherImages.length};
}
