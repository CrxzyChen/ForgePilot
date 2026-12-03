import {createAudio2PublicFixture} from '../../engine/audio2-public-fixture.ts';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
export function audioRoutingFixture(parent){
 const f=createAudio2PublicFixture(parent,'audio'),{root,manifest,scene}=f;
 const put=(path,value)=>writeFileSync(join(root,path),JSON.stringify(value,null,2)+'\n');
 manifest.audio.version='native-scene-audio/3';manifest.persistence='native-persistence-mailbox/2';
 manifest.capabilities={version:'engine-capability-requirements/1',features:[{id:'server:audio-routing',contract:1,fallback:'reject'}]};
 const source=JSON.parse(readFileSync(join(root,manifest.audio.source)));source.version='native-audio-bindings/3';
 for(const o of scene.objects)for(const c of o.components){
  if(c.type==='audio:bus')Object.assign(c.data,{schemaVersion:'native-audio-bus/2',solo:false,bypass:false,send:c.data.busId==='bus:master'?'':'bus:master',sendGain:1,filterEnabled:false,cutoffHz:1000});
  if(c.type==='audio:listener')Object.assign(c.data,{schemaVersion:'native-audio-listener/2',right:{x:1,y:0,z:0},spatialModel:'equal-power-stereo'});
 }
 put(manifest.audio.source,source);put('scripts/runtime.json',manifest);put(manifest.scene,scene);
 const voices=source.voices.map((v,i)=>({voice:v.id,clip:'clip:tone-'+(i%4)}));
 writeFileSync(join(root,'scripts/ui-audio.ts'),`import {defineSystem} from '@aigame/sdk';
 const voices=${JSON.stringify(voices)} as const;
 export const update=defineSystem({onFixedUpdate(ctx){
  if(!ctx.controlAudio||!ctx.readAudio)throw Error('audio selection missing');
  const write=(p:string,value:number|boolean|string|{x:number,y:number,z:number})=>ctx.writeField('fixture:effects','instance:bus',p,value);
  if(ctx.tick===0)for(const row of voices)ctx.controlAudio({voice:row.voice,control:{op:'play',clip:row.clip,looping:true}});
  if(ctx.tick===60)write('/filterEnabled',true);
  if(ctx.tick===90)write('/cutoffHz',400);
  if(ctx.tick===120)write('/muted',true);
  if(ctx.tick===150){write('/muted',false);write('/solo',true);}
  if(ctx.tick===180){write('/solo',false);write('/bypass',true);}
  if(ctx.tick===210){write('/bypass',false);ctx.writeField('fixture:emitter','instance:emitter','/position',{x:-1,y:0,z:0});}
  if(ctx.tick===240)for(const row of voices)ctx.controlAudio({voice:row.voice,control:{op:'pause'}});
  if(ctx.tick===241&&ctx.readAudio(voices[0].voice).playing)throw Error('voice pause');
  if(ctx.tick===260)for(const row of voices)ctx.controlAudio({voice:row.voice,control:{op:'seek',frame:400}});
  if(ctx.tick===261&&ctx.readAudio(voices[0].voice).frame!==400)throw Error('voice seek');
  if(ctx.tick===280)for(const row of voices)ctx.controlAudio({voice:row.voice,control:{op:'resume'}});
  if(ctx.tick>0&&ctx.readAudio(voices[0].voice).playSequence!==1)throw Error('bus update restarted voice');
  const s=(ctx.getState()??{}) as {save?:ReturnType<NonNullable<typeof ctx.requestSave>>,ack?:boolean};
  if(ctx.tick===400)s.save=ctx.requestSave!('audio-routing');
  if(s.save&&!s.ack){const r=ctx.takePersistenceResult!(s.save);if(r){if(r.outcome.status!=='saved')throw Error('audio save failed');s.ack=true;}}
  if(ctx.tick===600){if(!s.ack)throw Error('audio save not acknowledged');ctx.requestLoad!('audio-routing');}
  ctx.setState(s);
 }});\n`);
 return {...f,root,manifest,scene,source,script:join(root,'scripts/ui-audio.ts')};
}
