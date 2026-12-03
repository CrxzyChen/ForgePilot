import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,relative,sep,dirname} from 'node:path';
import {structuredProgressSource} from './n15-structured-progress-source.mjs';
import {describeRuntimeSdk} from '../studio/capabilities/game-sdk-description.ts';
import {prepareNativeProject} from '../studio/compiler/native-project-loader.ts';
import {inspectGameRuntimeSelection} from '../studio/capabilities/runtime-support.ts';
const [baseArg,outArg]=process.argv.slice(2);assert(baseArg&&outArg);const base=resolve(baseArg),out=resolve(outArg);
cpSync(base,out,{recursive:true,filter:p=>!relative(base,p).split(sep).some(x=>['.aigame','out','.ai','.codex','.agents'].includes(x))});
const files=structuredProgressSource(out,readFileSync('sdk/game-sdk/game-sdk.d.ts','utf8'));
files['scripts/save-recovery.ts']='// Inventory and quests belong to versioned Runtime progress.\n'+files['scripts/save-recovery.ts'];
for(const[p,s]of Object.entries(files)){mkdirSync(dirname(join(out,p)),{recursive:true});writeFileSync(join(out,p),s);}
const selection=inspectGameRuntimeSelection(out);assert(!selection.problem,JSON.stringify(selection));assert.equal(selection.gameFlow,'native-game-flow/2');
const sdk=describeRuntimeSdk(out);assert.equal(sdk.state,'selection-checked');for(const name of ['getGameState','setGameState','requestGameFlow']){const op=sdk.operations.find(x=>x.name===name||x.id===name||x.name==='ctx.'+name);assert(op,JSON.stringify(sdk.operations.map(x=>Object.keys(x))));assert.equal(op.state,'available');assert.equal(op.requiredCapability,'native-game-flow/2');}
prepareNativeProject(out);
console.log(JSON.stringify({status:'PASS',out,changedFiles:Object.keys(files),selection:sdk.state}));
