import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {readJson} from './evidence.ts';
const preparedPath=process.argv[2];assert(preparedPath);
const prepared=readJson(preparedPath);
const child=spawn(prepared.runtimeExecutable,[resolve('scripts/engine/check-r17-bundled-preview-worker-cost.mjs'),resolve(preparedPath)],{windowsHide:true,stdio:'inherit',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
child.once('error',error=>{console.error(error);process.exitCode=1;});
child.once('close',code=>{process.exitCode=code??1;});
