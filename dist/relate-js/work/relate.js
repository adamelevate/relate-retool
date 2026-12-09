/* @ts-self-types="./relate.d.ts" */
import * as wasm from "./relate_bg.wasm.js";
import { __wbg_set_wasm } from "./relate_bg.js";

__wbg_set_wasm(wasm);
wasm.__wbindgen_start();
export {
    RelateDb, __start, renderResult
} from "./relate_bg.js";
