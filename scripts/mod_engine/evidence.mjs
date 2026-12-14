import {createHash} from "node:crypto";
import {closeSync,lstatSync,openSync,readdirSync,readFileSync,readSync} from "node:fs";
import {join,relative,sep} from "node:path";
import {isDeepStrictEqual} from "node:util";

export function evidencePath(path) {
    if (typeof path !== "string" || !/^build\/(?:[a-zA-Z0-9_-][a-zA-Z0-9._-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(path))
        throw Error("Invalid evidence path " + path);
    let parent = ".";
    for (const part of path.split("/")) {
        parent = join(parent,part);
        if (lstatSync(parent).isSymbolicLink()) throw Error("Symbolic link in " + path);
    }
    return path;
}

function hashFile(path,buffer) {
    const fd = openSync(path,"r");
    const h = createHash("sha256");
    try {
        let n;
        while ((n=readSync(fd,buffer,0,buffer.length,null))>0) h.update(buffer.subarray(0,n));
        return h.digest("hex");
    } finally {
        closeSync(fd);
    }
}

// Hash the complete served tree, including the worker, engine classes, table,
// loader, assets, version and any compressed variants. Paths are relative so
// moving a byte-identical stage to a different directory preserves its digest.
export function distribution(root) {
    evidencePath(root);
    const names = [];
    function walk(dir) {
        for (const entry of readdirSync(dir,{withFileTypes:true})) {
            const path = join(dir,entry.name);
            if (entry.isDirectory()) walk(path);
            else if (entry.isFile()) names.push(relative(root,path).split(sep).join("/"));
            else throw Error("Non-regular entry in " + dir);
        }
    }
    walk(root);
    const h = createHash("sha256");
    const buffer = Buffer.allocUnsafe(512*1024);
    for (const name of names.sort()) {
        h.update(name).update("\0").update(hashFile(join(root,name),buffer)).update("\n");
    }
    return {root,files:names.length,sha256:h.digest("hex")};
}

export function auditFiles(review,sites=new Map()) {
    const reports = new Map();
    if (!review.files || !Object.keys(review.files).length) throw Error("Missing evidence manifest");
    for (const [path,digest] of Object.entries(review.files)) {
        const data = readFileSync(evidencePath(path));
        if (createHash("sha256").update(data).digest("hex") !== digest) throw Error("Evidence changed " + path);
        if (path.endsWith(".json")) {
            const record = JSON.parse(data);
            if (review.check && record.check && !isDeepStrictEqual(review.check,record.check))
                throw Error("Check settings changed " + path);
            reports.set(path,record);
        }
    }
    if (review.site) {
        for (const name of ["minecraft-web-jvm-translator.js","wasm-gc/classes263m.wasm"]) {
            if (!Object.hasOwn(review.files,review.site.root+"/"+name)) throw Error("Missing staged artifact " + name);
        }
        const {root} = review.site;
        if (!sites.has(root)) sites.set(root,distribution(root));
        if (!isDeepStrictEqual(review.site,sites.get(root))) throw Error("Staged distribution changed");
    }
    return reports;
}
