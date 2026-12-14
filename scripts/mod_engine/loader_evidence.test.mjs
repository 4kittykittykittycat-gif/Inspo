import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {loaderEvidence} from "./loader_evidence.mjs";

test("loader evidence distinguishes registered classes, definitions and completed entrypoints", () => {
    const definedClasses = new Map([["Example",{parsed:{},_ownerModId:"one",_sourceJar:"one.jar"}],
        ["Library",{parsed:{},_ownerModId:"one",_sourceJar:"other.jar"}],
        ["Synthetic",{_ownerModId:"one"}],["Other",{parsed:{},_ownerModId:"two"}]]);
    definedClasses.get = () => { throw Error("must not trigger lazy linkage"); };
    const mod = {id:"one",file:"one.jar",classes:20,json:{entrypoints:{
        main:["A","B"],client:["C"],server:["D"],custom:["E"]}},ran:["main:A","client:C"],errors:[]};
    const rt = {_modLoader:{side:"client",mods:[mod]},definedClasses};
    const [client] = loaderEvidence(rt);
    assert.equal(client.defined,1);
    assert.equal(client.archiveChecked,true);
    assert.equal(client.registered,20);
    assert.deepEqual(client.missing,["main"]);
    assert.deepEqual(client.expected,{main:2,client:1});
    rt._modLoader.side="server";
    mod.ran=["main:A","main:B","server:D"];
    const [server] = runInNewContext(`(${loaderEvidence})(rt)`, {rt});
    assert.equal(server.missing.length,0);
    assert.equal(server.expected.server,1);
    assert.equal(server.expected.client,undefined);
});
