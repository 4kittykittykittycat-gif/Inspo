import test from "node:test";
import assert from "node:assert/strict";
import {playActivity,handlerHints,briefActions,inspectActions,referenceSamples,combineReferences} from "./inspect_actions.mjs";

test("combine reference searches by target and phase without carrying observations",()=>{
    const first={corpus:"lock",targets:{a:{interactionMethods:["x","y"],stages:{gameplay:"passed"},
        observation:"old",evidence:"build/old"},b:{methods:["x"]}}};
    const next={corpus:"lock",targets:{a:{interactionMethods:["y","z"],serverPlayMethods:["x"]},
        b:{interactionMethods:["x"]},c:{stages:{gameplay:"passed"}}}};
    const original=structuredClone([first,next]);
    const terms=combineReferences([first,next,first],"lock");
    assert.deepEqual({...terms},{a:{interactionMethods:["x","y","z"],serverPlayMethods:["x"]},
        b:{methods:["x"],interactionMethods:["x"]}});
    assert.deepEqual([first,next],original);
    const r=referenceSamples(["a","b","c","d"],{interactions:{methods:{x:8,y:2}}},terms);
    assert.equal(r.requested,6);
    assert.equal(r.found,3);
    assert.equal(r.missing,3);
    assert.deepEqual(r.firstMissing,{slug:"a",phase:"interactions",method:"z"});
    assert.deepEqual(r.withoutRequests,["c","d"]);
    assert.ok(r.searches.some(q=>q.slug==="a" && q.phase==="serverPlay" && q.method==="x" && !q.samples));
});

test("all reference inputs need a matching lock and independently valid method lists",()=>{
    const valid={corpus:"lock",targets:{a:{methods:["one"]}}};
    for (const invalid of [null,{...valid,corpus:"other"},{corpus:"lock",targets:{}},
        {corpus:"lock",targets:[]},{corpus:"lock",targets:{a:null}}])
        assert.throws(()=>combineReferences([valid,invalid],"lock"));
    for (const names of [["one","one"],[1],[""],null,"x"])
        assert.throws(()=>combineReferences([valid,{corpus:"lock",targets:{a:{methods:names}}}],"lock"),/Invalid method/);
});

test("key evidence requires the active change, recovery, unambiguous key and all three views",()=>{
    const spec={kind:"zoom",binding:"example.zoom",toggle:false};
    const trial={...spec,before:70,active:30,restored:70,letter:"Z",confirmed:true};
    const run={mappingCount:1,bindings:[{name:spec.binding,code:"key.keyboard.z",unbound:false}],trials:[trial]};
    const report={name:"demo",check:{keyTrials:[spec]},interactions:{keyTrials:run}};
    const shots=["before","active","restored"].map(k=>"demo-input-1-"+k+".jpg");
    const audit=()=>inspectActions(report,shots).keyTrials[0].gaps;
    assert.deepEqual(audit(),[]);
    trial.active=68;
    trial.restored=30;
    trial.confirmed=false;
    run.bindings.push({...run.bindings[0],name:"example.other"});
    run.mappingCount++;
    shots.pop();
    assert.deepEqual(audit(),["unresolved key trial","survival and target","demo-input-1-restored.jpg"]);
    run.bindings.pop();
    run.mappingCount--;
    assert.deepEqual(audit().slice(0,2),["active","restored"]);
    run.trials=[];
    assert.ok(audit().includes("requested key trial"));
});

test("reference searches are phase-specific, count fresh positive samples and import no verdicts",()=>{
    const profiles={join:{methods:{f:5,g:2}},serverPlay:{methods:{h:1}},server:{methods:{i:0,j:"2"}}};
    const reference={a:{methods:["f"],interactionMethods:["g"],stages:{gameplay:"passed"}},
        b:{serverMethods:["i","j","toString"],serverPlayMethods:["h"]},extra:{methods:["g"]}};
    const samples=referenceSamples(["a","b","new"],profiles,reference);
    assert.equal(samples.requested,6);
    assert.equal(samples.found,2);
    assert.equal(samples.missing,4);
    assert.deepEqual(samples.firstMissing,{slug:"a",phase:"interactions",method:"g"});
    assert.deepEqual(samples.withoutRequests,["new"]);
    assert.deepEqual(samples.searches[0],{slug:"a",phase:"join",method:"f",samples:5});
    assert.deepEqual(samples.searches.at(-1),{slug:"b",phase:"serverPlay",method:"h",samples:1});
    assert.throws(()=>referenceSamples(["a"],profiles,{a:{methods:["f","f"]}}),/Invalid/);
});

test("renamed handlers are separate same-owner hints and never counted as hits",()=>{
    const file="demo.jar",target="example/Screen",slug="example";
    const prior=target+".handler$abc000$example$init";
    const name="handler$bde000$example$init",current=target+"."+name;
    const merged={mixin:"demo/ScreenMixin",target,method:name+"()V"};
    const lock={targets:{p:{slug,versions:["id"]}},files:{id:{filename:file,projectId:"p",sha256:"digest"}}};
    const mod={file,archiveChecked:true,registered:1,missing:[],errors:[],merged:[merged]};
    const run={archives:{[file]:"digest"},clientLoader:[mod]};
    const profiles={interactions:{methods:{[current]:28}}};
    const reference={[slug]:{interactionMethods:[prior,"example/Controls.missing"]}};
    const samples=referenceSamples([slug],profiles,reference),before=structuredClone(samples);
    const result=handlerHints(samples,lock,run,profiles);
    assert.equal(result.hintCount,1);
    assert.deepEqual(result.hints,[{slug,phase:"interactions",method:prior,current,samples:28,
        merged:{...merged,side:"client"}}]);
    assert.equal(result.firstUnresolved.method,"example/Controls.missing");
    assert.deepEqual(samples,before);
    const brief=briefActions({attempt:{slugs:[slug]},otherImages:[],samples:{...samples,...result}});
    assert.equal(brief.samples.found,0);
    assert.equal(brief.samples.missing,2);
    assert.equal(brief.samples.hintCount,1);
    assert.ok(!("hints" in brief.samples));
    assert.ok(!("searches" in brief.samples));

    const check=(r,p=profiles)=>assert.deepEqual(handlerHints(samples,lock,r,p),{});
    check({...run,archives:{[file]:"changed"}});
    check({...run,clientLoader:[],serverLoader:[mod]});
    check({...run,clientLoader:[{...mod,file:"other.jar"}]});
    check({...run,clientLoader:[{...mod,merged:[merged,{...merged,method:name+"(I)V"}]}]});
    check({...run,clientLoader:[{...mod,merged:[{...merged,target:"example/Controls"}]}]});
    check(run,{join:profiles.interactions});
    check(run,{interactions:{methods:{[current]:0}}});
    check(run,{interactions:{methods:{[current]:1.5}}});
    assert.throws(()=>handlerHints(samples,lock,{...run,clientLoader:[{...mod,errors:["error"]}]},profiles),
        /Unconfirmed merged/);
});

test("adapter and world creation searches cannot use a later sample",()=>{
    const reference={loader:{startupMethods:["build","play"],createMethods:["world","build"]}};
    const profiles={startup:{methods:{build:7}},create:{methods:{world:2}},interactions:{methods:{play:6}}};
    const result=referenceSamples(["loader"],profiles,reference);
    assert.deepEqual(result.searches.map(s=>[s.phase,s.samples]),
        [["startup",7],["startup",undefined],["create",2],["create",undefined]]);
    assert.equal(result.missing,2);
});

test("brief view retains all counts and the first problem in each category",()=>{
    const attempt={build:"run-a",status:"failed",slugs:["a","b"],elapsedMs:1222,flags:["runtime"],issues:{x:2,y:3}};
    const packet={attempt,failures:["a","b"],missingResources:["one","two"],otherImages:["x.jpg"],
        recipes:[{sequence:1,gaps:[]},{sequence:2,gaps:["m","n"]}],animals:[],slabs:[],
        sharedSave:[{sequence:1,gaps:["world"]}]};
    const original=structuredClone(packet);
    assert.deepEqual(briefActions(packet),{build:"run-a",status:"failed",targets:2,seconds:1,flags:["runtime"],
        firstIssue:["x",2],failures:2,firstFailure:"a",missing:2,firstMissing:"one",
        rows:{recipes:2,sharedSave:1},gaps:3,firstGap:{name:"recipes",sequence:2,gap:"m"},otherImages:1});
    assert.deepEqual(packet,original);
    const runtime={errors:2,worldErrors:1,first:"failed to save chunk"};
    assert.deepEqual(briefActions({...packet,runtime}).runtime,runtime);
});
import {slabTrial} from "./slabs.mjs";

test("shared save requires a complete plan, separate platforms, one world and all return checks",()=>{
    const members=["faceStorage","market","stations"],world="One",reopened=true,disconnected=true;
    const prepared=members.map((name,i)=>({name,platform:[2,220+i*10,-9],ms:i+5}));
    const confirmed=[...members].reverse().map((name,i)=>({name,ms:14+i}));
    const shots=["pause","saved","world-list","reopened"].map(k=>"k-shared-"+k+".jpg");
    const sharedSave={members,world,reopened,disconnected,prepared,confirmed,reloadMs:7};
    const interactions={sharedSave};
    for (const {name,platform} of prepared)
        interactions[name]={sharedSave:true,world,reopened,disconnected,platform};
    const check={sharedSave:members,faceBlock:"a:b",market:{},stations:[{}]};
    const report={name:"k",check,interactions};
    const gaps=(change,files=shots)=>{
        const copy=structuredClone(report);
        change?.(copy.interactions.sharedSave,copy.interactions,copy.check);
        return inspectActions(copy,files).sharedSave[0].gaps;
    };
    assert.deepEqual(gaps(),[]);
    for (const mutate of [
        s=>s.prepared.pop(),s=>s.confirmed.shift(),s=>s.confirmed.reverse(),
        s=>s.prepared[1].platform[1]=220,s=>s.reloadMs=8,s=>s.reloadMs=-1,
        s=>s.prepared[2].ms=4,s=>s.confirmed[1].ms=12,s=>s.world="",s=>s.reopened=false,
        (_,a)=>a.market.world="Second",(_,a)=>a.stations.disconnected=false,
        (_,a)=>delete a.sharedSave,(_,a)=>delete a.faceStorage,
        (_,a,c)=>delete c.market,(_,a,c)=>delete c.sharedSave,(_,a,c)=>c.terminal={}
    ]) assert.ok(gaps(mutate).length,String(mutate));
    assert.deepEqual(gaps(null,shots.slice(1)),[shots[0]]);
});

test("a single real save must restore the requested armor and the ripe crop before harvest",()=>{
    const members=["armor","crops"],world="Mixed",status={sharedSave:true,world,reopened:true,disconnected:true};
    const prepared=members.map((name,i)=>({name,platform:[3,220+i*10,5],ms:5+i}));
    const confirmed=[{name:"crops",ms:21},{name:"armor",ms:22}];
    const check={sharedSave:members,armor:[{item:"test:boots",slot:"feet"}],
        crops:[{block:"test:crop",mature:7,reload:true}]};
    const interactions={sharedSave:{...status,members,prepared,confirmed,reloadMs:14},
        armor:{...status,platform:prepared[0].platform,pieces:[{...check.armor[0],armor:3}],initial:0,restored:3},
        crops:{...status,platform:prepared[1].platform,plots:[{...status,block:"test:crop",restored:{value:7},
            before:0,after:2,final:{value:0}}]}};
    const files=["shared-pause","shared-saved","shared-world-list","shared-reopened",
        "armor-restored","crop-1-ripe","crop-1-collected"].map(k=>"k-"+k+".jpg");
    const gaps=()=>inspectActions({name:"k",check,interactions},files).sharedSave[0].gaps;
    assert.deepEqual(gaps(),[]);
    interactions.crops.plots[0].after=0;
    interactions.armor.restored=0;
    assert.deepEqual(gaps(),["equipped armor on return","crop age and harvest on return"]);
    interactions.crops.plots[0].after=2;
    interactions.crops.plots[0].world="other";
    interactions.armor.restored=3;
    assert.deepEqual(gaps(),["crop age and harvest on return"]);
});

test("slab evidence needs both orientations, two distinct rays, exact costs and pickups",()=>{
    const spec={block:"test:slab",tool:"test:axe"},platform=[4,220,1],target=[4,220,3];
    const state=type=>"Block{test:slab}[type="+type+",waterlogged=false]";
    const hit=upper=>({layers:true,face:"NORTH",target,location:[4.5,upper?220.75:220.25,3]});
    const trial=slabTrial(platform,true);
    const first={...spec,upper:true,platform,trial,initial:"minecraft:air",before:2,placements:[
        {type:"bottom",hit:{target:[4,219,3],face:"UP"},state:state("bottom"),total:1},
        {type:"double",hit:{target,face:"UP"},state:state("double"),total:0}
    ],hit:hit(true),finalHit:hit(true),remaining:state("bottom"),confirmed:state("bottom"),
        last:hit(false),removed:"minecraft:air",pickups:[1,2],
        routes:[[{at:[4.5,220.5,3.5],total:1}],[{at:[4.5,220,3.5],total:2}]]};
    const shots=["double","single","removed"].map(k=>"demo-slab-1-"+k+".jpg");
    const inspect=(change={},files=shots)=>inspectActions({name:"demo",check:{slabs:[spec]},
        interactions:{slabs:[{...first,...change}]}},files).slabs;
    assert.deepEqual(inspect()[0].gaps,[]);
    assert.deepEqual(inspect()[0].inventory,[2,1,0,1,2]);
    assert.deepEqual(inspect()[1].gaps,["not reached"]);
    assert.equal(inspect()[1].upper,false);
    for (const change of [{upper:false},{platform:[4,220,2]},{placements:first.placements.slice(1)},
            {initial:"test:slab"},{before:1},{hit:hit(false)},{finalHit:hit(false)},
            {remaining:state("top")},{confirmed:state("double")},{last:hit(true)},{removed:undefined},
            {pickups:[2,2]},{pickups:[0,2]},{pickups:[1]},{routes:[[],[]]},
            {routes:[first.routes[1],first.routes[1]]},{tool:"test:other"}])
        assert.ok(inspect(change)[0].gaps.length,JSON.stringify(change));
    assert.deepEqual(inspect({},shots.slice(1))[0].gaps,[shots[0]]);
});

test("the input plan determines the order, outputs, costs, pairs and required images",()=>{
    const output="test:blocks",recipe={grid:[null,"test:a"],output,count:4,table:true,place:true,pair:true};
    const r={...recipe,before:3,after:7,afterUse:6,placed:true,removed:true,
        conversion:{expected:"test:bench",server:true},menu:{name:"CraftingScreen"},
        ingredientChecks:{conditions:["items entity @s inventory.1 test:a"],replies:["[CHAT] Test passed. Count: 1"]},
        preview:{id:output,count:4},received:{id:output,count:4},
        ingredients:[{index:2,id:"test:a",count:1}],floorHit:{target:[2,9,1],face:"UP"},
        blockHit:{target:[2,10,1]},removalHit:{target:[2,10,1]},
        neighbor:{at:[3,10,1],hit:{target:[3,10,1]},remaining:5,removed:true,removalHit:{target:[3,10,1]}}};
    const shots=["title","workbench-converted","recipe-1","crafted-1","built-1","pair-1","single-1","removed-1"]
        .map(s=>"demo-"+s+".jpg");
    const check={recipes:[recipe,recipe],workbenchConversion:"test:bench"};
    const inspect=(change,files=shots)=>inspectActions({name:"demo",check,interactions:{recipes:[{...r,...change}]}},files);
    const report=inspect();
    assert.deepEqual(report.otherImages,["demo-title.jpg"]);
    assert.deepEqual(report.recipes[0].inventory,[3,7,6,5]);
    assert.deepEqual(report.recipes[0].gaps,[]);
    assert.deepEqual(report.recipes[1].gaps,["not reached"]);
    for (const change of [{output:"test:other"},{menu:null},{conversion:{expected:"test:bench",server:false}},
        {after:8},{preview:{id:output,count:1}},{received:{}},{ingredients:[]},{ingredientChecks:{}},
        {floorHit:{target:[1,9,1],face:"UP"}},{afterUse:4},{neighbor:{...r.neighbor,remaining:6}},
        {neighbor:{...r.neighbor,removed:false}},{removalHit:null},{removed:false}])
        assert.ok(inspect(change).recipes[0].gaps.length);
    assert.deepEqual(inspect({},shots.slice(0,-1)).recipes[0].gaps,["demo-removed-1.jpg"]);
    const extra=inspectActions({name:"demo",check:{},interactions:{recipes:[r]}},shots);
    assert.deepEqual(extra.recipes[0].gaps,["unexpected observation"]);
    assert.equal(report.targets,undefined);
    check.recipeProgress=true;
    const empty=Array(9).fill(null),stack=["test:a",1];
    const valid={beforeReply:"[CHAT] Test passed. Count: 3",
        gridSteps:[[stack,empty,[null]],[null,empty.with(1,stack),[null]]]};
    assert.deepEqual(inspect(valid).recipes[0].gaps,[]);
    for (const change of [{beforeReply:"[CHAT] Test failed"},{gridSteps:valid.gridSteps.slice(1)},
            {gridSteps:valid.gridSteps.toReversed()},{gridSteps:[[stack,empty,[stack]],valid.gridSteps[1]]}])
        assert.ok(inspect({...valid,...change}).recipes[0].gaps.length);
});

test("an incomplete or conflicting action remains visible with all other images",()=>{
    const food={grid:["a:dough"],output:"a:bread",count:1,eat:true};
    const use={...food,before:0,after:1,remaining:0,foodBefore:4,foodAfter:4};
    const report={name:"k",check:{recipes:[food]},interactions:{recipes:[use]}};
    const notes=inspectActions(report,["k-ate-1.jpg","k-ate-11.jpg","k-armor-1.jpg"]);
    assert.ok(notes.recipes[0].gaps.includes("consumption and hunger"));
    assert.deepEqual(notes.recipes[0].images,["k-ate-1.jpg"]);
    assert.deepEqual(notes.otherImages,["k-ate-11.jpg","k-armor-1.jpg"]);
});

test("animals require the same variant, motion, UUID and confirmed pen on reload",()=>{
    const variant={component:"a:color",id:"a:green"};
    const input={type:"a:mob",egg:"a:egg",variant,water:true};
    const first={uuid:"00000000-0000-4000-b000-000000000000",id:input.type,alive:true,health:10,
        renderer:"Render",entity:"Mob",walk:0,position:[1,0,0],ticks:20,variant:variant.id,targeted:true};
    const named={...first,name:"Visitor1",ticks:30};
    const saved={named:true,floor:true,uuid:true,variant:true,water:true,
        active:{entities:true,clientLoaded:true,spectator:false,status:"ENTITY_TICKING"}};
    const cost={before:2,after:1};
    const r={...input,label:named.name,first,next:{...first,ticks:28},aim:first,tagTarget:first,
        named,spawn:true,eggCost:cost,tagCost:cost,restored:named,restoredAim:named,serverVariant:true,
        beforeSave:saved,afterSave:saved,motion:{moved:{...named,ticks:42,walk:1,position:[1,0,1]},server:true}};
    const shots=["","-moved","-restored","-named"].map(s=>"test-animal-1"+s+".jpg");
    const check={entities:[{...input,walk:true}],waitTicking:true};
    const inspect=change=>inspectActions({name:"test",check,interactions:{entities:{animals:[{...r,...change}]}}},
        shots).animals[0].gaps;
    assert.deepEqual(inspect({}),[]);
    for (const change of [{label:"Visitor2"},{tagCost:{before:2,after:2}},{walk:false},{motion:undefined},
        {motion:{...r.motion,server:false}},{motion:{server:true,moved:{...r.motion.moved,position:[1,0,0]}}},
        {restored:{...named,variant:"a:red"}},{restored:{...named,uuid:first.uuid.replace("4","9")}},
        {afterSave:{...saved,active:null}},{beforeSave:{...saved,variant:false}},
        {serverVariant:false},{next:first},{named:undefined},{tagTarget:null}]) assert.ok(inspect(change).length);
    check.walkPortraits=true;
    const motion={...r.motion,sight:r.motion.moved,after:r.motion.moved,confirmed:true};
    assert.deepEqual(inspect({motion}),[]);
    assert.ok(inspect({}).length);
    for (const fault of [{confirmed:false},{after:{...motion.after,targeted:false}},{sight:undefined}])
        assert.ok(inspect({motion:{...motion,...fault}}).length);
    delete check.walkPortraits;
    check.cameraArrivals=true;
    const swimmerViews=[first,first,named,named].map(m=>({ticks:m.ticks,uuid:m.uuid,to:m.position,frames:6,
        player:[0,220,1],arrived:[.059,220,1],attempts:1,targeted:true}));
    const trial={namedAim:named,swimmerViews};
    assert.deepEqual(inspect(trial),[]);
    assert.ok(inspect({...trial,namedAim:first}).length);
    assert.ok(inspect({...trial,swimmerViews:swimmerViews.slice(1)}).length);
    for (const change of [{uuid:"wrong"},{arrived:[.06,220,1]},{arrived:undefined},{attempts:4},
        {frames:5},{targeted:false},{ticks:24},{to:[0,0,1]}])
        assert.ok(inspect({...trial,swimmerViews:swimmerViews.with(1,{...swimmerViews[1],...change})}).length);
});

test("a single harvest leaves the other seven ripe crops and the unripe corner alone",()=>{
    const replies=Array(9).fill("1 [log] [INFO] minecraft - [System] [CHAT] Test passed");
    const ages=expected=>({expected,client:expected.map(value=>({value})),replies});
    const field={cells:Array.from({length:9},(_,i)=>[i%3-1,220,2+Math.floor(i/3)]),
        before:0,quantity:1,after:1,samples:[0,1],hit:{target:[0,220,3],layers:true},
        crop:{expected:Array(9).fill("minecraft:wheat"),blocks:Array(9).fill("minecraft:wheat"),replies},
        ripe:ages([7,7,7,7,7,7,7,7,3]),replanted:ages([7,7,7,7,0,7,7,7,3])};
    const report={name:"demo",check:{harvest:{field:"single"}},
        interactions:{harvest:{platform:[0,220,0],speed:3,restored:3,field}}};
    const shots=["before","after","collected"].map(k=>"demo-field-"+k+".jpg");
    const gaps=()=>inspectActions(report,shots).harvest[0].gaps;
    assert.deepEqual(gaps(),[]);
    field.replanted.client[8].value=0;
    assert.deepEqual(gaps(),["replanted"]);
    field.after=8;
    shots.pop();
    assert.deepEqual(gaps(),["survival pickup","demo-field-collected.jpg","replanted"]);
    report.check.harvest.tree={crouch:true,replant:true,damage:6};
    assert.equal(inspectActions(report,shots).harvest.filter(r=>r.gaps.length).length,3);
});

test("group sampled play activity by locked archive with nested origin and side intact",()=>{
    const files={a:{filename:"A.jar",projectId:"a",sha256:"A"},b:{filename:"B.jar",projectId:"b",sha256:"B"}};
    const lock={files,targets:{a:{slug:"alpha",versions:["a","b"]},b:{slug:"beta",versions:["b"]}}};
    const root={id:"a",file:"A.jar",archiveChecked:true},child={id:"one",file:"C.jar",archiveChecked:true,parent:"a"};
    const nested={id:"two",file:"D.jar",archiveChecked:true,parent:"one"};
    const merged={target:"game/View",method:"render()V",mixin:"b/Overlay"};
    const b={id:"b",file:"B.jar",archiveChecked:true,merged:[merged]};
    const run={archives:{"A.jar":"A","B.jar":"B"},clientLoader:[root,child,nested,b],serverLoader:[root],
        interactionsProfile:{sources:[{...root,classes:["a/Main"]},{...nested,classes:["c/Detail"]}]},
        serverPlayProfile:{sources:[{...root,classes:["a/Main"]}]}};
    const profiles={interactions:{methods:{"a/Main.open":2,"c/Detail.click":11,"game/View.render":5}},
        serverPlay:{methods:{"a/Main.send":17,"c/Detail.click":43}}};
    const inspect=(brief=false)=>playActivity(["alpha","beta"],lock,run,profiles,brief);
    const result=inspect();
    assert.deepEqual(result.indexed,["interactions","serverPlay"]);
    assert.deepEqual(result.targets.alpha.interactions,[
        {module:"two",method:"c/Detail.click",samples:11},{module:"a",method:"a/Main.open",samples:2}]);
    assert.deepEqual(result.targets.beta,{interactions:[{module:"b",method:"game/View.render",samples:5,mergedName:true}]});
    assert.deepEqual(result.targets.alpha.serverPlay,[{module:"a",method:"a/Main.send",samples:17}]);
    const activity=inspect(true);
    assert.deepEqual(activity.targets.alpha.interactions,{total:2,first:result.targets.alpha.interactions[0]});
    const packet={attempt:{build:"demo",slugs:["alpha","beta"],flags:["failure"],status:"failed"},
        activity,otherImages:[],failures:[{action:"bad"}]};
    assert.deepEqual(briefActions(packet).activity,activity);
    assert.equal(briefActions(packet).status,"failed");
    assert.deepEqual(briefActions(packet).flags,["failure"]);
    profiles.interactions.methods["c/Detail.click"]=0;
    assert.throws(()=>inspect(),/Invalid sample count/);
    profiles.interactions.methods["c/Detail.click"]=11;
    child.parent="two";
    assert.deepEqual(inspect().targets.alpha.interactions,[{module:"a",method:"a/Main.open",samples:2}]);
    child.parent="a";
    child.archiveChecked=false;
    assert.equal(inspect().targets.alpha.interactions.length,1);
    run.clientLoader.push({...root,id:"duplicate"});
    assert.equal(inspect().targets.alpha.interactions,undefined);
    run.archives["B.jar"]="wrong";
    assert.deepEqual(inspect().targets.beta,{});
    delete run.serverPlayProfile.sources;
    assert.deepEqual(inspect().indexed,["interactions"]);
    assert.deepEqual(inspect().targets.alpha,{});
});
