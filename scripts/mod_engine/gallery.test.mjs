import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {inspectActions} from "./action_evidence.mjs";
import {galleryChecks,galleryEvidence,galleryWall,readGallery} from "./gallery.mjs";
import {queryGroup} from "./feature_checks.mjs";

const spec=readGallery(JSON.parse(readFileSync(new URL("./cases/gallery.json",import.meta.url))));
const phases=["mounted","restored","collected"];
const reply=n=>"[CHAT] Test "+(n===true?"passed":n?"passed. Count: "+n:"failed");

function sample() {
    const platform=[13,204,-27];
    return {platform,world:"Test",before:0,disconnected:true,reopened:true,panels:spec.map((art,i)=>{
        const plot=galleryWall(platform,i),uuid="12ab0000-ab00-0000-0000-00000000000"+i;
        const panel={art:{...art},plot,empty:true,hit:{target:[...plot.wall],face:"NORTH",layers:true},
            gone:true,recovered:i+1};
        for (const phase of ["ready",...phases]) {
            const {checks}=galleryChecks(art,plot,phase,uuid,i+1);
            const counts={
                ready:[1,true,0,1,1], mounted:[1,true,1,0,1],
                restored:[1,true,1,i,1], collected:[1,true,0,i+1]
            };
            panel[phase]={checks,replies:counts[phase].map(reply)};
            if (phase==="mounted" || phase==="restored") panel[phase].entity={
                uuid,id:"minecraft:painting",entity:"Painting",renderer:"PaintingRenderer",alive:true,invisible:false,
                ticks:15,targeted:true,variant:art.variant,size:[art.width,art.height,1/16],position:[...plot.center]
            };
        }
        return panel;
    })};
}

test("gallery inputs are bounded, distinct and safe for component and NBT queries",()=>{
    for (const invalid of [[spec[0]],spec.concat(spec[0]),[spec[0],{...spec[1],height:2}],
        [spec[1],{...spec[0],variant:'example:a"]'}],[spec[0],{...spec[1],width:"3"}]])
        assert.throws(()=>readGallery(invalid));
    assert.throws(()=>galleryChecks(spec[0],galleryWall([0,0,0],0),"mounted","@e",1));
});

test("server checks bind the held stack, unique saved entity and accumulated drops",async ()=>{
    const p=sample().panels[1];
    assert.deepEqual(p.plot,{stand:[18,204,-27],wall:[18,205,-24],center:[18.5,205.5,-24.03125]});
    assert.equal(p.ready.checks.at(-1),'items entity @s weapon.mainhand minecraft:painting[minecraft:painting/variant="'+spec[1].variant+'"]');
    assert.equal(p.restored.checks.at(-1),'data entity '+p.mounted.entity.uuid+' {variant:"'+spec[1].variant+'"}');
    assert.equal(p.collected.replies.at(-1),reply(2));
    for (const phase of ["ready",...phases]) {
        const {checks,replies}=p[phase],log=[];
        const send=async cmds=>{
            assert.deepEqual(cmds,checks.map(c=>"/execute if "+c));
            log.push(...replies);
        };
        assert.deepEqual(await queryGroup({send,log,waitLog:async (re,ms,c,start)=>start},checks,1000),replies);
    }
});

test("every painting must have consistent client and server identity, geometry, payment and recovery",()=>{
    assert.ok(galleryEvidence(spec,sample()));
    for (const mutate of [
        (p,r)=>r.reopened=false,(p,r)=>r.before=1,p=>p.empty=false,p=>p.art.variant=spec[0].variant,
        p=>p.hit.layers=false,p=>p.hit.target[2]++,p=>p.ready.checks.pop(),p=>p.mounted.replies[3]=reply(1),
        p=>p.restored.replies[3]=reply(0),p=>p.restored.replies[3]=reply(2),
        p=>p.restored.entity.variant=spec[0].variant,p=>p.restored.entity.position[1]++,
        p=>p.mounted.entity.size[0]=1,p=>p.restored.entity.targeted=false,p=>p.mounted.entity.invisible=true,
        p=>p.restored.entity.renderer="",p=>p.restored.replies[4]=reply(0),p=>p.restored.checks[4]="data entity @s {}",
        (p,r)=>p.restored.entity.uuid=r.panels[0].mounted.entity.uuid,
        p=>p.gone=false,p=>p.collected.replies[3]=reply(1),p=>p.recovered=3]) {
        const run=sample();
        mutate(run.panels[1],run);
        assert.equal(galleryEvidence(spec,run),false,String(mutate));
    }
});

test("audit requires before, after, recovery and save transition images",()=>{
    const gallery=sample(),report={name:"demo",check:{gallery:spec},interactions:{gallery}};
    const shots=["pause","saved","world-list","reopened",...spec.flatMap((_,i)=>phases.map(p=>p+"-"+(i+1)))]
        .map(s=>"demo-gallery-"+s+".jpg");
    const inspect=()=>inspectActions(report,shots).gallery[0];
    assert.deepEqual(inspect().gaps,[]);
    assert.equal(inspect().images.length,13);
    const missing=shots.splice(8,1)[0];
    assert.deepEqual(inspect().gaps,[missing]);
    gallery.panels[0].restored.entity.uuid="different";
    assert.equal(inspect().gaps.length,2);
});
