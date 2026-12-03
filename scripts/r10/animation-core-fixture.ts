import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { sampleAnimationMachineSkin } from '../../studio/animation/animation-state-machine.ts';
const input=JSON.parse(readFileSync(process.argv[2],'utf8'));
const cases=[];
for(const frame of input.frames.filter((frame:{mode:string})=>frame.mode==='machine')) {
  const source=parseAnimationSource(readFileSync(join(frame.root,frame.sourcePath),'utf8'));
  for(const actor of frame.actors) cases.push({source,tick:frame.tick,state:actor.binding.checkpoint.state,expected:actor.expected,
    palettes:source.skins.map(skin=>({skinId:skin.id,values:Object.fromEntries(sampleAnimationMachineSkin(source,actor.binding.checkpoint.state,skin.id))}))});
}
writeFileSync(process.argv[3],JSON.stringify({cases}));
