// A finite six-neighbor search with the game's own positions and enums.
// Compare identical bytecode. Timings are diagnostic, never game evidence.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {delimiter,join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,compare,client=process.env.MC_JAR,libraries=process.env.GAME_LIBS,repeat="1"}}=parseArgs({
    options:Object.fromEntries(["site","compare","client","libraries","repeat"].map(k=>[k,{type:"string"}]))
});
if (!site || !client || !libraries || !/^(?:[1-9]|[1-9]\d)$/.test(repeat))
    throw Error("Pass --site build/site, set MC_JAR and GAME_LIBS, and optionally --compare build/other --repeat 1..99");
const dir=mkdtempSync(join(tmpdir(),"position-traversal-"));
try {
    const path=resolve(client)+delimiter+join(resolve(libraries),"*");
    const source=fileURLToPath(new URL("PositionTraversal.java",import.meta.url));
    execFileSync("javac",["--release","25","-proc:none","-cp",path,"-d",dir,source],{cwd:dir});
    const fixtures=[readFileSync(join(dir,"PositionTraversal.class"))];
    const sizes=[3,8,11,15,18,20,22];
    const rows=execFileSync("java",["-cp",dir+delimiter+path,"PositionTraversal",...sizes.map(String)],
        {cwd:dir,encoding:"utf8"}).trim().split(/\r?\n/);
    assert.equal(rows.length,sizes.length);
    const expected=new Map(sizes.map((size,i)=>{
        const [n,...fields]=rows[i].split(" ");
        assert.equal(Number(n),size);
        assert.equal(fields.length,5);
        assert.ok(fields.every(v=>Number.isInteger(Number(v))));
        return [size,fields.join(" ")];
    }));
    const runtimes=[];
    for (const root of compare?[site,compare]:[site]) {
        const rt=await loadEngine(root,{side:"server",fixtures});
        const invoke=size=>rt.invokeStatic("PositionTraversal","run","(I)Ljava/lang/String;",[size]);
        for (const size of sizes) assert.equal(invoke(size),expected.get(size),root+" radius "+size);
        console.log(root,"matched JDK 25 for",sizes.length,"traversals through",expected.get(22).split(" ")[1],"positions");
        runtimes.push({root,invoke,cpu:[],wall:[]});
    }
    const clock=process.threadCpuUsage||process.cpuUsage;
    const ms=v=>Math.round(v*10)/10;
    for (let i=0;i<Number(repeat);i++) {
        for (const {root,invoke,cpu,wall} of runtimes) {
            const start=performance.now(),before=clock();
            const observed=invoke(15);
            const elapsed=clock(before);
            wall.push(ms(performance.now()-start));
            cpu.push(ms((elapsed.user+elapsed.system)/1000));
            assert.equal(observed,expected.get(15),root+" repeat "+(i+1));
        }
        runtimes.push(runtimes.shift());
    }
    const median=samples=>{
        const sorted=[...samples].sort((a,b)=>a-b),mid=sorted.length>>1;
        return samples.length%2?sorted[mid]:ms((sorted[mid-1]+sorted[mid])/2);
    };
    for (const {root,wall,cpu} of runtimes)
        console.log(JSON.stringify({root,radius:15,clock:clock.name,medianCpuMs:median(cpu),medianWallMs:median(wall),
            cpuMs:cpu,wallMs:wall}));
} finally {
    rmSync(dir,{recursive:true,force:true});
}
