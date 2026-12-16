import {test} from "node:test";
import {assessBatch,assessmentSession,writeAssessment} from "./compatibility.mjs";
import {distribution} from "./evidence.mjs";
import assert from "node:assert/strict";
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from "node:fs";
import {createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";

test("accounting requires reviewed evidence even after a live pass", t => {
    const dir = mkdtempSync(join(tmpdir(), "compatibility-"));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const save = (name, data) => {
        const path = join(dir,name);
        writeFileSync(path, JSON.stringify(data));
        return path;
    };
    const output = join(dir,"report.json");
    // Exercise the same argument parser, filesystem and fresh assessment on
    // every edit. Compare a clean report and errors against a real subprocess.
    const argv = args => ["--out",output,"--build","test",...args];
    const cli = (...args) => {
        execFileSync(process.execPath, [fileURLToPath(new URL("compatibility.mjs",import.meta.url)),
            ...argv(args)], {stdio:"pipe",cwd:dir});
        return JSON.parse(readFileSync(output));
    };
    const run = (...args) => {
        const previous=process.cwd();
        try {
            process.chdir(dir);
            writeAssessment(argv(args));
            return JSON.parse(readFileSync(output));
        } finally { process.chdir(previous); }
    };
    const initial=run();
    assert.deepEqual(initial,cli());
    const {results,corpus,summary}=initial;
    assert.equal(results.length,500);
    assert.equal(summary.required,495);
    assert.equal(summary.untested,500);
    const {slug,rank} = results[0];
    const plans = save("plans.json",{results:[{slug,rank,plan:true}]});
    const args = ["--plans",plans,"--live",dir];
    const lock = JSON.parse(readFileSync(new URL("corpus-26.3.lock.json",import.meta.url)));
    const primary = lock.targets[results[0].project].versions.map(v => lock.files[v])
        .find(f => f.projectId === results[0].project);
    const mod = {file:primary.filename,defined:1,archiveChecked:true,errors:[],expected:{main:1},ran:["main:A"],missing:[]};
    const live = {clientLoader:[mod],name:slug,slugs:[slug],check:{build:"test"},enteredWorld:true,ok:true,finished:true};
    save(slug+".json", live);
    const row = run(...args).results[0];
    assert.equal(row.status,"partial");
    assert.equal(row.classLoading,"passed");
    assert.equal(row.clientInit,"passed");
    assert.equal(row.serverInit,"untested");
    const loss = "[log] {W} [WARN] minecraft - Failed to create mob\n";
    const logPath = join(dir,slug+".log");
    writeFileSync(logPath,loss.repeat(3));
    const legacy = run(...args).results[0];
    assert.equal(legacy.rawSmoke,"passed");
    assert.equal(legacy.smoke,"failed");
    assert.deepEqual(legacy.runtimeFailures,{entityFailures:3});
    assert.equal(legacy.status,"failed");
    writeFileSync(logPath,"[log] [INFO] minecraft - [STDOUT]: [26.3-web] mesh worker disabled, snapshot failed: invalid state\n");
    const snapshot = run(...args).results[0];
    assert.deepEqual(snapshot.runtimeFailures,{meshFailures:1});
    assert.equal(snapshot.smoke,"failed");
    writeFileSync(logPath,"[log] {W} [WARN] minecraft - [minecraft] Serialization errors:\n");
    const dataLoss = run(...args).results[0];
    assert.deepEqual(dataLoss.runtimeFailures,{serializationFailures:1});
    assert.equal(dataLoss.rawSmoke,"passed");
    assert.equal(dataLoss.smoke,"failed");
    writeFileSync(logPath,"");
    save(slug+".json",{...live,clientLoader:[{...mod,archiveChecked:undefined}]});
    assert.equal(run(...args).results[0].classLoading,"untested");
    save(slug+".json",live);
    const stages = {classLoading:"passed",clientInit:"passed",serverInit:"passed",gameplay:"passed"};
    const review = {build:"test",corpus,targets:{[slug]:{stages,evidence:"fixture",observation:"fixture only"}}};
    const reviewed = () => run(...args,"--reviews",save("reviews.json",review));
    assert.equal(reviewed().summary.verified,1);
    stages.gameplay = "blocked";
    assert.equal(reviewed().summary.blocked,1);
    stages.gameplay = "passed";
    save(slug+".json",{...live,clientLoader:[{...mod,ran:[],missing:["main"]}]});
    assert.throws(reviewed,/contradicts failed clientInit/);
    save(slug+".json",{...live,ok:false});
    assert.equal(reviewed().summary.verified,0);
    save(slug+".json",{...live,check:{build:"old"}});
    assert.throws(reviewed,/Mismatched run/);
    mkdirSync(join(dir,"build"));
    const path = "build/pack.json";
    review.targets[slug].evidence = path;
    stages.worldEntry = "passed";
    const auditArgs = () => ["--plans",plans,"--reviews",save("reviews.json",review),"--verify-evidence"];
    const audit = () => run(...auditArgs());
    const pack = {...live,serverLoader:[mod],check:{build:"test",interact:true}};
    const supplied = record => {
        const file = save(path,record);
        review.files = {[path]:createHash("sha256").update(readFileSync(file)).digest("hex")};
    };
    supplied(pack);
    assert.equal(audit().summary.verified,1);
    assert.deepEqual(audit(),cli(...auditArgs()));
    for (const failure of ["[26.3-web] worker READY activation failed: bridge","[26.3-server] worker boot failed: loading",
            "324.9 [log] [INFO] minecraft - [STDOUT]: [26.3-web] IndexedDB unavailable; worlds will not survive a reload"]) {
        writeFileSync(join(dir,"build/pack.log"),failure);
        assert.throws(audit,/Unclean run/);
    }
    writeFileSync(join(dir,"build/pack.log"),loss);
    assert.throws(()=>cli(...auditArgs()),/Unclean run/);
    assert.throws(audit,/Unclean run/);
    writeFileSync(join(dir,"build/pack.log"),"");
    supplied({...pack,hookFailures:["failed callback"]});
    assert.throws(audit,/Unclean run/);
    supplied({...pack,check:{...pack.check,recipes:[{output:"a:test",grid:["a:b"]}]}});
    assert.throws(audit,/Incomplete gameplay proof.*recipes/);
    supplied(pack);
    save(path,{...pack,ok:false});
    assert.throws(audit,/Evidence changed/);
    assert.throws(()=>cli(...auditArgs()),/Evidence changed/);
    supplied({...pack,ok:false});
    assert.throws(audit,/Unclean run/);
    supplied({...pack,slugs:["other"]});
    assert.throws(audit,/matching completed run/);
    supplied({...pack,serverLoader:[]});
    assert.throws(audit,/Unconfirmed server/);
    supplied(pack);
    supplied({...pack,archives:{[primary.filename]:"different"}});
    assert.throws(audit,/Mismatched locked archive/);
    supplied(pack);
    stages.classLoading = "inapplicable";
    assert.throws(audit,/No active data-only pack/);
    const resource = {...mod,defined:0,ran:[],expected:{}};
    const data = {...pack,clientLoader:[resource],serverLoader:[resource],
        dataOnly:{[primary.filename]:"resources"}};
    stages.clientInit = stages.serverInit = "inapplicable";
    supplied(data);
    assert.throws(audit,/No active data-only pack/);
    supplied({...data,serverPacks:["resources"]});
    assert.equal(audit().summary.verified,1);
    stages.classLoading = stages.clientInit = stages.serverInit = "passed";
    const archives = Object.fromEntries(lock.targets[results[0].project].versions.map(v => {
        const {filename,sha256} = lock.files[v];
        return [filename,sha256];
    }));
    const root = {...resource,id:"bundle",registered:0};
    const child = {...mod,id:"child",parent:"bundle",file:"child.jar",registered:1};
    const bundle = {...pack,archives,clientLoader:[root,child],serverLoader:[root,child]};
    const claim = review.targets[slug];
    const handler = {mixin:"p/Hook",target:"p/Screen",method:"draw()V"};
    const merged = {...root,registered:1,merged:[handler]};
    const injected = {...pack,archives,clientLoader:[merged],serverLoader:[root]};
    stages.clientInit = stages.serverInit = "inapplicable";
    supplied(injected);
    assert.throws(audit,/No owned class/);
    claim.merged = [{side:"client",...handler}];
    assert.equal(audit().summary.verified,1);
    supplied({...injected,archives:undefined});
    assert.throws(audit,/Require locked archives/);
    supplied({...injected,dropped:["failed injection"]});
    assert.throws(audit,/Unclean run/);
    supplied(injected);
    claim.merged[0].side = "server";
    assert.throws(audit,/Unconfirmed merged/);
    delete claim.merged;
    stages.clientInit = stages.serverInit = "passed";
    claim.modules = ["child"];
    supplied(bundle);
    assert.equal(audit().summary.verified,1);
    supplied({...bundle,serverLoader:[root]});
    assert.throws(audit,/Unconfirmed nested module/);
    supplied({...bundle,archives:undefined});
    assert.throws(audit,/require locked archive digests/);
    delete claim.modules;
    const profiled = {...pack,archives,check:{...pack.check,profileJoin:true},
        joinProfile:{samples:1,translatedMethods:2}};
    const attach = (key,data) => {
        const file = save(key,data);
        review.files[key] = createHash("sha256").update(readFileSync(file)).digest("hex");
    };
    supplied(profiled);
    claim.methods = ["example/Helper.apply"];
    const profile = {samples:[1],nodes:[{id:1,callFrame:{functionName:"jvm__1"}}]};
    const raw = "build/pack-join.cpuprofile";
    attach(raw,profile);
    assert.throws(audit,/Missing join profile/);
    attach("build/pack-join-methods.json",{jvm__1:"example/Helper.apply",jvm__2:"example/Helper.reset"});
    assert.throws(audit,/Profile metadata changed/);
    // A compiled method can be present in the recorded tree without any
    // samples passing through it. Its label alone proves no invocation.
    const joinTree={...profile,nodes:[{...profile.nodes[0],children:[2]},{id:2,callFrame:{functionName:"jvm__2"}}]};
    attach(raw,joinTree);
    assert.equal(audit().summary.verified,1);
    // Reusing derived counts is safe only while all original inputs match.
    // Re-score the claims, reread warnings and verify the full site each time.
    const cwd=process.cwd();
    try {
        process.chdir(dir);
        const root="build/session";
        mkdirSync(root+"/wasm-gc",{recursive:true});
        const bridge=root+"/minecraft-web-jvm-translator.js";
        writeFileSync(bridge,"first");
        writeFileSync(root+"/wasm-gc/classes263m.wasm","fixture");
        const hashes=new Map(),site=distribution(root,hashes);
        const reviews=structuredClone(review);
        reviews.site=site;
        Object.assign(reviews.files,Object.fromEntries(hashes));
        const input={plans,build:"test",reviews,"verify-evidence":true};
        const session=assessmentSession();
        const check=()=>session([input])[0];
        const baseline=assessBatch([input])[0];
        assert.deepEqual(check(),baseline);
        assert.deepEqual(check(),baseline);
        const requested=reviews.targets[slug].methods;
        requested.push("example/Helper.reset");
        assert.throws(check,/Method absent/);
        requested.pop();
        writeFileSync("build/pack.log",loss);
        assert.throws(check,/Unclean run/);
        writeFileSync("build/pack.log","");
        writeFileSync(bridge,"other");
        assert.throws(check,/Staged distribution changed/);
        writeFileSync(bridge,"first");
        const swap=(file,value)=> {
            const data=JSON.stringify(value);
            writeFileSync(file,data);
            reviews.files[file]=createHash("sha256").update(data).digest("hex");
        };
        writeFileSync(raw,JSON.stringify({...joinTree,samples:[2]}));
        assert.throws(check,/Evidence changed.*cpuprofile/);
        // A sample in reset still includes its caller apply. Reverse the
        // call edge to move apply off the sampled stack completely.
        swap(raw,{...joinTree,samples:[2]});
        assert.deepEqual(check(),baseline);
        swap(raw,{samples:[2],nodes:[profile.nodes[0],{...joinTree.nodes[1],children:[1]}]});
        assert.throws(check,/Method absent/);
        swap(raw,joinTree);
        const names="build/pack-join-methods.json",original=JSON.parse(readFileSync(names));
        swap(names,{...original,jvm__1:"example/Helper.other"});
        assert.throws(check,/Method absent/);
        swap(names,original);
        swap(path,{...profiled,joinProfile:{...profiled.joinProfile,samples:2}});
        assert.throws(check,/Profile metadata changed/);
        swap(path,profiled);
        assert.deepEqual(check(),baseline);
    } finally { process.chdir(cwd); }
    claim.serverMethods = ["example/Loader.reload"];
    assert.throws(audit,/Missing server profile/);
    const both = {...profiled,check:{...profiled.check,profileServer:true},serverProfile:{samples:1,translatedMethods:1}};
    attach(path,both);
    assert.throws(audit,/Missing server profile/);
    attach("build/pack-server.cpuprofile",profile);
    attach("build/pack-server-methods.json",{jvm__1:"example/Loader.reload"});
    assert.equal(audit().summary.verified,1);
    claim.serverMethods = ["example/Helper.apply"];
    assert.throws(audit,/Method absent/);
    const split={...both,check:{...both.check,splitServerProfile:true},serverProfile:{
        intervalUs:5000,partMs:50000,samples:2,translatedMethods:2,
        parts:[{startTime:0,endTime:40000,samples:1,translatedMethods:1},
            {startTime:41000,endTime:48000,samples:1,translatedMethods:1}]}};
    attach(path,split);
    claim.serverMethods=["example/Loader.reload","example/Loader.finish"];
    attach("build/pack-server.cpuprofile",{...profile,startTime:0,endTime:40000,timeDeltas:[3000]});
    const part="build/pack-server-part-2";
    assert.throws(audit,/Missing recording/);
    attach(part+".cpuprofile",{samples:[1],nodes:[{id:1,callFrame:{functionName:"jvm__3"}}],
        startTime:41000,endTime:48000,timeDeltas:[2000]});
    assert.throws(audit,/Missing recording/);
    attach(part+"-methods.json",{jvm__3:"example/Loader.finish"});
    assert.equal(audit().summary.verified,1);
    claim.serverMethods.push("example/Helper.apply");
    assert.throws(audit,/Method absent/);
    delete claim.serverMethods;
    attach(path,both);
    claim.interactionMethods = ["example/Hud.render"];
    assert.throws(audit,/Missing interactions profile/);
    const play = {...profiled,check:{...profiled.check,profileInteractions:true},interactionsProfile:{samples:1,translatedMethods:1}};
    attach(path,play);
    assert.throws(audit,/Missing interactions profile/);
    attach("build/pack-interactions.cpuprofile",profile);
    attach("build/pack-interactions-methods.json",{jvm__1:"example/Hud.render"});
    assert.equal(audit().summary.verified,1);
    claim.interactionMethods = ["example/Helper.apply"];
    assert.throws(audit,/Method absent/);
    delete claim.interactionMethods;
    claim.serverPlayMethods = ["example/Player.trade"];
    assert.throws(audit,/Missing serverPlay profile/);
    attach(path,{...play,check:{...play.check,profileServerPlay:true},serverPlayProfile:{samples:1,translatedMethods:1}});
    attach("build/pack-serverPlay.cpuprofile",profile);
    attach("build/pack-serverPlay-methods.json",{jvm__1:"example/Player.trade"});
    assert.equal(audit().summary.verified,1);
    claim.serverPlayMethods = ["example/Hud.render"];
    assert.throws(audit,/Method absent/);
    delete claim.serverPlayMethods;
    for (const [phase,flag,property] of [["startup","profileStartup","profile"],["create","profileCreate","createProfile"]]) {
        const field=phase+"Methods", prefix="build/pack-"+phase;
        claim[field]=["example/Adapter.create"];
        assert.throws(audit,new RegExp("Missing "+phase+" profile"));
        attach(path,{...play,check:{...play.check,[flag]:true},[property]:{samples:1,translatedMethods:1}});
        attach(prefix+".cpuprofile",profile);
        attach(prefix+"-methods.json",{jvm__1:"example/Adapter.create"});
        assert.equal(audit().summary.verified,1);
        claim[field]=["example/Hud.render"];
        assert.throws(audit,/Method absent/);
        delete claim[field];
    }
    attach(path,profiled);
    claim.methods.push("example/Helper.reset");
    assert.throws(audit,/Method absent/);
    attach(raw,{...joinTree,samples:[1,1]});
    assert.throws(audit,/Profile metadata changed/);
    delete claim.methods;
    supplied(pack);
    stages.multiMod = "passed";
    assert.throws(audit,/No pack/);
});
