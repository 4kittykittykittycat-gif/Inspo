import {canvasFrame} from "./frame_capture.mjs";

// A downward view can have missing terrain even when the sampled sections
// each contain a mesh. Measure adjoining nearly uniform JPEG tiles in the
// saved frame. Color alone cannot distinguish sky, void, water or a roof.
export function flatRegions(pixels,width,height) {
    if (![width,height].every(n=>Number.isSafeInteger(n) && n>=128 && n<=8192) ||
            pixels?.length!==width*height*4) throw Error("Expected full resolution RGBA pixels");
    const cols=width>>3,rows=height>>3,count=cols*rows;
    const flat=new Uint8Array(count);
    const center=i=>((Math.floor(i/cols)*8+4)*width+(i%cols)*8+4)*4;
    const close=(a,b)=>Math.abs(pixels[a]-pixels[b])<=3 &&
        Math.abs(pixels[a+1]-pixels[b+1])<=3 && Math.abs(pixels[a+2]-pixels[b+2])<=3;
    for (let i=0;i<count;i++) {
        const a=center(i);
        let uniform=true;
        for (let y=-3;uniform && y<=3;y+=2)
            for (let x=-3;x<=3;x+=2)
                if (!close(a,a+4*(width*y+x))) { uniform=false; break; }
        if (uniform) flat[i]=1;
    }
    let total=0,largest=0,bounds;
    for (let i=0;i<count;i++) {
        if (!flat[i]) continue;
        const todo=[i];
        let left=cols,right=-1,top=rows,bottom=-1,size=0;
        flat[i]=0;
        while (todo.length) {
            const at=todo.pop(),x=at%cols,y=Math.floor(at/cols);
            ++size;
            left=Math.min(left,x);
            right=Math.max(right,x);
            top=Math.min(top,y);
            bottom=Math.max(bottom,y);
            for (const n of [at-cols,at+cols,x?at-1:-1,x<cols-1?at+1:-1]) {
                if (flat[n] && close(center(at),center(n))) {
                    flat[n]=0;
                    todo.push(n);
                }
            }
        }
        if (size>largest) {
            largest=size;
            bounds=[8*left,8*top,8*(right+1),8*(bottom+1)];
        }
        if (size>=count/1000) total+=size;
    }
    return {width,height,tiles:count,largest,bounds,total};
}

export function skyRegions(pixels,width,height) {
    const count=width*height;
    const candidate=new Uint8Array(count);
    // A downward view can reveal the sky through a thin unloaded seam.
    // Work at full resolution. An eight-pixel grid can miss the entire gap.
    for (let p=0,i=0;p<count;p++,i+=4) {
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        if (r>=96 && g-r>=9 && b-g>=12 && b>=235) candidate[p]=1;
    }
    let largest=0,bounds;
    const todo=[];
    const add=(p,i)=>{
        const j=p*4;
        if (candidate[p] && Math.abs(pixels[i]-pixels[j])<=5 &&
            Math.abs(pixels[i+1]-pixels[j+1])<=5 && Math.abs(pixels[i+2]-pixels[j+2])<=5) {
            todo.push(p);
            candidate[p]=0;
        }
    };
    for (let p=0;p<count;p++) if (candidate[p]) {
        candidate[p]=0;
        todo.push(p);
        let size=0,left=width,right=-1,top=height,bottom=-1;
        while (todo.length) {
            const n=todo.pop(),x=n%width,y=(n-x)/width,i=n*4;
            size++;
            left=Math.min(left,x);
            top=Math.min(top,y);
            right=Math.max(right,x);
            bottom=Math.max(bottom,y);
            if (x) add(n-1,i);
            if (x+1<width) add(n+1,i);
            if (y) add(n-width,i);
            if (y+1<height) add(n+width,i);
        }
        if (size>largest) {
            largest=size;
            bounds=[left,top,right+1,bottom+1];
        }
    }
    return {largest,bounds};
}

// Decode the *saved* JPEG in the test browser, without another read from
// WebGL. A later paint could have completely different chunk coverage.
export async function readSurface(jpeg,measure,sky) {
    const binary=atob(jpeg),bytes=new Uint8Array(binary.length);
    for (let i=0;i<bytes.length;i++) bytes[i]=binary.charCodeAt(i);
    const image=await createImageBitmap(new Blob([bytes],{type:"image/jpeg"}));
    try {
        const {width,height}=image;
        const context=new OffscreenCanvas(width,height).getContext("2d");
        context.drawImage(image,0,0);
        const pixels=context.getImageData(0,0,width,height).data;
        return {...measure(pixels,width,height),sky:sky(pixels,width,height)};
    } finally {
        image.close();
    }
}

// Return the exact JPEG and its two measurements together. Do not send
// the saved image back through the inspector or substitute raw pixels for
// the JPEG. A compositor fallback must be measured independently.
export async function measuredSurface(driver,name) {
    const analyze=data=>"("+readSurface+")("+data+","+flatRegions+","+skyRegions+")";
    let sample;
    const read=async()=>{
        sample=await driver.ev("("+canvasFrame+")().then(async data=>data?"+
            "({data,stats:await "+analyze("data")+"}):null)");
        return sample?.data;
    };
    const frame=driver.canvasShot ? await driver.canvasShot(name,read) : {data:await driver.shot(name)};
    const jpeg=frame.data;
    if (typeof jpeg!=="string" || !jpeg.length) throw Error("Missing terrain frame "+name);
    if (frame.canvas) {
        if (sample?.data!==jpeg || !sample.stats) throw Error("Mismatched terrain sample "+name);
        return sample.stats;
    }
    return driver.ev(analyze(JSON.stringify(jpeg)));
}

// This is a rejection signal for downward Overworld views, never a verdict.
// Retain every attempt. If the first frame looks incomplete, require two
// consecutive clear frames at the same camera position before proceeding.
export async function captureSurface(driver,label,record,now=Date.now,inspectEdge) {
    const start=now(),limit=Math.min(driver.worldMs,120000);
    const frames=record.frames=[];
    let previousClear=false,turned=false;
    for (;;) {
        const name=frames.length ? label+"-retry-"+frames.length : label;
        const began=now();
        const stats=await measuredSurface(driver,name);
        const elapsed=now()-start;
        if (!stats || !Number.isInteger(stats.tiles) || !Number.isInteger(stats.largest) ||
                !Number.isSafeInteger(stats.sky?.largest) || stats.sky.largest<0 ||
                stats.tiles<1 || stats.largest<0 || stats.largest>stats.tiles)
            throw Error("Invalid terrain observations");
        // Reject a smooth sky patch as small as two 8x8 tiles, even
        // when the patch is too narrow to contain any complete tile.
        const clear=stats.largest*100<stats.tiles && stats.sky.largest<128;
        frames.push({name,elapsed,...stats,clear});
        if (elapsed>limit) break;
        if (clear && (previousClear || frames.length===1)) return record.complete=true;
        previousClear=clear;
        // Slow rendered frames already consume the retry interval. Keep
        // clear images at least 1.2 seconds apart, including after a stall.
        const cost=elapsed-(began-start);
        const delay=clear ? 1200 : Math.max(1200,Math.min(8000,1000*2**frames.length)-cost);
        if (elapsed+delay>=limit) break;
        if (!turned && inspectEdge && !clear && frames.length>1 && !frames.at(-2).clear) {
            const move=await inspectEdge(stats,start+limit);
            if (move) {
                record.turn={after:name,...move};
                turned=true;
            }
        }
        // A camera inspection consumes the same retry interval. It can
        // never buy extra time or satisfy the two-frame requirement.
        const remaining=now()-start;
        if (remaining>=limit) break;
        await driver.sleep(Math.max(0,elapsed+delay-remaining));
    }
    return record.complete=false;
}
