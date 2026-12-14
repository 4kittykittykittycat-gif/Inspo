import {parseArgs} from "node:util";
import {checkFactories} from "./factories.mjs";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,translator}}=parseArgs({options:{site:{type:"string"},translator:{type:"string"}}});
if (!site) throw Error("Pass --site STAGED_SITE");
const rt=await loadEngine(site,{translator});
try {
    console.log("Factory and decimal symbol checks passed",checkFactories(rt));
} catch (error) {
    if (error?.__cls) throw Error(error.__cls+" "+(error.detailMessage || ""));
    throw error;
}
