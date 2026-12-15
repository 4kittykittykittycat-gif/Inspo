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

// Decode the *saved* JPEG in the test browser, without another read from
// WebGL. A later paint could have completely different chunk coverage.
export async function readSurface(jpeg,measure) {
    const binary=atob(jpeg),bytes=new Uint8Array(binary.length);
    for (let i=0;i<bytes.length;i++) bytes[i]=binary.charCodeAt(i);
    const image=await createImageBitmap(new Blob([bytes],{type:"image/jpeg"}));
    try {
        const {width,height}=image;
        const context=new OffscreenCanvas(width,height).getContext("2d");
        context.drawImage(image,0,0);
        return measure(context.getImageData(0,0,width,height).data,width,height);
    } finally {
        image.close();
    }
}

// This is a rejection signal for downward Overworld views, never a verdict.
// Retain every attempt. If the first frame looks incomplete, require two
// consecutive clear frames at the same camera position before proceeding.
export async function captureSurface(driver,label,record,now=Date.now) {
    const start=now(),limit=Math.min(driver.worldMs,120000);
    const frames=record.frames=[];
    let previousClear=false;
    for (;;) {
        const name=frames.length ? label+"-retry-"+frames.length : label;
        const jpeg=await driver.shot(name);
        if (typeof jpeg!=="string" || !jpeg.length) throw Error("Missing terrain frame "+name);
        const stats=await driver.ev("("+readSurface+")("+JSON.stringify(jpeg)+","+flatRegions+")");
        const elapsed=now()-start;
        if (!stats || !Number.isInteger(stats.tiles) || !Number.isInteger(stats.largest) ||
                stats.tiles<1 || stats.largest<0 || stats.largest>stats.tiles)
            throw Error("Invalid terrain observations");
        const clear=stats.largest*100<stats.tiles;
        frames.push({name,elapsed,...stats,clear});
        if (elapsed>limit) break;
        if (clear && (previousClear || frames.length===1)) return record.complete=true;
        previousClear=clear;
        const delay=clear ? 1200 : Math.min(16000,1000*2**frames.length);
        if (elapsed+delay>=limit) break;
        await driver.sleep(delay);
    }
    return record.complete=false;
}
