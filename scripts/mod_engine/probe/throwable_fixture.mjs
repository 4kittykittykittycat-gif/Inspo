export function exceptionFixture(rt) {
    const exc="java/lang/IllegalArgumentException";
    const cp=[null,{tag:7,name:exc},{tag:10,owner:exc,name:"<init>",descriptor:"()V"},
        {tag:10,owner:"java/lang/Throwable",name:"fillInStackTrace",descriptor:"()Ljava/lang/Throwable;"}];
    const methods=[
        {name:"create",descriptor:"()Ljava/lang/IllegalArgumentException;",accessFlags:9,
            code:{bytes:new Uint8Array([0xbb,0,1,0x59,0xb7,0,2,0xb0]),maxStack:2,maxLocals:0,exceptionTable:[]}},
        {name:"refresh",descriptor:"(Ljava/lang/Throwable;)Ljava/lang/Throwable;",accessFlags:9,
            code:{bytes:new Uint8Array([0x2a,0xb6,0,3,0xb0]),maxStack:1,maxLocals:1,exceptionTable:[]}}
    ];
    const cls=rt.defineClass({name:"example/Source",cp,fields:[],methods,interfaces:[],accessFlags:1,superName:"java/lang/Object"});
    const [create,refresh]=methods.map(m=>rt.compileMethod(cls,m));
    const get=e=>rt.invokeVirtual(e,"getStackTrace","()[Ljava/lang/StackTraceElement;",[]);
    const set=(e,a)=>rt.invokeVirtual(e,"setStackTrace","([Ljava/lang/StackTraceElement;)V",[a]);
    return {create:()=>create(rt,[]),refresh:e=>refresh(rt,[e]),get,set};
}
