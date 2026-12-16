import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

test("preload restores page data and configs separately and only reads eligible keys", async () => {
    const reads = [];
    const values = new Map([
        ["/config/example.dat",[11]],["/config/nested/ui.json",[12]],
        ["/config/mods/mod.jar",[13]],["/config/world-mods/a.json",[14]],
        ["/config/launcher_accounts.json",[15]],["/config//bad.dat",[16]],
        ["/_game-data/example.dat",[20]],["/_game-data/.hidden.dat",[21]],
        ["/_game-data/auth_vault.dat",[22]],["/_game-data/MICROSOFT_TOKEN.nbt",[23]],
        ["/_game-data/subdir/name.dat",[24]],["/_game-data/cache.jar",[25]],
        ["\x01/_game-data/other.nbt\x011",[31]],["\x01/_game-data/other.nbt\x010",[30]],
        ["\x01/_game-data/partial.nbt\x012",[32]],["\x01/_game-data/malformed.dat\x01a",[33]],
        ["\x01/config/data.json\x010",[40]],["\x01/config/data.json\x011",[41]],
        ["\x01/saves/world/level.dat\x010",[42]],
    ]);
    const response = result => {
        const req = {result};
        queueMicrotask(()=>req.onsuccess());
        return req;
    };
    const store = {
        getAllKeys:([from,to])=>response([...values.keys()].filter(k=>k>=from && k<to)),
        get:key=>{reads.push(key);return response(Uint8Array.from(values.get(key)));},
    };
    const db = {transaction:()=>({objectStore:()=>store}),close(){}};
    const context = vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL,
        indexedDB:{open:()=>response(db)}, IDBKeyRange:{bound:(from,to)=>[from,to]}});
    context.window = context.self = context;
    const file = new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
    vm.runInContext(readFileSync(file,"utf8"),context);
    const files = await context.EaglerJvmTranslator.storedConfigs();
    const actual = Object.fromEntries(files.map(f=>[(f.gameData?"/":"/config/")+f.path,[...f.bytes]]));
    assert.deepEqual(actual,{"/config/example.dat":[11],"/config/nested/ui.json":[12],"/config/data.json":[40,41],
        "/example.dat":[20],"/other.nbt":[30,31]});
    assert.deepEqual(reads.map(k=>values.get(k)[0]).sort(),[11,12,20,30,31,32,40,41]);
});

// Run the real ES5 restore body with an explicit event queue. Model startup
// occupying the worker for longer than the normal storage timeout.
function restore(protocol="http:") {
    const source = readFileSync(new URL("../../target_teavm_263/src/main/java/net/minecraft/client/web/WebSaves.java",
        import.meta.url),"utf8");
    const end = source.indexOf("private static native void openAndRestore(");
    const start = source.lastIndexOf("script =",end);
    assert.ok(start >= 0 && end > start);
    const code = source.slice(start,end).match(/"(?:[^"\\]|\\.)*"/g).map(s=>JSON.parse(s)).join("");
    const results = [], timers = new Map(), errors = [];
    let now = 0, next = 0, closed = false;
    const cursor = {result:null};
    const db = {transaction:()=>({objectStore:()=>({openCursor:()=>cursor})}),close(){closed=true;}};
    const request = {readyState:"pending",result:db};
    const context = vm.createContext({location:{protocol},indexedDB:{open:()=>request},Date:{now:()=>now},
        setTimeout:(work,ms)=>{timers.set(++next,{work,ms});return next;},clearTimeout:id=>timers.delete(id),
        console:{error:e=>errors.push(e)},done:ok=>results.push(ok)});
    // Read the real parameter order. Linear restore also supplies a lazy
    // region flag and a staging pointer, both disabled for cursor reads.
    const annotation = source.slice(source.lastIndexOf("@JSBody(",start),start);
    const params = [...annotation.matchAll(/"(\w+)"/g)].map(m=>m[1]);
    const values = {name:"test",schema:1,wipe:false,rootsSpec:"",lazyRegions:false,stagePtr:0,
        onEntry:()=>{},onDone:context.done};
    for (const name of params) assert.ok(Object.hasOwn(values,name),name);
    const fn = vm.runInContext("(function("+params.join(",")+"){"+code+"})",context);
    fn(...params.map(name=>values[name]));
    function advance(ms) {
        const [key,task] = timers.entries().next().value;
        assert.ok(ms >= task.ms);
        timers.delete(key);
        now += ms;
        task.work();
    }
    return {results,errors,advance,timers,tracksProgress:code.includes("var stallTimeoutMs"),closed:()=>closed,
        open:()=>{request.readyState="done";request.onsuccess();},complete:()=>cursor.onsuccess()};
}

test("synchronous registry setup does not time out the prefetched database", () => {
    const run = restore();
    run.advance(32045);
    assert.deepEqual(run.results,[]);
    run.open();
    run.complete();
    assert.deepEqual(run.results,[true]);
    assert.equal(run.timers.size,0);
    assert.deepEqual(run.errors,[]);
});

test("an early restore cancels the bootstrap timer and the storage deadline", () => {
    const run = restore();
    run.open();
    run.complete();
    assert.deepEqual(run.results,[true]);
    assert.equal(run.timers.size,0);
    assert.deepEqual(run.errors,[]);
});

test("a scan already opened at the first turn still has one deadline", () => {
    const run = restore();
    run.open();
    run.advance(0);
    assert.equal(run.timers.size,1);
    run.advance(5000);
    assert.deepEqual(run.results,[]);
    run.complete();
    assert.deepEqual(run.results,[true]);
    assert.equal(run.timers.size,0);
});

test("genuinely stalled opens and scans time out once after bootstrap", () => {
    for (const [protocol,timeout] of [["http:",5000],["file:",1200]]) {
        const blocked = restore(protocol);
        blocked.advance(32045);
        blocked.advance(timeout);
        assert.deepEqual(blocked.results,[false]);
        assert.equal(blocked.errors.length,1);
        blocked.open();
        assert.equal(blocked.closed(),true);
        assert.equal(blocked.results.length,1);
        const stalled = restore(protocol);
        const limit=protocol==="file:" ? 4000 : stalled.tracksProgress ? 15000 : 20000;
        stalled.advance(0);
        stalled.open();
        stalled.advance(timeout);
        assert.deepEqual(stalled.results,[]);
        for (let ms=timeout;ms<limit;) {
            assert.equal(stalled.timers.size,1);
            const delay=stalled.timers.values().next().value.ms;
            assert.ok(delay>0 && delay<=2000);
            ms+=delay;
            stalled.advance(delay);
            if (ms<limit) assert.deepEqual(stalled.results,[]);
        }
        assert.deepEqual(stalled.results,[false]);
        stalled.complete();
        assert.equal(stalled.results.length,1);
    }
});
