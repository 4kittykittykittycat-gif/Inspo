// Build a single synchronous dependency through both real future adapters
// repeatedly. No choice of JS stack depth should limit the number of stages.
import {parseArgs} from "node:util";
import assert from "node:assert/strict";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,translator}}=parseArgs({options:{site:{type:"string"},translator:{type:"string"}}});
if (!site) throw Error("Pass --site STAGED_SITE");
const rt=await loadEngine(site,{translator,side:"server"});
const engine=rt._engine,E=engine.exports;
const iface="java/util/function/Function",obj="Ljava/lang/Object;";
const fn="apply("+obj+")"+obj,future="Ljava/util/concurrent/CompletableFuture;";
const depth=4096;

function chain(fail) {
    let count=0,links=0,result,reason,delivered=0;
    const forward=value=>{ count++; return value; };
    const action={__cls:iface,__interfaces:[iface],__jsCallable:forward,__samMethodMap:{[fn]:forward,__samArity:1}};
    const head=E.x_future();
    let end=head;
    for (let i=0;i<depth;i++) {
        const current=engine.wrapRef(end);
        const stage=rt.invokeVirtual(current,"thenApply","(L"+iface+";)"+future,[action]);
        const next=E.x_future();
        E.x_whenDone(engine.toE(stage),{__cls:"java/lang/Object",__done(value,error) {
            links++;
            if (error!=null) E.x_fail(next,engine.toE(error));
            else E.x_complete(next,engine.toE(value));
        }});
        end=next;
    }
    E.x_whenDone(end,{__cls:"java/lang/Object",__done(value,error) {
        result=value;
        reason=error;
        delivered++;
    }});
    assert.equal(links,0);
    const cause=rt.makeException("java/lang/IllegalArgumentException","source");
    if (fail) E.x_fail(head,engine.toE(cause));
    else E.x_complete(head,engine.toE("unchanged"));
    E.x_complete(head,null);
    assert.equal(links,depth,"chain stopped after "+links+" links");
    assert.equal(delivered,1);
    assert.equal(count,fail?0:depth);
    assert.ok(E.x_drain(end));
    if (fail) {
        assert.equal(result,null);
        assert.equal(reason,cause);
    } else {
        assert.equal(reason,null);
        assert.equal(rt.asJsString(result),"unchanged");
    }
}
chain(false);
chain(true);
console.log("Engine to JVM completion and rejection chains passed at depth",depth);
