import test from "node:test";
import {createServer} from "node:http";
import assert from "node:assert/strict";
import {existsSync,mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {cachedHash,digest,resolvePack,schedule,selectPacks,versionConflicts} from "./batch_plan.mjs";
import {checkIdentity,makePacket} from "./collect_case.mjs";
import {costReport} from "./profile_report.mjs";
import {checkServer,executePack,play,freezeDriver,resumePack,selectRun,validateInputs} from "./run_packs.mjs";
import {distribution} from "./evidence.mjs";
import {includeAttempts,readAttempt} from "./attempts.mjs";

test("local verification checks every response again, including late chunks",async t=>{
    const files=["index.html","webcraft-version.json","minecraft-web-jvm-translator.js",
        "minecraft-web-jvm-bridge.js","wasm-gc/classes263m.wasm"];
    const site={root:"build/test"},hits=new Map(),a=Buffer.alloc(128*1024,63);
    const hashes=new Map(files.map(f=>[site.root+"/"+f,digest(Buffer.concat([a,Buffer.from(f)]))]));
    let fault;
    const server=createServer((req,res)=>{
        const name=req.url.slice(1);
        hits.set(name,(hits.get(name)??0)+1);
        if (req.headers["accept-encoding"]!=="identity") return res.writeHead(400).end();
        const mode=name===files.at(-1)?fault:null;
        if (mode==="redirect") return res.writeHead(302,{Location:"/unexpected"}).end();
        if (mode==="status") res.statusCode=206;
        if (mode==="truncated") {
            res.setHeader("Content-Length",a.length+name.length+1);
            res.setHeader("Connection","close");
        }
        res.write(a);
        setImmediate(()=>res.end(mode==="different"?name.slice(0,-1)+"x":name));
    });
    await new Promise((resolve,reject)=>server.once("error",reject).listen(0,"127.0.0.1",resolve));
    t.after(()=>{server.close();server.closeAllConnections();});
    const url="http://127.0.0.1:"+server.address().port+"/?webgl";
    await checkServer(url,site,hashes);
    for (fault of ["different","redirect","status","truncated"])
        await assert.rejects(checkServer(url,site,hashes),/different site bytes|aborted|reset/i);
    assert.equal(hits.size,5);
    for (const file of files) assert.equal(hits.get(file),5);
    for (const bad of ["https://localhost/","http://example.com/",url+"#bad"])
        await assert.rejects(checkServer(bad,site,hashes),/local site/);
});

const pack={name:"a",slugs:["one","two"],options:{display:true}};
const siteUrl="http://127.0.0.1:8264/?webgl";
const input={prefix:"run",url:siteUrl,settle:5};
const file={filename:"one.jar",sha256:"2".repeat(64),sha1:"1".repeat(40)};
const files={v1:file};
const targets={first:{slug:"one",versions:["v1"]},second:{slug:"two",versions:["v1"]}};
const lock={files,targets};
const corpus={targets:Object.fromEntries(Object.entries(targets).map(([k,{slug}])=>[k,{slug,items:[file]}]))};
function tmp(t) {
    mkdirSync("build",{recursive:true});
    const path=mkdtempSync("build/batch-test-");
    t.after(()=>rmSync(path,{recursive:true,force:true}));
    return path;
}

test("pack planning validates every target and isolates driver arguments",()=>{
    const config={packs:[pack,{...pack,name:"b"},{...pack,name:"c"}],
        options:{"profile-us":5000,"profile-create":true,"inspector-pipe":true}};
    assert.deepEqual(selectPacks(config,"1/2").map(r=>r.name),["a","c"]);
    assert.deepEqual(selectPacks(config,"2/2").map(r=>r.name),["b"]);
    for (const shard of ["0/2","2/1","1/0","4/4"]) assert.throws(()=>selectPacks(config,shard));
    for (const row of [null,{...pack,name:"../output"},{...pack,slugs:["two","two"]},
            {...pack,options:{play:false}},{...pack,options:{display:true,chrome:"custom"}},
            {...pack,options:{display:true,superflat:true}},{...pack,options:{recipes:"--chrome"}}])
        assert.throws(()=>selectPacks({packs:[row]}));
    assert.throws(()=>selectPacks({packs:[pack,pack]}));
    const ctx={...input,lock,corpus,hash:()=>file.sha256};
    const job=resolvePack(selectPacks(config)[0],ctx);
    assert.equal(job.name,"a");
    assert.equal(job.build,"run-a");
    assert.deepEqual(job.archives,{"one.jar":file.sha256});
    for (const flag of ["--frame-capture","--registry-check","--canvas-capture","--display","--profile-us","--profile-create","--inspector-pipe"])
        assert.ok(job.args.includes(flag));
    assert.throws(()=>resolvePack({...pack,slugs:["unlocked"]},ctx));
    assert.throws(()=>resolvePack(pack,{...ctx,hash:()=>"corrupt"}));
    assert.throws(()=>resolvePack(pack,{...ctx,corpus:{targets:{}}}));
});

test("preflight runs real case parsers without starting Chrome or reserving output paths",t=>{
    const dir=tmp(t),jar=join(dir,"fixture.jar"),caseFile=join(dir,"case.json"),out=join(dir,"run");
    writeFileSync(jar,"fixture");
    writeFileSync(caseFile,JSON.stringify([{grid:["a:b"],output:"a:c"}]));
    const job={name:"first",archives:{"fixture.jar":digest("fixture")},args:["--name","first","--slugs",jar,
        "--chrome","missing-browser","--out",out,"--recipes",caseFile]};
    validateInputs(job);
    assert.throws(()=>validateInputs({...job,archives:{}}),/Driver inputs differ/);
    writeFileSync(caseFile,JSON.stringify([{grid:["a:b"],output:"a:b"}]));
    assert.throws(()=>validateInputs(job),/Invalid crafting test/);
    assert.equal(existsSync(out),false);
});

test("timings spread long jobs across shards and never remove unmeasured jobs",()=>{
    const plan={packs:["a","b","c","d","e"].map(name=>({...pack,name}))};
    const timings={a:12,b:1,c:10,d:2};
    const first=selectPacks(plan,"1/2",timings);
    const second=selectPacks(plan,"2/2",timings);
    assert.deepEqual(first.map(r=>r.name),["a","d","b"]);
    assert.deepEqual(second.map(r=>r.name),["c","e"]);
    const all=selectPacks(plan);
    for (let n=1;n<=all.length;n++) {
        const got=Array.from({length:n},(_,i)=>selectPacks(plan,(i+1)+"/"+n,timings));
        assert.ok(got.every(g=>g.length>0));
        assert.deepEqual(got.flat().sort((a,b)=>a.name.localeCompare(b.name)),all);
    }
    for (const bad of [null,{},[],{a:NaN},{a:0},{a:-1},{a:"100"},{other:25}])
        assert.throws(()=>selectPacks(plan,"1/1",bad));
});

test("concurrency is bounded and a stop request drains only active jobs",async()=>{
    for (const cap of [1,2,3,9]) {
        const calls=[], rows=[1,2,3,4,5];
        let peak=0,active=0;
        const n=await schedule(rows,cap,async i=>{
            calls.push(i);
            peak=Math.max(peak,++active);
            await new Promise(resolve=>setImmediate(resolve));
            active--;
        });
        assert.deepEqual(calls,rows);
        assert.equal(n,5);
        assert.equal(peak,Math.min(cap,5));
        assert.equal(active,0);
    }
    let stop=false;
    assert.equal(await schedule([1,2,3,4],2,async()=>{
        await new Promise(resolve=>setImmediate(resolve));
        stop=true;
    },()=>stop),2);
    await assert.rejects(schedule([],0,()=>{}));
});

test("bound expensive starts while overlapping gameplay and release each slot once",async()=>{
    for (const cap of [1,2]) {
        const rows=Array.from({length:14},(_,i)=>i);
        const calls=[];
        let boot=0,peak=0,live=0,total=0;
        const step=()=>new Promise(resolve=>setImmediate(resolve));
        const done=await schedule(rows,4,async (row,entered)=>{
            calls.push(row);
            peak=Math.max(peak,++boot);
            total=Math.max(total,++live);
            await step();
            boot--;
            entered();
            entered();
            for (let i=0;i<5;i++) await step();
            live--;
        },undefined,cap);
        assert.deepEqual(calls,rows);
        assert.equal(done,rows.length);
        assert.equal(peak,cap);
        assert.equal(total,4);
        assert.equal(live,0);
    }
    for (const n of [0,3,1.1,NaN]) await assert.rejects(schedule([],2,()=>{},undefined,n),/startup-jobs/);
});

test("a stop while launches are waiting never claims a queued pack",async()=>{
    const calls=[];
    let stop=false;
    const count=await schedule([1,2,3,4],3,async (id,entered)=>{
        calls.push(id);
        await Promise.resolve();
        stop=true;
        entered();
    },()=>stop,1);
    assert.deepEqual(calls,[1]);
    assert.equal(count,1);
});

test("an early exception drains other workers and rechecked jobs need no signal",async()=>{
    const calls=[];
    await assert.rejects(schedule([1,2,3],3,async id=>{
        calls.push(id);
        if (id===1) throw Error("launch failed");
    },undefined,1),/launch failed/);
    assert.deepEqual(calls,[1,2,3]);
});

test("only the expected child releases startup and its later failure is retained",async t=>{
    const root=mkdtempSync("build/startup-test-");
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    const job={build:"pack-a",out:root,args:[]};
    writeFileSync(join(root,"live_check.mjs"),`
        console.log("world:pack-a");
        process.send("world:pack-b");
        process.send("world:pack-a");
        process.exitCode=7;
    `);
    let count=0;
    const code=await play(job,root,()=>count++);
    assert.equal(count,1);
    assert.equal(code,7);
});

test("driver and archive snapshots are deterministic and local to a batch",t=>{
    const a=tmp(t),b=tmp(t);
    assert.equal(freezeDriver(a),freezeDriver(b));
    assert.equal(freezeDriver(a,true),freezeDriver(b,true));
    writeFileSync(join(a,"screen_probe.mjs"),"// changed");
    assert.notEqual(freezeDriver(a,true),freezeDriver(b,true));
    const paths=readdirSync(a,{recursive:true});
    for (const path of ["live_check.mjs","inspector_pipe.mjs","screen_probe.mjs","probe/migrations.mjs","probe/factories.mjs"])
        assert.ok(paths.includes(path));
    const file=join(a,"f");
    writeFileSync(file,"before");
    const cache=cachedHash();
    assert.equal(cache(file),digest("before"));
    writeFileSync(file,"after");
    assert.equal(cachedHash()(file),digest("after"));
});

function setup(t) {
    const dir=tmp(t);
    const root=dir+"/site";
    mkdirSync(root+"/wasm-gc",{recursive:true});
    for (const path of ["minecraft-web-jvm-translator.js","wasm-gc/classes263m.wasm"])
        writeFileSync(root+"/"+path,path);
    const hashes=new Map(),site=distribution(root,hashes);
    const context={site,hashes,corpus:"c",directory:dir,verify:()=>{}};
    const job={...resolvePack(pack,{...input,lock,corpus,hash:()=>file.sha256}),out:dir+"/pack"};
    const loader=[{id:"one",errors:[],missing:[],archiveChecked:true}];
    const report={name:pack.name,finished:true,ok:true,worldErrors:0,errors:0,enteredWorld:true,
        site:{mode:"engine"},slugs:pack.slugs,archives:job.archives,
        clientLoader:loader,serverLoader:loader,interactions:{received:true,returned:true},
        registryCheck:{matched:true},finalRegistryCheck:{matched:true},check:{url:job.url,build:job.build,
            settle:job.settle,interact:true,frames:true,canvas:true,registryCheck:true}};
    const write=(log="",value=report)=>{
        writeFileSync(job.out+"/a.json",JSON.stringify(value));
        writeFileSync(job.out+"/a.log",log);
        writeFileSync(job.out+"/a-placed.jpg","fixture");
        writeFileSync(job.out+"/driver.log","driver");
    };
    return {context,job,write,report};
}

test("shared test conditions are hashed and covered by the completion marker",async t=>{
    const {context,job,write}=setup(t);
    context.conditions=digest("same driver, browser and site");
    await executePack(job,"key",context,async()=>{write();return 0;});
    const file=job.out+"/batch-input.json";
    const plan=JSON.parse(readFileSync(file));
    assert.equal(plan.conditions,context.conditions);
    assert.equal(resumePack(job,"key",context.hashes).reused,true);
    writeFileSync(file,JSON.stringify({...plan,conditions:digest("different")}));
    assert.throws(()=>resumePack(job,"key",context.hashes),/Evidence changed/);
});

test("profile timing replays only paired, hash-checked recordings and awards no gameplay",t=>{
    const {context,job,write,report}=setup(t);
    mkdirSync(job.out);
    report.check.profileCreate=true;
    report.createProfile={samples:2,translatedMethods:1};
    write();
    const node={id:1,callFrame:{functionName:"jvm__2"}};
    const trace={nodes:[node],samples:[1,1],timeDeltas:[120000,2000],startTime:0,endTime:134000};
    const profile=job.out+"/a-create.cpuprofile",methods=job.out+"/a-create-methods.json";
    writeFileSync(profile,JSON.stringify(trace));
    writeFileSync(methods,JSON.stringify({jvm__2:"example/Loader.read"}));
    const {observations,packet}=makePacket(job,context.site,context.corpus,context.hashes);
    const path=job.out+"/review-input.json";
    writeFileSync(path,JSON.stringify(packet));
    const [replay]=costReport([path]);
    const saved=observations.profiles.create;
    assert.deepEqual(replay.self,saved.hotspots.self);
    assert.deepEqual(replay.self,[{frame:"JVM example/Loader.read",us:2000}]);
    assert.equal(replay.site,context.site.sha256);
    assert.deepEqual(saved.methods,{"example/Loader.read":2});
    assert.deepEqual(packet.targets,{});
    writeFileSync(methods,"{}");
    assert.throws(()=>[...costReport([path])],/Evidence changed/);
    delete packet.files[methods];
    writeFileSync(path,JSON.stringify(packet));
    assert.throws(()=>[...costReport([path])],/Unpaired/);
});

test("exact replay validates every artifact, preserves failed runs and awards no gameplay",async t=>{
    const {context,job,write,report}=setup(t);
    const result=await executePack(job,"key",context,async()=>{write();return 0;});
    assert.equal(result.status,"review");
    const packet=JSON.parse(readFileSync(job.out+"/review-input.json"));
    assert.deepEqual(packet.targets,{});
    assert.deepEqual(JSON.parse(readFileSync(job.out+"/batch-result.json")),JSON.parse(JSON.stringify(result)));
    const saved=resumePack(job,"key",context.hashes);
    assert.equal(saved.reused,true);
    assert.throws(()=>resumePack(job,"different",context.hashes));
    for (const diff of [{name:"other"},{slugs:["one"]},{archives:{}},{finished:false},{check:{}}])
        assert.throws(()=>checkIdentity({...report,...diff},job));
    const pipe={...job,args:["--inspector-pipe"]},recording={...report,check:{...report.check,inspectorPipe:true}};
    assert.throws(()=>checkIdentity(report,pipe));
    assert.throws(()=>checkIdentity(recording,job));
    checkIdentity(recording,pipe);
    for (const [flag,field] of [["--survey-daylight","surveyDaylight"],["--share-save","sharedSave"],["--slabs","slabs"],
        ...["stations","recipes","entities","harvest","market","workshop","recovery","statue","gallery","shaping","habitat","pasture"].map(k=>["--"+k,k])]) {
        const request={...job,args:[flag]},recorded={...report,check:{...report.check,[field]:["x","y"]}};
        assert.throws(()=>checkIdentity(report,request));
        assert.throws(()=>checkIdentity(recorded,job));
        checkIdentity(recorded,request);
    }
    writeFileSync(job.out+"/a-placed.jpg","changed");
    assert.throws(()=>resumePack(job,"key",context.hashes),/Evidence changed/);
    write("[ERROR] minecraft - Block-attached entity at invalid position",{...report,ok:false,errors:1});
    const failed=makePacket(job,context.site,context.corpus,context.hashes);
    assert.ok(failed.observations.flags.includes("runtime"));
    assert.deepEqual(failed.packet.targets,{});
    write("[log] {W} [WARN] minecraft - Failed to create mob");
    assert.ok(makePacket(job,context.site,context.corpus,context.hashes).observations.flags.includes("entityFailures"));
});

test("a clean exit cannot hide missing save or slab observations or a pack error hook",t=>{
    const {context,job,write,report}=setup(t);
    mkdirSync(job.out,{recursive:true});
    const flags=args=>makePacket({...job,args},context.site,context.corpus,context.hashes).observations.flags;
    write("",{...report,server:{...report.server,packFailureCallbacks:1}});
    assert.deepEqual(flags([]),["server.packFailureCallbacks"]);
    write("",{...report,check:{...report.check,armor:[{slot:"feet",item:"a:b"}],
        crops:[{reload:true}],sharedSave:["armor","crops"]}});
    assert.deepEqual(flags(["--share-save"]),["sharedSave evidence"]);
    write("",{...report,check:{...report.check,slabs:[{block:"a:b",tool:"a:c"}]}});
    assert.deepEqual(flags(["--slabs","file"]),["slabs evidence"]);
    for (const [key,name,spec] of [["stations","stations",[{block:"a:b"}]],
            ["entities","animals",[{type:"a:b"}]],["recipes","recipes",[{output:"a:b",grid:["a:c"]}]],
            ["workshop","workshop",{grind:{}}],["recovery","recovery",{repair:true}],["statue","statue",{tab:2}],["gallery","gallery",[{variant:"test:art"}]],["shaping","shaping",{input:"test:item"}],["habitat","habitat",{parent:"test:adult"}],["pasture","pasture",{herd:true}]]) {
        write("",{...report,check:{...report.check,[key]:spec}});
        assert.deepEqual(flags(["--"+key,"file"]),[name+" evidence"]);
    }
});

test("world creation profiles must be complete and a loop abort cannot be retried away",async t=>{
    const {context,job,write,report}=setup(t);
    mkdirSync(job.out);
    report.check.profileCreate=true;
    const collect=()=>makePacket(job,context.site,context.corpus,context.hashes).observations;
    write();
    assert.deepEqual(collect().flags,["create profile"]);
    report.createProfile={samples:1,translatedMethods:1};
    const node={id:1,callFrame:{functionName:"jvm__2"}};
    writeFileSync(job.out+"/a-create.cpuprofile",JSON.stringify({nodes:[node],samples:[1]}));
    writeFileSync(job.out+"/a-create-methods.json",JSON.stringify({jvm__2:"example/Loader.read"}));
    write();
    assert.deepEqual(collect().flags,[]);
    assert.deepEqual(collect().profiles.create.methods,{"example/Loader.read":1});
    write("[warning] [EaglerJvmTranslator] loop in test.Loader.read()V ran 64000 ms (4500 back-edges); aborted");
    assert.deepEqual(collect().flags,["loopFailures"]);
    report.createProfile.samples++;
    write();
    assert.throws(collect,/Mismatched recording/);
});

test("a failed batch summarizes the checked report in one bounded line even on resume",async t=>{
    const {context,job,write,report}=setup(t);
    const result=await executePack(job,"key",context,async()=>{
        write("",{...report,error:"failed\n\tcondition\x1b[31m "+"x".repeat(500)});
        return 1;
    });
    assert.equal(result.status,"failed");
    assert.match(result.first,/^failed condition \[31m x+$/);
    assert.equal(result.first.length,132);
    assert.equal(resumePack(job,"key",context.hashes).first,result.first);
});

test("incomplete traces or registry disagreement prevent clean review packets",async t=>{
    const {context,job,write,report}=setup(t);
    const result=await executePack(job,"key",context,async()=>{
        write("",{...report,check:{...report.check,profileJoin:true},finalRegistryCheck:{matched:false}});
        return 0;
    });
    assert.equal(result.status,"failed");
    assert.deepEqual(result.flags,["registries","join profile"]);
    assert.equal(resumePack(job,"key",context.hashes).status,"failed");
    writeFileSync(job.out+"/batch-result.json",JSON.stringify({...result,status:"review",flags:[]}));
    assert.throws(()=>resumePack(job,"key",context.hashes),/Mismatched completion/);
});

test("only verified completions survive a sibling job interruption",async t=>{
    const a=setup(t),b=setup(t);
    const marker=run=>run.job.out+"/batch-result.json";
    const next={out:a.job.out+"-new"};
    assert.equal(selectRun(next,a.job),next);
    a.context.verify=async job=>{
        assert.equal(job,a.job);
        assert.equal(existsSync(marker(a)),false);
    };
    b.context.verify=async()=>{throw Error("changed archive");};
    await assert.rejects(schedule([a,b],2,run=>executePack(run.job,"key",run.context,
        async()=>{run.write();return 0;})),/changed archive/);
    assert.equal(existsSync(marker(a)),true);
    assert.equal(existsSync(marker(b)),false);
    assert.equal(selectRun(next,a.job),a.job);
    assert.equal(selectRun(next,b.job),next);
    assert.equal(resumePack(a.job,"key",a.context.hashes).reused,true);
    assert.throws(()=>resumePack(b.job,"key",b.context.hashes));
    writeFileSync(marker(a),"{}");
    assert.equal(selectRun(next,a.job),a.job);
    assert.throws(()=>resumePack(a.job,"key",a.context.hashes));
});

test("attempt history checks the raw packet, site, archive list and captures",async t=>{
    const {context,job,write,report}=setup(t);
    report.ms=501;
    report.phases={boot:301,enterWorld:102};
    await executePack(job,digest("job"),context,async()=>{write();return 0;});
    const inspect=(override={})=>readAttempt(job.out,{site:context.site,sites:new Map(),lock,corpus:"c",...override});
    const attempt=inspect();
    assert.equal(attempt.status,"review");
    assert.equal(attempt.shots,1);
    assert.equal(attempt.elapsedMs,501);
    assert.equal(attempt.phases.enterWorld,102);
    assert.throws(()=>inspect({corpus:"changed"}),/identity/);
    assert.throws(()=>inspect({lock:{files,targets:{first:targets.first}}}),/Unknown/);
    assert.throws(()=>inspect({lock:{targets,files:{v1:{...file,sha256:digest("else")}}}}),/archives/);
    const other={...context.site,sha256:digest("other")};
    assert.throws(()=>inspect({site:other}),/distribution/);
    assert.equal(inspect({site:{...other,root:"build/other"}}),null);
    writeFileSync(job.out+"/a-placed.jpg","wrong");
    assert.throws(()=>inspect(),/Evidence changed/);
    writeFileSync(job.out+"/a-placed.jpg","fixture");
    writeFileSync(context.site.root+"/extra","different");
    assert.throws(()=>inspect(),/distribution/);
});

test("pack failures, outstanding review and signed verdicts remain independent",async t=>{
    const {context,job,write,report}=setup(t);
    report.ms=900;
    await executePack(job,digest("job"),context,async()=>{write();return 1;});
    const failed=readAttempt(job.out,{site:context.site,sites:new Map(),lock,corpus:"c"});
    assert.equal(failed.status,"failed");
    assert.deepEqual(failed.flags,["driver"]);
    const clean={...failed,status:"review",build:"prior-a",flags:[]};
    const summary={summary:{bestVerified:1},results:[
        {slug:"one",runs:[{build:"prior-a",review:{audited:true}}],verdict:{status:"verified"}},
        {slug:"two",runs:[],verdict:{status:"untested"}},
        {slug:"three",runs:[],verdict:{status:"untested"}}]};
    includeAttempts(summary,[clean,failed]);
    assert.deepEqual(summary.activity,{packs:2,failedPacks:1,attemptedTargets:2,inFailedPacks:2,
        awaitingReview:1,screenshots:2,profiles:0});
    assert.deepEqual(summary.attempts[0].unreviewed,["two"]);
    assert.deepEqual(summary.results[1].attempts,["prior-a",failed.build]);
    assert.deepEqual(summary.results[2].attempts,[]);
    assert.equal(summary.summary.bestVerified,1);
    assert.deepEqual(summary.results.map(r=>r.verdict.status),["verified","untested","untested"]);
    for (const attempts of [[failed,failed],[{...failed,slugs:["one","one"]}],[{...failed,slugs:["unknown"]}]])
        assert.throws(()=>includeAttempts(summary,attempts));
});

test("show which locked requests could collide before browser startup without changing the pack",()=>{
    const lock={targets:{...targets,third:{slug:"three",versions:["v2","v3"]}},
        files:{v1:{...file,projectId:"lib"},v2:{filename:"two.jar",projectId:"lib"},
            v3:{filename:"three.jar",projectId:"other"}}};
    const slugs=["one","three","two"];
    const snapshot=structuredClone({slugs,lock});
    assert.deepEqual(versionConflicts(slugs,lock),[{project:"lib",versions:[
        {file:"one.jar",requested:["one","two"]},{file:"two.jar",requested:["three"]}]}]);
    assert.deepEqual(versionConflicts(["one","two"],lock),[]);
    assert.deepEqual({slugs,lock},snapshot);
});
