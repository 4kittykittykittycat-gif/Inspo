import {placementProbe,sampleTerrain,travelTarget} from "./travel.mjs";
import {FeatureFailure} from "./feature_checks.mjs";
import {captureSurface} from "./surface_frame.mjs";
import {surveyWorld,locateResult} from "./world_evidence.mjs";
import {BlockMismatch,clientBlocks,compareTemplates,matchedBlocks,sampleOverlaps} from "./template_evidence.mjs";

export function parseVisits(value) {
    if (!value) return [];
    return value.split(",").map(spec => {
        const parts = spec.match(/^(biome|structure|dimension)=(#?[a-z0-9_.-]+:[a-z0-9_./-]+)(?:@(-?\d+):(-?\d+))?$/);
        if (!parts || (parts[1] === "dimension" && parts[2].startsWith("#")))
            throw Error("Expected biome=ID, structure=#TAG or dimension=ID, got " + spec);
        const [,kind,query,x,z]=parts;
        if (x===undefined) return {kind,query};
        const origin=[Number(x),Number(z)];
        if (kind!=="structure" || query.startsWith("#") ||
            origin.some(n=>!Number.isSafeInteger(n) || Math.abs(n)>29999984))
            throw Error("Expected a named structure with a valid search origin");
        return {kind,query,origin};
    });
}

// Coordinates learned on a previous seed run are search origins only. Keep
// the live locate command and require a fresh match at the exact address.
// Travel, start, piece, client, server and image checks below are unchanged.
export function locateCommand({kind,query,origin}) {
    const prefix=origin ? "execute positioned "+origin[0]+" 100 "+origin[1]+" run " : "";
    return "/"+prefix+"locate "+kind+" "+query;
}

export async function travelLoaded(driver, x,y,z,pitch,{yaw=0,transition}={}) {
    const {chat,ask,sleep,waitEv,worldMs} = driver;
    const target = travelTarget(x,y,z);
    const end = Date.now()+worldMs;
    // /execute in has already sent the player to this destination.
    if (!transition) await chat(target.teleport(pitch,yaw));
    await waitEv(target.arrived,worldMs,"arrival in new terrain");
    // The teleport is acknowledged before the chunk reaches full status. Poll
    // within one deadline, even if the server is still generating its neighbors.
    while (Date.now() < end) {
        const loaded=await ask(`loaded ${x} ${y} ${z}`, Math.max(1000,end-Date.now()));
        if (transition && await driver.ev(driver.screen)==="PauseScreen") {
            // A dimension transition can release the mouse and pause the
            // integrated world. Commands still get replies while ticks stop.
            if (transition.resumed) throw Error("Repeated pause during dimension change");
            transition.resumed=true;
            await driver.key("Escape","Escape",27);
            await waitEv(driver.inWorld,Math.max(1000,end-Date.now()),"resume after dimension change");
            continue;
        }
        if (loaded) return [x,y,z];
        await sleep(800);
    }
    throw Error("Server did not load the destination chunk");
}

export function nearbyStart(events, location, dimension) {
    return events.structures.find(s => s.dimension === dimension && s.structure === location.id &&
        ((s.x === (location.x >> 4) && s.z === (location.z >> 4)) ||
         (s.bounds[0] <= location.x && location.x <= s.bounds[3] &&
          s.bounds[2] <= location.z && location.z <= s.bounds[5])));
}

export function surfaceBlock(c) {
    return [c.x*16+8,c.height,c.z*16+8];
}

// One rendered template block can be surrounded by holes. Check the
// sections containing the four nearest chunk-centre surfaces, including
// those across a biome boundary. Never treat an unreported chunk as air.
export function viewPoints(events,[x,,z],dimension) {
    const points=[];
    for (const dx of [-8,8]) for (const dz of [-8,8]) {
        const cx=(x+dx)>>4, cz=(z+dz)>>4;
        const c=events.chunks.find(v=>v.dimension===dimension && v.x===cx && v.z===cz);
        if (!c) points.push({cx,cz,pending:true});
        else if (/^minecraft:(?:air|void_air|cave_air)$/.test(c.surface)) points.push({cx,cz,empty:true});
        else points.push({cx,cz,at:surfaceBlock(c),id:c.surface});
    }
    return points;
}

export function surfacePoints(events,location,dimension) {
    const points = events.chunks.filter(c=>c.dimension === dimension && c.biome === location.id &&
        Math.abs(c.x - (location.x>>4)) <= 1 && Math.abs(c.z - (location.z>>4)) <= 1 &&
        !/^minecraft:(?:air|void_air|cave_air)$/.test(c.surface));
    return points.map(c=>({id:c.surface,at:surfaceBlock(c)}));
}

// An aerial view can be completely obscured by leaves or a cave ceiling.
// Look for an open vertical line down to an independently confirmed block.
export function clearView(samples,columns) {
    const options = [];
    for (const [i,{at:[x,y,z],id}] of samples.entries()) {
        const column = columns[i];
        let gap = 0;
        while (gap < column.length && /^minecraft:(?:air|cave_air|void_air)$/.test(column[gap])) ++gap;
        if (gap >= 4) options.push({id,at:[x,y,z],feet:[x,y+gap-1,z],gap});
    }
    return options.sort((a,b)=>b.gap-a.gap || b.at[1]-a.at[1])[0];
}

// Prefer a clear view sideways as well as down. Keep the target a block
// already matched on both sides, and choose the view before screenshots.
export function detailRing({feet:[x,y,z]}) {
    const points=[];
    for (let dy=1;dy>=-1;dy--) for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++)
        if (dx || dz) points.push({at:[x+dx,y+dy,z+dz]});
    return points;
}

export function rankDetails(options,blocks) {
    if (blocks.length!==24*options.length) throw Error("Incomplete detail survey");
    return options.map((view,i)=>{
        const ring=blocks.slice(i*24,i*24+24);
        const air=ring.filter(id=>/^minecraft:(?:air|cave_air|void_air)$/.test(id)).length;
        return {...view,ring,air};
    }).sort((a,b)=>b.air-a.air || b.gap-a.gap || Number(!!a.offset)-Number(!!b.offset) || b.at[1]-a.at[1]);
}

// Stand one cell away from a wall if that gives a wider line of sight.
// The target stays inside the central part of the downward view, with both
// columns clear all the way to eye height. Unknown blocks cannot qualify.
export function detailCandidates(views) {
    const options=[];
    for (const view of views) {
        options.push(view);
        const [x,y,z]=view.feet;
        for (const [dx,dz] of [[-1,0],[1,0],[0,-1],[0,1]]) {
            const tests=Array.from({length:view.gap},(_,i)=>({at:[x+dx,view.at[1]+i+1,z+dz]}));
            options.push({...view,feet:[x+dx,y,z+dz],offset:[dx,dz],tests});
        }
    }
    return options;
}

export function selectDetails(options,blocks) {
    const visible=[],rings=[];
    let i=0;
    for (const {tests=[],...view} of options) {
        const column=blocks.slice(i,i+tests.length);
        i+=tests.length;
        const ring=blocks.slice(i,i+24);
        i+=24;
        if (!column.every(id=>/^minecraft:(?:air|cave_air|void_air)$/.test(id))) continue;
        visible.push(view);
        rings.push(...ring);
    }
    if (blocks.length!==i) throw Error("Incomplete camera clearance survey");
    return rankDetails(visible,rings);
}

// A matched structure may be many sections below WORLD_SURFACE. Survey
// only samples belonging to a successful piece. Keep the original focus
// renderer check and require this second target on the server too.
export async function caveOverview(driver,comparisons) {
    const samples=comparisons.flatMap(c=>c.sufficient && c.serverCheck && c.confirmed?.length ?
        c.samples.filter((s,i)=>s.id===c.observed?.[i] && !/^minecraft:(air|void_air|cave_air)$/.test(s.id)) : []);
    if (!samples.length) return;
    const depth=18;
    const above=samples.flatMap(({at:[x,y,z]})=>
        Array.from({length:depth},(_,i)=>({at:[x,y+1+i,z]})));
    const scan=async points=>driver.ev(`(${clientBlocks})(${JSON.stringify(points)})`);
    const blocks=await scan(above);
    if (blocks.length!==above.length) throw Error("Incomplete cave clearance survey");
    const candidates=samples.map((sample,i)=>
        clearView([sample],[blocks.slice(i*depth,(i+1)*depth)])).filter(Boolean);
    if (!candidates.length) return;
    const ring=await scan(candidates.flatMap(detailRing));
    // Stable ordering prevents resampling the scene until a frame passes.
    const view=rankDetails(candidates,ring).sort((a,b)=>
        b.gap-a.gap || b.air-a.air)[0];
    if (!await driver.ask("block "+view.at.join(" ")+" "+view.id))
        throw Error("Cave overview block changed on server");
    return {...view,confirmed:true};
}

// Keep the original focus and server checks. Only consider additional
// viewpoints in the same proven template piece, from its original client
// sample. Select once from geometry, before taking any detail image.
export function detailSources(comparisons) {
    const checked=comparisons.filter(c=>c.sufficient && c.serverCheck && c.confirmed?.length);
    const primary=checked.flatMap(c=>c.confirmed);
    const keys=new Set(primary.map(s=>s.at.join(",")));
    const extra=[];
    for (const c of checked) for (const s of matchedBlocks(c.samples,c.observed)) {
        const key=s.at.join(",");
        if (keys.has(key) || /^minecraft:(?:air|void_air|cave_air)$/.test(s.id)) continue;
        keys.add(key);
        extra.push({at:s.at,id:s.id,additional:true});
    }
    // Bound the number of extra columns. Prefer upper surfaces to floors
    // behind nearby walls. Keep the sampled order for ties.
    return primary.concat(extra.sort((a,b)=>b.at[1]-a.at[1]).slice(0,24));
}

export async function pieceView(driver,visit) {
    const matches=detailSources(visit.comparisons);
    if (!matches.length) return;
    const above=matches.flatMap(({at:[x,y,z]})=>
        Array.from({length:9},(_,i)=>({at:[x,y+i,z]})));
    const blocks=await driver.ev(`(${clientBlocks})(${JSON.stringify(above)})`);
    if (blocks.length!==above.length) throw Error("Incomplete vertical detail survey");
    const views=[];
    for (const [i,sample] of matches.entries()) {
        if (blocks[i*9]!==sample.id) {
            if (sample.additional) continue;
            throw Error("Confirmed detail block changed on client");
        }
        const v=clearView([sample],[blocks.slice(i*9+1,(i+1)*9)]);
        if (v) views.push(sample.additional ? {...v,additional:true} : v);
    }
    if (!views.length) return;
    const options=detailCandidates(views);
    const ring=options.flatMap(view=>[...(view.tests||[]),...detailRing(view)]);
    const sides=await driver.ev(`(${clientBlocks})(${JSON.stringify(ring)})`);
    const ranked=visit.detailOptions=selectDetails(options,sides);
    return ranked[0];
}

// Compare the server's terrain samples with the client's cache and renderer
// without requesting chunks. A mesh can be absent in a loaded chunk. Empty
// columns and missing server samples are separate from either condition.
export function renderNeighborhood(points,probe,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const cache=r.invokeVirtual(level,"getChunkSource","()Lnet/minecraft/client/multiplayer/ClientChunkCache;",[]);
    return points.map(p=>{
        const loaded=!!r.invokeVirtual(cache,"hasChunk","(II)Z",[p.cx,p.cz]);
        return {...p,loaded,layers:loaded && p.at ? probe(...p.at,r).layers : null};
    });
}

export function nearbyColumns(chunks,[x,,z],dimension) {
    const index=new Map(chunks.filter(c=>c.dimension===dimension).map(c=>[c.x+","+c.z,c]));
    const points=[];
    for (let cx=(x>>4)-2;cx<=(x>>4)+2;cx++) for (let cz=(z>>4)-2;cz<=(z>>4)+2;cz++) {
        const c=index.get(cx+","+cz);
        const empty=c && /^minecraft:(?:air|cave_air|void_air)$/.test(c.surface);
        if (!c) points.push({cx,cz,pending:true});
        else if (empty) points.push({cx,cz,empty:true});
        else points.push({cx,cz,at:surfaceBlock(c),id:c.surface});
    }
    return points;
}

// Reading cached columns is much cheaper than repeatedly encoding the
// entire screen while neighboring chunks are still arriving. Never request
// a chunk. The time limit only ends this pre-check. All image checks follow.
export async function waitForColumns(driver,focus,observations,now=Date.now) {
    const points=nearbyColumns([],focus,"").map(({cx,cz})=>({cx,cz}));
    const expr="("+renderNeighborhood+")("+JSON.stringify(points)+",null)";
    const start=now(),limit=Math.min(driver.worldMs,90000);
    for (let delay=500;;delay=Math.min(5000,delay*2)) {
        const samples=await driver.ev(expr);
        if (!Array.isArray(samples) || samples.length!==points.length || samples.some((s,i)=>
            s?.cx!==points[i].cx || s.cz!==points[i].cz || typeof s.loaded!=="boolean"))
            throw Error("Incomplete chunk cache observations");
        const missing=samples.filter(p=>!p.loaded).map(p=>[p.cx,p.cz]);
        const elapsed=now()-start;
        observations.push({elapsed,missing});
        if (!missing.length || elapsed+delay>=limit) return;
        await driver.sleep(delay);
    }
}

async function surveyRenderer(driver,focus,dimension) {
    const points=nearbyColumns(surveyWorld(driver.log).chunks,focus,dimension);
    const samples=await driver.ev("("+renderNeighborhood+")("+JSON.stringify(points)+","+placementProbe+")");
    if (!Array.isArray(samples) || samples.length!==points.length || samples.some((s,i)=>
        s.cx!==points[i].cx || s.cz!==points[i].cz || typeof s.loaded!=="boolean" ||
        (s.loaded && points[i].at ? typeof s.layers!=="boolean" : s.layers!==null)))
        throw Error("Incomplete camera neighborhood");
    return samples;
}

// A valid surface at the target does not imply the camera is above it.
// Cliffs and trees can put a spectator inside a neighboring block. Probe
// both the eye column and the first six blocks of the downward sightline.
export function surfaceCameras([x,,z],height,neighbors=[]) {
    const options=[[16,9,60],[24,9,70],[24,0,90],[40,0,90]];
    // Even on flat ground the far corners at 60 degrees can extend past
    // the loaded radius. Use the closer view first when all four columns
    // are known. Choose from the sightline before taking the first frame.
    if (neighbors.length===4 && neighbors.every(p=>p.at)) {
        options.unshift([16,4,76],[16,0,90]);
        // A drop of half a section puts the far corner of the angled view
        // well past the sampled columns. Center on the same block from
        // twelve above it for the first survey, before taking any frames.
        const levels=neighbors.map(p=>p.at[1]);
        if (Math.max(...levels,height)-Math.min(...levels)>=8)
            options.unshift([12,0,90]);
    }
    return options.map(([rise,back,pitch])=>{
        const y=height+rise;
        const checks=[[x,y+2,z-back],[x,y+1,z-back],[x,y,z-back]];
        for (let down=1;down<=6;down++) {
            const dz=Math.floor(0.5+(down+1.12)/Math.tan(pitch*Math.PI/180));
            checks.push([x,y-down,z-back+dz]);
        }
        return {feet:[x,y,z-back],pitch,checks};
    });
}

// A cliff can put most of a downward view beyond the last rendered
// section. Estimate the uphill direction from the eight adjacent columns
// and look back towards the same confirmed surface block from downslope.
export function hillsideCameras([x,y,z],height,columns,close=false) {
    if (height!==y) return [];
    const cx=x>>4,cz=z>>4;
    let east=0,south=0,drop=0;
    for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++) {
        if (!dx && !dz) continue;
        const point=columns.find(p=>p.cx===cx+dx && p.cz===cz+dz);
        if (!point?.at) return [];
        const d=point.at[1]-height;
        drop=Math.max(drop,-d);
        east+=dx*d;
        south+=dz*d;
    }
    if (drop<12 || Math.hypot(east,south)<24) return [];
    // The default vertical field of view extends 35 degrees below the
    // central ray. Keep the bottom of the frame facing uphill as well.
    // A steeper angle looks back over the drop and beyond loaded terrain.
    // For biome surveys the target is a single surface column. Where
    // the sides of the ridge fall away, shorten the distance to that
    // column before taking any frames. Keep both original views available
    // if the closer line of sight or its margin intersects terrain.
    const length=Math.hypot(east,south);
    const views=[[6,6],[8,7]];
    if (close) {
        const distance=back=>Math.hypot(Math.round(back*east/length),Math.round(back*south/length));
        // When the near margin meets the slope, try a steeper sightline
        // from the original six-block height. Keep both frame edges uphill
        // after rounding the camera to a block center.
        const middle=distance(5);
        if (middle<distance(6) && Math.atan2(6.62,middle)*180/Math.PI<55) views.unshift([6,5]);
        const d=distance(3.6);
        // Integer rounding can turn the 4-block view past the vertical
        // at the bottom edge. Use the next safe baseline in that case.
        views.unshift(Math.atan2(4.62,d)*180/Math.PI<55 ? [4,3.6] : [5,4.4]);
    }
    return views.map(([rise,back])=>{
        const scale=back/length;
        const dx=Math.round(east*scale),dz=Math.round(south*scale);
        const yaw=Math.atan2(-dx,dz)*180/Math.PI;
        const feet=[x-dx,y+rise,z-dz];
        const pitch=Math.atan2(rise+0.62,Math.hypot(dx,dz))*180/Math.PI;
        const checks=[feet,[feet[0],feet[1]+2,feet[2]]];
        // Probe the cells between the spectator's eye and the top face.
        // The last sample lies above that face, never inside the target.
        const steps=4*(rise+1);
        for (let n=0;n<steps;n++) {
            const fraction=1-n/steps;
            const at=[Math.floor(x+.5-dx*fraction),y+1+Math.floor((rise+.62)*fraction),
                Math.floor(z+.5-dz*fraction)];
            if (!checks.some(p=>p.every((v,i)=>v===at[i]))) checks.push(at);
        }
        return {feet,yaw,pitch,checks};
    });
}

export function cameraReadings(options,blocks) {
    if (blocks.length!==options.reduce((n,o)=>n+o.checks.length,0)) throw Error("Incomplete camera survey");
    let offset=0;
    return options.map(view=>{
        const ids=blocks.slice(offset,offset+view.checks.length);
        offset+=ids.length;
        return {...view,ids,clear:ids.every(id=>/^minecraft:(?:air|cave_air|void_air)$/.test(id))};
    });
}

// The center ray can be clear while a neighboring trunk or cliff covers
// the edge of the lens. Check the near field before choosing a viewpoint.
// Keep all original sightline cells, including the low ones near the target.
export function cameraMargin(view) {
    const [x,y,z]=view.feet,cells=new Map();
    const include=at=>cells.set(at.join(","),at);
    for (const at of view.checks) include(at);
    for (let h=y+2;h>=y-4;--h) {
        const row=view.checks.filter(p=>p[1]===h);
        const radius=h>=y?1:2;
        for (const [a,,b] of row.length?row:[[x,h,z]]) {
            for (let dx=-radius;dx<=radius;dx++) for (let dz=-radius;dz<=radius;dz++)
                include([a+dx,h,b+dz]);
        }
    }
    return {...view,checks:[...cells.values()]};
}

// Multiple candidate views often occupy the same column. Read each cell
// once in one browser evaluation and retain every result for each view.
export async function surveyCameras(driver,options) {
    const cells=[],known=new Map();
    const indices=options.flatMap(view=>view.checks.map(at=>{
        const key=at.join(",");
        if (!known.has(key)) known.set(key,cells.push({at})-1);
        return known.get(key);
    }));
    const observed=await driver.ev("("+clientBlocks+")("+JSON.stringify(cells)+")");
    if (!Array.isArray(observed) || observed.length!==cells.length)
        throw Error("Incomplete camera observations");
    return cameraReadings(options,indices.map(i=>observed[i]));
}

// If two consecutive overview images have a hole near an edge, look
// toward it once to request the missing sections from the normal renderer.
// Always return to the exact original pose. The intermediate view cannot
// count as a replacement frame.
export function edgeRotation(view,stats) {
    const {width:w,height:h}=stats;
    const bounds=stats.sky?.largest>=128?stats.sky.bounds:stats.bounds;
    if (![w,h].every(n=>Number.isSafeInteger(n)&&n>0) ||
        !Array.isArray(bounds) || bounds.length!==4 || !bounds.every(Number.isFinite)) return;
    const [l,t,r,b]=bounds;
    if (l<0 || r>w || t<0 || b>h || l>=r || t>=b) return;
    const dx=(l+r-w)/h,dy=(h-t-b)/h;
    if (Math.hypot(dx,dy)<.35) return;
    const rad=Math.PI/180,angle=view.pitch*rad;
    const forward=Math.cos(angle)+dy*Math.sin(angle),down=Math.sin(angle)-dy*Math.cos(angle);
    const yaw=(view.yaw??0)+Math.atan2(dx,forward)/rad;
    const pitch=Math.atan2(down,Math.hypot(forward,dx))/rad;
    if (!Number.isFinite(pitch) || !Number.isFinite(yaw)) return;
    return {yaw,pitch};
}

async function confirmCamera(driver,pos,pitch,yaw,timeout) {
    const target=travelTarget(...pos);
    await driver.waitEv(`((p,x,y,z,pitch,yaw)=>p && Math.hypot(p.x-x,p.y-y,p.z-z)<0.25 &&
        Math.abs(p.pitch-pitch)<0.05 && Math.abs((p.yaw-yaw)-360*Math.round((p.yaw-yaw)/360))<0.05)
        (EaglerMods.getState().player,${pos[0]+0.5},${pos[1]},${pos[2]+0.5},${pitch},${yaw})`,
        timeout,"surface camera position");
    if (!await driver.ask(target.atBlock,timeout)) throw Error("Server camera position mismatch");
}

export async function inspectEdge(driver,view,stats,until,now=Date.now) {
    const turn=edgeRotation(view,stats);
    if (!turn || until-now()<10000) return;
    const home={yaw:view.yaw??0,pitch:view.pitch};
    const rotate=async ({yaw,pitch})=>{
        await driver.chat("/tp @s ~ ~ ~ "+yaw+" "+pitch);
        await confirmCamera(driver,view.feet,pitch,yaw,Math.max(1000,Math.min(10000,until-now())));
    };
    await rotate(turn);
    await driver.sleep(900);
    await rotate(home);
    return {feet:view.feet,turn,home};
}

// A matched floor may be well below the roof that fills the overview.
// On level terrain, reserve space above nearby confirmed template columns.
// Center this view so its far edge stays within the sampled neighborhood.
export function roofOverview([x,,z],height,neighbors,comparisons) {
    if (!comparisons?.length || neighbors.length!==4 || neighbors.some(c=>!c.at)) return [];
    const levels=neighbors.map(c=>c.at[1]);
    if (Math.max(height,...levels)-Math.min(height,...levels)>=8) return [];
    let top=height;
    for (const {at:[a,y,b]} of detailSources(comparisons)) {
        if (Math.abs(a-x)<=8 && Math.abs(b-z)<=8) top=Math.max(top,y);
    }
    if (top-height<4 || top-height>18) return [];
    const y=Math.min(top+16,height+24);
    return [{feet:[x,y,z],pitch:90,roof:top,
        checks:Array.from({length:9},(_,i)=>[x,y+2-i,z])}];
}

// A matched floor inside a hillside building may be well below its roof.
// If every uphill ray hits a block, estimate the exposed height using the
// previously probed center column. The raised rays require their own full
// clearance survey. Keep all failed probes and select before taking photos.
export function raisedSightlines(focus,views,count) {
    const uphill=views.slice(0,count);
    if (!count || uphill.some(v=>v.clear)) return [];
    const [x,y,z]=focus,known=new Map();
    for (const {checks,ids} of views) checks.forEach(([a,h,b],i)=>{
        if (x===a && z===b) known.set(h,ids[i]);
    });
    const air=id=>/^minecraft:(?:air|cave_air|void_air)$/.test(id);
    const roof=Math.max(...[...known].filter(([,id])=>id && !air(id)).map(([h])=>h));
    if (roof<y+4 || roof>y+18 || !air(known.get(roof+1))) return [];
    const lift=([a,h,b])=>[a,h+roof-y,b];
    return uphill.map(v=>({feet:lift(v.feet),pitch:v.pitch,yaw:v.yaw,roof,checks:v.checks.map(lift)}));
}

// Daylight is explicit setup for surface photography only. Never stop the
// clock, change the weather, or retry a failed image with different light.
export async function prepareDaylight({ev,chat,waitLog,log,waitEv}) {
    const clock="EaglerMods.getState().dayTime";
    const before=await ev(clock);
    if (!Number.isSafeInteger(before) || before<0) throw Error("Missing survey clock");
    if (before%24000>=1200 && before%24000<=9600) return {before};
    const mark=log.length;
    await chat("/time set 6000");
    const i=await waitLog(/\[CHAT\] Set minecraft:overworld to 6000 tick\(s\)$/,30000,"daylight",mark);
    const after=await waitEv("((t)=>Number.isSafeInteger(t) && t>=6000 && t<8000 && t)("+clock+"%24000)",
        30000,"client daylight");
    if (!Number.isSafeInteger(after) || after<6000 || after>=8000 ||
        i<mark || !log[i]?.endsWith("[CHAT] Set minecraft:overworld to 6000 tick(s)"))
        throw Error("Survey daylight not confirmed");
    return {before,reply:log[i],after};
}

async function openCamera(driver,focus,height,visit) {
    const world=surveyWorld(driver.log);
    visit.cameraTerrain=viewPoints(world,focus,visit.dimension);
    const slopes=nearbyColumns(world.chunks,focus,visit.dimension);
    const uphill=hillsideCameras(focus,height,slopes,visit.kind==="biome");
    if (uphill.length) visit.slopes=slopes;
    const roof=roofOverview(focus,height,visit.cameraTerrain,visit.comparisons);
    const options=[...uphill,...roof,...surfaceCameras(focus,height,visit.cameraTerrain)];
    visit.cameras=await surveyCameras(driver,options.map(cameraMargin));
    const raised=raisedSightlines(focus,visit.cameras,uphill.length);
    if (raised.length) visit.cameras.splice(uphill.length,0,...await surveyCameras(driver,raised));
    const best=visit.cameras.find(o=>o.clear);
    if (!best) return null;
    const yaw=best.yaw??0;
    const pos=await travelLoaded(driver,...best.feet,best.pitch,{yaw});
    await confirmCamera(driver,pos,best.pitch,yaw,30000);
    return pos;
}

export async function confirmDetail(driver,view,underground) {
    if (view.offset || underground || view.additional) {
        const condition="block "+view.at.join(" ")+" "+view.id;
        if (!await driver.ask(condition)) throw Error("Server detail block changed");
        view.serverBlock=condition;
    }
    if (view.additional) {
        const current=await driver.ev(`(${clientBlocks})(${JSON.stringify([{at:view.at}])})`);
        if (current?.length!==1 || current[0]!==view.id) throw Error("Client detail block changed");
        await driver.waitEv(`(${placementProbe})(${view.at.join(",")}).layers`,30000,"detail section");
        view.layers=true;
    }
}

async function closeView(driver,visit,label,surface) {
    const view = visit.interior || await pieceView(driver,visit);
    if (!view) return;
    visit.closeView = view;
    await travelLoaded(driver,...view.feet,90);
    const target = travelTarget(...view.feet);
    await driver.waitEv(`((p,x,y,z)=>Math.hypot(p.x-x,p.y-y,p.z-z)<0.3 && p.pitch>88)
        (EaglerMods.getState().player,${view.feet[0]+0.5},${view.feet[1]},${view.feet[2]+0.5})`,
        30000,"close view of " + view.id);
    if (!await driver.ask(target.atBlock)) throw Error("Server camera position mismatch");
    if (visit.underground) {
        await driver.waitEv(`(${placementProbe})(${view.at.join(",")}).layers`,30000,"underground detail section");
        view.layers=true;
    }
    await confirmDetail(driver,view,visit.underground);
    await driver.sleep(2200);
    if (surface) await captureSurface(driver,label,visit.detailFrames={});
    else await driver.shot(label);
}

// WORLD_SURFACE in a dimension with a ceiling can be solid bedrock. The
// observation must happen inside the terrain, within sight of a real floor.
function ceilingInfo(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const type=r.invokeVirtual(level,"dimensionType","()Lnet/minecraft/world/level/dimension/DimensionType;",[]);
    return r.invokeVirtual(type,"hasCeiling","()Z",[]) ? {min:r.invokeVirtual(level,"getMinY","()I",[])} : null;
}

export function floorViews(x,min,z,column) {
    const options=[];
    let gap=0;
    for (let i=column.length-1;i>=0;i--) {
        const id=column[i];
        if (id==="minecraft:air" || id==="minecraft:cave_air") { ++gap; continue; }
        if (id && id!=="minecraft:void_air" && gap>=5)
            options.push({id,at:[x,min+i,z],feet:[x,min+i+Math.min(8,gap-2),z],gap});
        gap=0;
    }
    return options.sort((a,b)=>b.gap-a.gap);
}

async function interiorBiome(driver,visit,min) {
    const {x,z,id}=visit.location;
    const count=visit.center.height-min;
    if (count<6 || count>4096) return;
    for (const [cx,cz] of [[x,z],[x+7,z],[x,z-7],[x-7,z],[x,z+7]]) {
        const samples=Array.from({length:count},(_,i)=>({at:[cx,min+i,cz]}));
        const column=await driver.ev(`(${clientBlocks})(${JSON.stringify(samples)})`);
        for (const view of floorViews(cx,min,cz,column)) {
            const y=view.feet[1];
            const terrain=await driver.ev(`(${sampleTerrain})(${cx},${cz},0,undefined,${y})`);
            if (terrain.observed[0]?.[0]!==id) continue;
            view.terrain=terrain;
            view.biome=await driver.ask("biome "+view.feet.join(" ")+" "+id);
            view.block=await driver.ask("block "+view.at.join(" ")+" "+view.id);
            if (!view.biome || !view.block) throw Error("Interior biome or floor differs on server");
            return view;
        }
    }
}

// Get a real, visible section from the sampled biome. Ground cover can change
// after generation, so retain the original samples as well as current states.
async function checkSurfaces(driver, samples, visit) {
    if (!samples.length) return null;
    const states = await driver.ev(`(${clientBlocks})(${JSON.stringify(samples)})`);
    const records = visit.ground = samples.map((s,i)=>({...s,observed:states[i]}));
    const matching = records.filter(s=>s.id===s.observed);
    const namespace = visit.location.id.split(":")[0];
    const sample = matching.find(s=>s.id.startsWith(namespace+":")) || matching[0];
    if (!sample) return null;
    sample.confirmed = await driver.ask("block " + sample.at.join(" ") + " " + sample.id);
    if (!sample.confirmed) throw Error("Biome surface differs on server");
    return sample.at;
}

// The server can tick the destination before a single chunk reaches the
// client. Track the actual cache, not the spectator position or an empty
// fallback chunk. Require the complete 5x5 survey within one world budget.
export async function terrainSurvey(driver,visit,found,dimension,now=Date.now) {
    const {x,z}=found;
    const start=now(),end=start+driver.worldMs;
    const history=visit.delivery=[];
    const required=new Set();
    for (let cx=(x-18)>>4;cx<=((x+18)>>4);cx++) {
        for (let cz=(z-18)>>4;cz<=((z+18)>>4);cz++) required.add(cx+","+cz);
    }
    const script=`(${sampleTerrain})(${x},${z},16,undefined,${found.y ?? 80})`;
    let lastKey,center,sample,structure;
    do {
        const events=surveyWorld(driver.log);
        center=events.chunks.find(c=>c.dimension===dimension && c.x===(x>>4) && c.z===(z>>4));
        if (visit.kind==="structure") structure=nearbyStart(events,found,dimension);
        sample=await driver.ev(script);
        if (!sample || !Number.isSafeInteger(sample.samples) || !Number.isSafeInteger(sample.pending) ||
                sample.samples<0 || sample.pending<0 || sample.samples+sample.pending!==25)
            throw Error("Incomplete terrain survey response");
        const elapsed=now()-start;
        if (!Array.isArray(sample.chunks) || sample.chunks.length!==required.size ||
                sample.chunks.some(c=>!required.has(c.key) || typeof c.loaded!=="boolean") ||
                new Set(sample.chunks.map(c=>c.key)).size!==required.size)
            throw Error("Incomplete terrain cache report");
        const generated=new Set(events.chunks.filter(c=>c.dimension===dimension &&
            required.has(c.x+","+c.z)).map(c=>c.x+","+c.z));
        const missing=sample.chunks.filter(c=>!c.loaded).map(c=>c.key);
        const progress={server:generated.size,client:required.size-missing.length,missing,
            pending:sample.pending,start:!!structure,center:!!center};
        const key=JSON.stringify(progress);
        if (lastKey!==key || elapsed-history.at(-1).elapsed>=15000) {
            history.push({elapsed,...progress});
            lastKey=key;
        }
        visit.terrain=sample;
        visit.center=center;
        if (now()>end) break;
        if (center && !sample.pending && !missing.length && (visit.kind==="biome" || structure))
            return {center,sample,structure};
        const remaining=end-now();
        if (remaining<=0) break;
        await driver.sleep(Math.min(1000,remaining));
    } while (now()<end);
    throw Error("Incomplete generated terrain at "+visit.query+" after "+(now()-start)+"ms");
}

// Locate is a search, not proof of generation. Travel to the result, wait for
// real chunks, then compare the client biome or a generated structure start.
export async function visitWorld(driver, targets, results, templates, daylight=false) {
    const {chat,ask,log,waitLog,sleep,ev,waitEv,shot,key,worldMs} = driver;
    const unresolved = [];
    await chat("/gamemode spectator");
    for (const {kind,query,origin} of targets) {
        const visit = origin ? {kind,query,origin} : {kind,query};
        results.push(visit);
        const mark = log.length;
        if (kind === "dimension") {
            await chat("/execute in " + query + " run tp @s 8.5 120 8.5 0 85");
            await waitEv("EaglerMods.getState().dimension===" + JSON.stringify(query),worldMs,"entering " + query);
            visit.dimension = await ev("EaglerMods.getState().dimension");
            visit.loaded = await travelLoaded(driver,8,120,8,85,{transition:visit});
            await waitEv(driver.inWorld,worldMs,"active destination world");
            visit.arrived=await ask(travelTarget(8,120,8).atBlock);
            if (!visit.arrived) throw Error("Wrong server position after dimension change");
            visit.confirmed = await ask("dimension " + query);
            if (!visit.confirmed) throw Error("Wrong server dimension for " + query);
            await shot("dimension-" + results.length);
            continue;
        }
        await chat(locateCommand(visit));
        const index = await waitLog(/\[CHAT\] (?:The nearest |Could not find |There is no |Can't find |Unknown |Invalid |Expected )/,
            worldMs, "locating " + query, mark);
        visit.response = log[index];
        // A negative server reply has no movement side effects. Keep it as
        // a failed target and check later queries from the same position.
        if (/\[CHAT\] Could not find /.test(visit.response)) {
            visit.error = "No nearby " + query;
            unresolved.push(query);
            continue;
        }
        const found = visit.location = locateResult(visit.response);
        if (!query.startsWith("#") && found.id !== query) throw Error("Unexpected locate result for " + query);
        const {x,z} = found;
        if (origin && (x!==origin[0] || z!==origin[1])) throw Error("Server returned a different structure position for "+query);
        visit.loaded = await travelLoaded(driver,x,found.y ?? 100,z,85);
        const dimension = await ev("EaglerMods.getState().dimension");
        visit.dimension = dimension;
        const {center,sample,structure}=await terrainSurvey(driver,visit,found,dimension);
        if (kind === "biome") {
            const match = sample.observed.find(([id]) => id === found.id);
            if (!match) throw Error("Located biome missing from client samples at " + query);
            visit.confirmed = await ask("biome " + match[1].join(" ") + " " + found.id);
            if (!visit.confirmed) throw Error("Located biome differs on the server at " + query);
        } else {
            visit.start = structure;
            if (!structure) throw Error("No generated structure start matching " + found.id);
        }
        // Take an unobstructed view above the natural surface. Never place or
        // replace a block here. A start alone cannot establish visual fidelity.
        // A bounding box may include air over an entire village. Check a
        // recorded surface block or a matched piece, never empty sky.
        let focus = surfaceBlock(center);
        if (kind === "biome")
            focus = await checkSurfaces(driver,surfacePoints(surveyWorld(log),found,dimension),visit) || focus;
        if (templates && structure) {
            let match;
            try {
                match = await compareTemplates(driver,structure,templates,visit.comparisons=[]);
            } catch (error) {
                if (!(error instanceof BlockMismatch)) throw error;
                visit.error = error.message;
                // Keep collecting the remaining views. A mismatch always
                // leaves this visit unresolved, even on a subsequent match.
            }
            if (match) focus = match;
            else unresolved.push(query);
        }
        const ceiling=await ev(`(${ceilingInfo})()`);
        const voidCenter=/^minecraft:(?:air|void_air|cave_air)$/.test(center.surface);
        if (ceiling) {
            visit.ceiling=ceiling;
            visit.interior=kind==="biome" ? await interiorBiome(driver,visit,ceiling.min) :
                visit.comparisons && await pieceView(driver,visit);
            if (visit.interior) focus=visit.interior.at;
            else unresolved.push("no visible interior at "+query);
        }
        if (voidCenter && focus[1]===center.height) {
            // A biome search can find empty sky at the edge of an island.
            // Keep the failed observation and continue other searches.
            visit.error="No observed surface at "+query;
            unresolved.push(query);
            await shot("void-"+results.length);
            continue;
        }
        visit.renderAt = focus;
        const height = Math.max(center.height,focus[1]);
        const aboveGround = dimension==="minecraft:overworld" && focus[1]>=center.height-16;
        const surface = aboveGround && !visit.interior && !voidCenter;
        const surfaceView = kind==="structure" && aboveGround;
        if (dimension==="minecraft:overworld" && !ceiling && !aboveGround && visit.comparisons) {
            visit.underground=await caveOverview(driver,visit.comparisons);
            if (!visit.underground) {
                unresolved.push("no clear underground overview at "+query);
                await shot("obstructed-"+results.length);
                continue;
            }
        }
        const inside=visit.interior || visit.underground;
        visit.view = inside ? await travelLoaded(driver,...inside.feet,68) :
            surface ? await openCamera(driver,focus,height,visit) :
            await travelLoaded(driver,focus[0],height+16,focus[2]-9,60);
        if (!visit.view) {
            unresolved.push("no unobstructed camera at "+query);
            await shot("obstructed-"+results.length);
            continue;
        }
        if (daylight && surface && surfaceView) visit.daylight=await prepareDaylight(driver);
        const renderEnd = Date.now()+Math.min(worldMs,surfaceView?120000:40000);
        do {
            if (surfaceView) visit.surroundings = viewPoints(surveyWorld(log),focus,dimension);
            const neighbors = visit.underground ? [visit.underground] : visit.interior ? [] : surfaceView ? visit.surroundings.filter(s=>s.at) :
                (visit.ground || []).filter(s=>s.id===s.observed);
            const checks = [focus,...neighbors.map(s=>s.at)];
            const [render,...sections] = await ev(`(${JSON.stringify(checks)}).map(p=>(${placementProbe})(...p))`);
            visit.render = render;
            neighbors.forEach((s,i)=>{s.layers=sections[i].layers;});
            if (render.layers && sections.every(s=>s.layers) && !visit.surroundings?.some(s=>s.pending)) break;
            await sleep(1000);
        } while (Date.now()<renderEnd);
        if (!visit.render.layers) unresolved.push("render section at " + query);
        if (visit.underground && !visit.underground.layers) unresolved.push("underground camera section at "+query);
        if (visit.surroundings?.some(s=>!s.empty && !s.layers)) unresolved.push("surrounding terrain at " + query);
        await sleep(2200);
        await key("F1","F1",112);
        await sleep(800);
        if (surface) {
            await waitForColumns(driver,focus,visit.cacheChecks=[]);
            visit.rendererBefore=await surveyRenderer(driver,focus,dimension);
            const pose=visit.cameras.find(o=>o.clear);
            await captureSurface(driver,"visit-"+results.length,visit.overviewFrames={},Date.now,
                (stats,until)=>inspectEdge(driver,pose,stats,until));
            if (visit.overviewFrames.frames.some(frame=>!frame.clear))
                visit.rendererAfter=await surveyRenderer(driver,focus,dimension);
            if (!visit.overviewFrames.complete) unresolved.push("check terrain image at "+query);
        } else await shot("visit-" + results.length);
        if (visit.comparisons) {
            await closeView(driver,visit,"detail-" + results.length,surfaceView);
            if (visit.detailFrames?.complete===false) unresolved.push("check detail image at "+query);
            const {structures}=surveyWorld(log);
            for (const piece of visit.comparisons)
                piece.overlaps=sampleOverlaps(structure,structures,piece.samples);
        }
        await key("F1","F1",112);
        // The heightmap sentinel for an empty column lies outside the world.
        // There must already be actual ground or template evidence nearby.
        visit.surfaceAt = voidCenter ? [center.x*16+8,found.y ?? 80,center.z*16+8] : surfaceBlock(center);
        visit.surface = await ask("block "+visit.surfaceAt.join(" ")+" "+center.surface);
        if (!visit.surface) throw Error("Generated surface block differs at " + query);
    }
    if (unresolved.length) throw new FeatureFailure("Insufficient world evidence for " + unresolved.join(", "));
}
