import assert from 'node:assert/strict';import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';import {resolve,join,dirname} from 'node:path';import {pathToFileURL} from 'node:url';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-numeric-before',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-numeric-before/run-')),files:string[]=[];
const sources=['studio/animation/native-controller-bounds.ts','studio/animation/native-controller-palette.ts','studio/resource-validation/native-animation-pose.ts','studio/engine-math/animation-math.ts'];
await runEngineGate('R15','r15-render-animation/1','controller-numeric-allocation-before','BASELINE',[
 {id:'original-owned-pose-copy-joint-box-reductions-and-allocating-palette-compositions',run(){
  const bounds=readFileSync(sources[0],'utf8'),palette=readFileSync(sources[1],'utf8'),pose=readFileSync(sources[2],'utf8'),math=readFileSync(sources[3],'utf8');
  assert(bounds.includes('const terms=['));assert(bounds.includes('const matrix=Array.from({length:16}'));assert(palette.includes('multiplyAnimationMatrices(multiplyAnimationMatrices('));assert(pose.includes('return Array.from(value, v =>'));assert(!math.includes('export function multiplyAnimationMatricesInto'));
  for(const source of sources){const text=readFileSync(source,'utf8').replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/gu,(_all,_quote,specifier)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(source),specifier)).href));const target=join(out,source.split('/').at(-1)!);writeFileSync(target,text);files.push(target);}
  return{originals:files,scope:'Exact original numerical source and current allocation pattern frozen before scratch/scalar implementation. Import paths alone made addressable in isolated source copies; algorithms and field admission untouched. No default performance qualification.'};
 }}
],['scripts/engine/check-r15-controller-numeric-allocation-baseline.ts','docs/design/R15-CONTROLLER-NUMERIC-ALLOCATION-CONTRACT.json',...sources],()=>files);
