import {audioRoutingFixture} from '../audio/fixture.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
export function audioAdvancedFixture(parent){
 const f=audioRoutingFixture(parent),put=(path,value)=>writeFileSync(join(f.root,path),JSON.stringify(value,null,2)+'\n');
 f.manifest.audio.version='native-scene-audio/4';f.source.version='native-audio-bindings/4';
 f.manifest.capabilities.features.push({id:'server:audio-advanced',contract:1,fallback:'reject'});
 put('scripts/runtime.json',f.manifest);put(f.manifest.audio.source,f.source);
 let code=readFileSync(f.script,'utf8');code=code.replace('if(ctx.tick===240)',`if(ctx.tick===300)ctx.writeField('fixture:master','instance:bus','/bypass',true);
  if(ctx.tick===330)ctx.writeField('fixture:master','instance:bus','/bypass',false);
  if(ctx.tick===350)ctx.writeField('fixture:listener','instance:listener','/right',{x:-1,y:0,z:0});
  if(ctx.tick===240)`);
 writeFileSync(f.script,code);return f;
}
