import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
const child=spawn(resolve('node_modules/electron/dist/electron.exe'),[resolve('scripts/engine/diagnose-r17-compile-cache-release.mjs')],{windowsHide:true,stdio:'inherit',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
child.once('error',e=>{console.error(e);process.exitCode=1;});child.once('close',code=>{process.exitCode=code??1;});
