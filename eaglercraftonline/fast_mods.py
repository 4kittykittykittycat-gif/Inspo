"""Adding a mod keeps what the mods before it already did (called by apply.py on minecraft-web-jvm-translator.js).

Webcraft saves the classes that mixins changed, but forgets them all when the list of mods changes: with Fabric API that is
about 600 classes and most of the loading time. Here every class is kept as long as the mixins on it are the same ones, from
the same jars. Fabric API's own part comes finished with the file (seed.py)."""


def patch(s):
    def ed(name, old, new, count=1):
        nonlocal s
        n = s.count(old)
        if n != count:
            raise SystemExit("fast_mods.py: %s: found %d times" % (name, n))
        s = s.replace(old, new)

    # 1. The one plugin of Fabric API only asks whether another mod brings its own renderer.
    ed('pluginFree','if(!cfg||cfg.parent||typeof cfg.plugin==="string"&&cfg.plugin.trim())return false;}',
     'if(!cfg||cfg.parent||typeof cfg.plugin==="string"&&cfg.plugin.trim()&&!eoPlainPlugin(c,cfg))return false;}')
    ed('eoPlainPlugin','function pluginFree(){\n','''// Fabric API's Indigo plugin has one rule: its mixins apply unless a mod declares its own renderer.
function eoPlainPlugin(c,cfg){
if(cfg.plugin.trim()!=="net.fabricmc.fabric.impl.client.indigo.IndigoMixinConfigPlugin"||!c.mod||c.mod.id!=="fabric-renderer-indigo")return false;
const l=rt._modLoader;
return !!(l&&_IA(l.mods))&&!l.mods.some(function(m){const k=m&&m.json&&m.json.custom;return !!k&&Object.prototype.hasOwnProperty.call(k,"fabric-renderer-api-v1:contains_renderer");});}
function pluginFree(){
''')
    # 2. One signature for a target, whichever way its mixins were found: which mixins of which jars, and access wideners.
    ed('live sig','sigs.set(tn,JSON.stringify([mc.key,effective]));}','''const byCfg=new Map();
for(const e of effective){if(!byCfg.has(e[0]))byCfg.set(e[0],[]);byCfg.get(e[0]).push(e[3]);}
sigs.set(tn,byCfg);}
eoSignatures(sigs);''')
    ed('static add','s.add(JSON.stringify([cSig,mxInternal]));foundTgt=true;',
     'if(!s.has(c.name))s.set(c.name,[]);if(s.get(c.name).indexOf(mxInternal)<0)s.get(c.name).push(mxInternal);foundTgt=true;')
    ed('static map','let s=byTarget.get(norm);\nif(!s){s=new Set();byTarget.set(norm,s);}','let s=byTarget.get(norm);\nif(!s){s=new Map();byTarget.set(norm,s);}')
    ed('static sig','''for(const[tn,cfgs]of byTarget){
const cfgArr=JSON.stringify(Array.from(cfgs));
const atArr=atByTarget.has(tn)?atByTarget.get(tn).slice().sort().join(";"):"";
sigs.set(tn,cfgArr+"|"+atArr);}''','''for(const[tn,cfgs]of byTarget)sigs.set(tn,cfgs);
eoSignatures(sigs);''')
    ed('eoSignatures','function analyzeLiveTargets(){\n','''function eoSignatures(sigs){
const aw=new Map(),loader=rt._modLoader,mode=(INTERMEDIARY_CLASSES.size>0?1:0)+(SRG_METHODS.size>0?2:0);
if(loader&&loader.mods)for(const m of loader.mods){
const p=m&&m.json&&typeof m.json.accessWidener==="string"?m.json.accessWidener:null,e=p&&m.dir&&m.dir.entries?m.dir.entries.get(p):null;
if(!e)continue;
for(const raw of decodeUtf8Bytes(extractZipEntry(m.dir,e,false)).split(/\\r?\\n/)){
const ln=raw.split("#")[0].trim(),ps=ln.split(/\\s+/);
if(!ln||ln.startsWith("accessWidener")||ps.length<3||!ps[2])continue;
const tn=ps[2].replace(/\\./g,"/");
if(!aw.has(tn))aw.set(tn,new Set());
aw.get(tn).add(ln);}}
for(const[tn,cfgs]of sigs){
const list=[];
for(const c of o.configs)if(cfgs.has(c.name))list.push([c.name,c.mod.id,c.level,jarHashOfMod(c.mod),cfgs.get(c.name).slice().sort()]);
sigs.set(tn,JSON.stringify([mode,list,aw.has(tn)?Array.from(aw.get(tn)).sort():0]));}}
/** Packages of mixins with the jar they come from: a helper class there is the same as long as its jar is. */
function eoPackages(){
const out=[];
for(const c of o.configs){
const cfg=readMixinConfig(c),pkg=cfg&&String(cfg.package||"").replace(/\\./g,"/");
if(pkg)out.push([pkg.endsWith("/")?pkg:pkg+"/",c.name+":"+jarHashOfMod(c.mod)]);}
return out;}
/** static accessors and the classes they belong to hold names of the run that wrote them, so they are taken together */
function eoIfaces(byTarget){
const m=new Map();
if(byTarget)for(const[tn,ifs]of byTarget)for(const i of ifs){if(!m.has(i))m.set(i,[]);m.get(i).push(tn);}
return m;}
/** Takes from an earlier start what the mods of this one do not change. Returns the targets that are left to do. */
function eoReuse(snap,sigs,ifacesByTarget){
const old=new Map(snap.sigs),known=new Set(snap.targets),rows=new Map(),ifs=eoIfaces(ifacesByTarget),oldIfs=new Map(snap.ifaces),good=new Set();
for(const r of snap.transformed)if(r&&typeof r[0]==="string")rows.set(r[0],r);
const foreign=function(r){return !!r[1]&&(bytesContainAscii(r[1],"org/spongepowered/asm/synthetic/")||bytesContainAscii(r[1],"$Args$"));};
for(const[tn,sig]of sigs){
if(old.get(tn)!==sig)continue;
const r=rows.get(tn);
if(r===undefined?!known.has(tn)||!EM.isTable(tn)&&!(ifacesByTarget&&ifacesByTarget.has(tn)&&rt._classExists(tn)):!foreign(r))good.add(tn);}
for(let again=true;again;){
again=false;
for(const[i,tgts]of ifs){
const was=oldIfs.get(i),same=was&&rows.has(i)&&was.length===tgts.length&&tgts.every(function(t){return was.indexOf(t)>=0&&good.has(t);});
if(!same)for(const t of tgts)if(good.delete(t))again=true;}
for(const[i,was]of oldIfs)if(!ifs.has(i))for(const t of was)if(good.delete(t))again=true;}
const pk=eoPackages(),oldPk=new Set(snap.pkgs.map(function(p){return p.join("|");}));
for(const[n,r]of rows){
let take=good.has(n);
if(!take&&!sigs.has(n)){
if(ifs.has(n))take=ifs.get(n).every(function(t){return good.has(t);});
else{const mine=pk.filter(function(p){return n.startsWith(p[0]);});
take=mine.length>0&&mine.every(function(p){return oldPk.has(p.join("|"));})&&!oldIfs.has(n)&&!foreign(r);}}
if(take)cachedMap.set(n,r[1]===null||r[1]===undefined?null:{bytes:r[1],edits:r[2]||null,base:r[3]||null,restored:r[4]||null});}
for(const e of snap.extras)if(!extrasMap.has(e[0]))extrasMap.set(e[0],e[1]);
return good;}
function analyzeLiveTargets(){
''')
    # 3. use it
    a=s.index('if(mc&&mc.incHit&&mc.incHit.v===5&&mc.incHit.side===o.side&&_IA(mc.incHit.byKey)){\nconst incMap'); b=s.index('if(staticConfigs&&incSigByTarget.size>0&&reusedTargets.size===incSigByTarget.size){')
    s=s[:a]+'''let best=null,most=0;
for(const c of mc&&mc.snaps||[]){
if(!c||c.v!==6||c.side!==o.side||!_IA(c.sigs)||!_IA(c.transformed)||!_IA(c.ifaces)||!_IA(c.pkgs)||!_IA(c.extras))continue;
let n=0;
for(const[tn,sig]of c.sigs)if(incSigByTarget.get(tn)===sig)n++;
if(n>most){best=c;most=n;}}
if(best!==null)for(const tn of eoReuse(best,incSigByTarget,incIfacesByTarget))reusedTargets.add(tn);
'''+s[b:]
    # 4. save it
    a=s.index('try{\nif(staticConfigs){\nconst transformed=[];'); b=s.index('}catch(_e){}}\nfunction scheduleSaveCache(now){')
    s=s[:a]+'''try{
const transformed=[];
for(const[k,v]of cachedMap){
if(v===null)transformed.push([k,null]);
else transformed.push([k,v.bytes,v.edits,v.base,v.restored]);}
const extras=[];
for(const[k,v]of extrasMap)extras.push([k,v]);
const left=new Set(dropped.map(function(d){return String(d.target||"").replace(/\\./g,"/");}));
const sigs=incSigByTarget?Array.from(incSigByTarget).filter(function(e){return !failedTargets.has(e[0])&&!left.has(e[0]);}):[];
mc.save(mc.key,{v:6,side:o.side,ts:Date.now(),pluginFree:staticConfigs,targets:Array.from(targets),owned:owned.slice(),
dropped:dropped.slice(),launcher:launcher?Array.from(launcher):null,transformed,extras,sigs,
ifaces:Array.from(eoIfaces(incIfacesByTarget)),pkgs:eoPackages()},mc.lastKey);
'''+s[b:]
    ed('hit v','mc.hit.v===5','mc.hit.v===6')
    # a full hit keeps its signatures for a later save
    ed('hit sigs','const t1=clock();\ntimes.setup=t1-t0;\ntimes.prepare=0;\nready=true;\nEM.options.transform=transform;\nEM.options.edits=getEdits;\nEM.options.base=getBase;\nEM.options.restored=getRestored;\nEM.options.generate=generate;\nfor(const n of targets)if(EM.isTable(n)&&!rt.isAuthProtectedClass(n))rt._resolveClassNoInit(n);\nEM.restoreCallers();\ntimes.apply=clock()-t1;\nif(typeof console!=="undefined"&&console.log)console.log("[mods] "+o.side+" mixin cache hit',
     'if(_IA(hit.sigs))incSigByTarget=new Map(hit.sigs);\nif(_IA(hit.ifaces)){incIfacesByTarget=new Map();for(const[i,ts]of hit.ifaces)for(const t of ts){if(!incIfacesByTarget.has(t))incIfacesByTarget.set(t,new Set());incIfacesByTarget.get(t).add(i);}}\nconst t1=clock();\ntimes.setup=t1-t0;\ntimes.prepare=0;\nready=true;\nEM.options.transform=transform;\nEM.options.edits=getEdits;\nEM.options.base=getBase;\nEM.options.restored=getRestored;\nEM.options.generate=generate;\nfor(const n of targets)if(EM.isTable(n)&&!rt.isAuthProtectedClass(n))rt._resolveClassNoInit(n);\nEM.restoreCallers();\ntimes.apply=clock()-t1;\nif(typeof console!=="undefined"&&console.log)console.log("[mods] "+o.side+" mixin cache hit')
    # 5. storage: the entry, and which one was the latest of this engine
    ed('write','function writeMixinCache(key,entry){\nif(!key||!entry)return;','function writeMixinCache(key,entry,last){\nif(!key||!entry)return;')
    ed('write2','os.put(entry,key);\n','os.put(entry,key);\nif(last)os.put({ts:Date.now(),key},last);\n')
    ed('old keys','/^v1[34]:/.test(k)','/^v1[3-6]:/.test(k)')
    ed('key','const key="v15:"+side','const key="v18:"+side')
    a=s.index('const incKey="v16:"'); b=s.index('const jarMap=Object.create(null);')
    s=s[:a]+'''const lastKey="v19:"+side+":"+pd[0]+":"+pd[1]+":"+pd[2];
const hit=await readMixinCache(key),snaps=[];
// Mods that decide at every start what they change: never the whole entry, but still each class that stayed the same.
if(hit&&hit.pluginFree!==true){snaps.push(hit);hit=null;}
else if(!hit){
const last=await readMixinCache(lastKey),e=last&&last.key?await readMixinCache(last.key):null;
if(e)snaps.push(e);}
'''+s[b:]
    ed('ret','cache:{key,hit:both[0],incKey,incHit:both[1],jarHashes:jarMap,save:writeMixinCache}','cache:{key,hit,lastKey,snaps,jarHashes:jarMap,save:writeMixinCache}')
    # 6. Fabric API's own part comes finished with the file (seed.py), for the first start with mods
    ed('seed call','const hit=await readMixinCache(key),snaps=[];','let hit=await readMixinCache(key);const snaps=[];\nif(!hit&&!(await readMixinCache(lastKey)))await eoSeed(pd,side);')
    ed('seed','async function prepareMixinCache(','''/** Fabric API's finished classes, which come in the page: stored for both sides before the first start with mods. */
async function eoSeed(pd,side){
const doc=globalScope.document;
if(!doc||side!=="client")return;
try{
if(doc.readyState==="loading")await new Promise(function(ok){doc.addEventListener("DOMContentLoaded",ok,{once:true});});
const el=doc.getElementById("p-mxseed");
if(!el)return;
const text=atob(el.textContent.trim()),packed=new Uint8Array(text.length);
for(let i=0;i<packed.length;i++)packed[i]=text.charCodeAt(i);
const raw=new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
const n=new DataView(raw.buffer).getUint32(0),head=JSON.parse(new TextDecoder().decode(raw.subarray(4,4+n)));
if(head.engine!==pd.join(":"))return;
let at=4+n;
const back=function(v){
if(v&&typeof v==="object"){
if(typeof v.$b==="number"){const b=raw.slice(at,at+v.$b);at+=v.$b;return b;}
for(const k of _OK(v))v[k]=back(v[k]);}
return v;};
for(const e of head.entries){
const entry=back(e.entry);
entry.ts=Date.now();
await writeMixinCache(e.key,entry,"v19:"+entry.side+":"+head.engine);}
if(typeof console!=="undefined"&&console.log)console.log("[mods] Fabric API's prepared classes are stored");
}catch(e){if(typeof console!=="undefined"&&console.warn)console.warn("[mods] Prepared classes not used: "+formatErrorShort(e));}}
async function prepareMixinCache(''')
    # writes can be waited for
    ed('w1','if(!key||!entry)return;\nopenMixinCacheDb().then(function(db){\nif(!db)return;\n','if(!key||!entry)return Promise.resolve();\nreturn openMixinCacheDb().then(function(db){\nif(!db)return;\nreturn new Promise(function(written){\n')
    ed('w2','tx.oncomplete=tx.onabort=function(){db.close();};','tx.oncomplete=tx.onabort=function(){db.close();written();};')
    ed('w3','}catch(e){\ndb.close();\nif(typeof console!=="undefined"&&console.warn)console.warn("[mods] Could not save Mixin cache: "+formatErrorShort(e));}});}','}catch(e){\ndb.close();written();\nif(typeof console!=="undefined"&&console.warn)console.warn("[mods] Could not save Mixin cache: "+formatErrorShort(e));}});});}')
    s=s.replace('if(mc.key&&mc.incKey&&!configErrors){','if(mc.key&&!configErrors){')
    ed('targets','for(const tCls of incSigByTarget.keys())targets.add(tCls);','{const known=new Set(best.targets);for(const tCls of incSigByTarget.keys())if(known.has(tCls))targets.add(tCls);}')

    # fast text search in class files
    ed('contains','function bytesContainAscii(hay,needle){\nconst hLen=hay.length,nLen=needle.length;\nif(nLen===0||hLen<nLen)return false;\n','const eoLatin=new TextDecoder("latin1");\nfunction bytesContainAscii(hay,needle){\nconst hLen=hay.length,nLen=needle.length;\nif(nLen===0||hLen<nLen)return false;\nif(hLen>2048&&hay instanceof Uint8Array)try{return eoLatin.decode(hay).includes(needle);}catch(_e){}\n')
    ed('names','mixin incremental cache hit (','mixin partly new list, nothing to redo (')
    return s
