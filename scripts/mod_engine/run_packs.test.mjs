import test from "node:test";
import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {cachedHash,digest,resolvePack,schedule,selectPacks} from "./batch_plan.mjs";
import {checkIdentity,makePacket} from "./collect_case.mjs";
import {executePack,freezeDriver,resumePack} from "./run_packs.mjs";
import {distribution} from "./evidence.mjs";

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
    const config={packs:[pack,{...pack,name:"b"},{...pack,name:"c"}],options:{"profile-us":5000}};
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
    for (const flag of ["--frame-capture","--registry-check","--canvas-capture","--display","--profile-us"])
        assert.ok(job.args.includes(flag));
    assert.throws(()=>resolvePack({...pack,slugs:["unlocked"]},ctx));
    assert.throws(()=>resolvePack(pack,{...ctx,hash:()=>"corrupt"}));
    assert.throws(()=>resolvePack(pack,{...ctx,corpus:{targets:{}}}));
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

test("driver and archive snapshots are deterministic and local to a batch",t=>{
    const a=tmp(t),b=tmp(t);
    assert.equal(freezeDriver(a),freezeDriver(b));
    const paths=readdirSync(a,{recursive:true});
    for (const path of ["live_check.mjs","screen_probe.mjs","probe/migrations.mjs","probe/factories.mjs"])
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
    const context={site,hashes,corpus:"c",directory:dir};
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

test("exact replay validates every artifact, preserves failed runs and awards no gameplay",async t=>{
    const {context,job,write,report}=setup(t);
    const result=await executePack(job,"key",context,async()=>{write();return 0;});
    assert.equal(result.status,"review");
    const packet=JSON.parse(readFileSync(job.out+"/review-input.json"));
    assert.deepEqual(packet.targets,{});
    writeFileSync(job.out+"/batch-result.json",JSON.stringify(result));
    const saved=resumePack(job,"key",context.hashes);
    assert.equal(saved.reused,true);
    assert.throws(()=>resumePack(job,"different",context.hashes));
    for (const diff of [{name:"other"},{slugs:["one"]},{archives:{}},{finished:false},{check:{}}])
        assert.throws(()=>checkIdentity({...report,...diff},job));
    writeFileSync(job.out+"/a-placed.jpg","changed");
    assert.throws(()=>resumePack(job,"key",context.hashes),/Evidence changed/);
    write("[ERROR] minecraft - Block-attached entity at invalid position",{...report,ok:false,errors:1});
    const failed=makePacket(job,context.site,context.corpus,context.hashes);
    assert.ok(failed.observations.flags.includes("runtime"));
    assert.deepEqual(failed.packet.targets,{});
    write("[log] {W} [WARN] minecraft - Failed to create mob");
    assert.ok(makePacket(job,context.site,context.corpus,context.hashes).observations.flags.includes("entityFailures"));
});

test("incomplete traces or registry disagreement prevent clean review packets",async t=>{
    const {context,job,write,report}=setup(t);
    const result=await executePack(job,"key",context,async()=>{
        write("",{...report,check:{...report.check,profileJoin:true},finalRegistryCheck:{matched:false}});
        return 0;
    });
    assert.equal(result.status,"failed");
    assert.deepEqual(result.flags,["registries","join profile"]);
    writeFileSync(job.out+"/batch-result.json",JSON.stringify(result));
    assert.equal(resumePack(job,"key",context.hashes).status,"failed");
});
