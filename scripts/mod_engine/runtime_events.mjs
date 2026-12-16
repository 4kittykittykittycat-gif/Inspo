// Chrome captures a second inspector stack on every exception, including
// internally caught Java exceptions. The checker reads console arguments and
// exception descriptions. It never uses the separate CDP stackTrace field.
// Keep Runtime events enabled, including in workers. This setting does not
// change Error.stackTraceLimit, Java traces or CPU profiler stacks.
export async function observeRuntime(request) {
    await request("Runtime.enable");
    try {
        await request("Runtime.setMaxCallStackSizeToCapture",{size:8});
        return 8;
    } catch (error) {
        // Optional protocol command. Keep normal monitoring on older hosts.
        if (!/wasn't found|not found|not supported|unknown method/i.test(error.message)) throw error;
        return null;
    }
}

export function runtimeMessage({method,params},worker) {
    if (method==="Runtime.consoleAPICalled") {
        const text=(worker?"{W} ":"")+params.args.map(a=>a.value!==undefined?String(a.value):(a.description||"")).join(" ");
        return {type:params.type,text,error:params.type==="error" || /\[ERROR\]|\[FATAL\]/.test(text)};
    }
    if (method==="Runtime.exceptionThrown") {
        const d=params.exceptionDetails;
        return {type:"uncaught",text:"UNCAUGHT "+(d.exception?.description || d.text),error:true};
    }
}
