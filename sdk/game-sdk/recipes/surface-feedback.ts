/** Opt-in Game SDK 2 recipe, not a new runtime API. Copy into a selected
 * Project10/rendering1/audio2 module and bind authored semantic components.
 * Authoritative damage never depends on a cosmetic slot being available. */
import type { GameContext, Json, SemanticId } from '@aigame/sdk';
export type V3 = [number, number, number];
export type Hit = { target: string; surface: string; point: V3; normal: V3; distance: number };
export type Surface = { target: string; surface: string; min: V3; max: V3; triangles?: V3[][] };
export type FeedbackState = { sequence: number; emitted: number; omitted: number; last: Record<string, number> };
export type Layer = { slots: string[]; scale: V3; orient: boolean };
export type Response = { layers: Layer[]; voices?: { object: string; voice: string; clip: string }[] };
export type Responses = Record<string, Response>;
export const feedbackState = (): FeedbackState => ({ sequence: 0, emitted: 0, omitted: 0, last: {} });
const sub = (a: V3, b: V3): V3 => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot = (a: V3,b: V3) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a: V3,b: V3): V3 => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function normalized(v: V3): V3 {const l=Math.hypot(...v);if(!Number.isFinite(l)||l<1e-8)throw Error('FEEDBACK_DIRECTION_INVALID');return v.map(n=>n/l) as V3;}
function box(origin: V3,d: V3,s: Surface): {distance:number;normal:V3}|null {
  let near=-Infinity,far=1000,normal:V3=[0,1,0],exitNormal:V3=[0,1,0];
  for(let axis=0;axis<3;axis++){
    if(Math.abs(d[axis])<1e-8){if(origin[axis]<s.min[axis]||origin[axis]>s.max[axis])return null;continue;}
    let a=(s.min[axis]-origin[axis])/d[axis],b=(s.max[axis]-origin[axis])/d[axis];
    if(a>b)[a,b]=[b,a];
    if(a>near){near=a;normal=[0,0,0];normal[axis]=d[axis]>0?-1:1;}
    if(b<far){far=b;exitNormal=[0,0,0];exitNormal[axis]=d[axis]>0?1:-1;}if(near>far)return null;
  }
  return near>0.001?{distance:near,normal}:far>0.001?{distance:s.triangles?0:far,normal:exitNormal}:null;
}
/** Authored collision proxies; triangles are exact to their authored surface,
 * boxes are intentionally proxies. Broad phase rejects before triangle work.
 * Called on shots, never an unconditional per-Tick whole-world query. */
export function traceSurfaces(origin: V3,direction: V3,surfaces: Surface[],maxDistance=600): Hit|null {
  if(!origin.every(Number.isFinite)||!Number.isFinite(maxDistance)||maxDistance<=0)throw Error('FEEDBACK_RAY_INVALID');
  const d=normalized(direction);let nearest:Hit|null=null;
  for(const s of surfaces){
    const bounds=box(origin,d,s);if(!bounds||bounds.distance>maxDistance||nearest&&bounds.distance>nearest.distance)continue;
    let hit=s.triangles?null:bounds;
    for(const tri of s.triangles??[]){
      const [a,b,c]=tri,e1=sub(b,a),e2=sub(c,a),p=cross(d,e2),det=dot(e1,p);
      if(Math.abs(det)<1e-8)continue;
      const t=sub(origin,a),u=dot(t,p)/det;if(u<0||u>1)continue;
      const q=cross(t,e1),v=dot(d,q)/det;if(v<0||u+v>1)continue;
      const distance=dot(e2,q)/det;if(distance<=.001||distance>maxDistance||hit&&distance>=hit.distance)continue;
      let normal=normalized(cross(e1,e2));if(dot(normal,d)>0)normal=normal.map(n=>-n) as V3;
      hit={distance,normal};
    }
    if(hit&&hit.distance<=maxDistance&&(!nearest||hit.distance<nearest.distance))nearest={...hit,target:s.target,surface:s.surface,point:origin.map((v,i)=>v+d[i]*hit.distance) as V3};
  }
  return nearest;
}
const vec=(v: V3)=>({x:v[0],y:v[1],z:v[2]});
function write(c:GameContext,o:string,part:string,pointer:string,value:unknown){c.writeField(o as SemanticId,(o+'/'+part) as SemanticId,pointer,value as Json);}
function oldest<T>(items:T[],key:(item:T)=>string,state:FeedbackState,tick:number):T|undefined {
  let chosen:T|undefined,age=Infinity;
  for(const item of items){const last=state.last[key(item)]??-1;if(last!==tick&&last<age){chosen=item;age=last;}}
  return chosen;
}
export function emitFeedback(c:GameContext,state:FeedbackState,responses:Responses,event:Hit,intensity=1) {
  const response=responses[event.surface];if(!response)throw Error('FEEDBACK_SURFACE_UNBOUND:'+event.surface);
  if(!Number.isFinite(intensity)||intensity<=0||!event.point.every(Number.isFinite))throw Error('FEEDBACK_EVENT_INVALID');
  const normal=normalized(event.normal);const seq=++state.sequence;
  for(const layer of response.layers){
    const slot=oldest(layer.slots,id=>id,state,c.tick);
    if(!slot){state.omitted++;continue;}state.last[slot]=c.tick;
    const position=event.point.map((v,i)=>v+normal[i]*.035) as V3;
    const rotation:V3=layer.orient?[Math.asin(normal[2])*180/Math.PI,0,-Math.atan2(normal[0],normal[1])*180/Math.PI]:[0,0,0];
    write(c,slot,'transform','',{position:vec(position),rotation:vec(rotation),scale:vec(layer.scale.map(v=>v*Math.min(1.6,intensity)) as V3)});
    write(c,slot,'burst','/seed',(Math.imul(c.tick,1664525)+Math.imul(seq,1013904223))>>>0);
    write(c,slot,'burst','/startTick',c.tick+1);state.emitted++;
  }
  const voice=oldest(response.voices??[],v=>v.voice,state,c.tick);
  if(voice){state.last[voice.voice]=c.tick;write(c,voice.object,'emitter','/position',vec(event.point));c.controlAudio?.({voice:voice.voice as SemanticId,control:{op:'play',clip:voice.clip as SemanticId,looping:false}});}
}
export function clearFeedback(c:GameContext,state:FeedbackState,responses:Responses) {
  const cleared:Record<string,boolean>={};
  for(const response of Object.values(responses)){
    for(const layer of response.layers)for(const slot of layer.slots)if(!cleared[slot]){write(c,slot,'burst','/startTick',-1);cleared[slot]=true;}
    for(const v of response.voices??[])if(!cleared[v.voice]){c.controlAudio?.({voice:v.voice as SemanticId,control:{op:'stop'}});cleared[v.voice]=true;}
  }state.last={};
}
export type DamageState={hp:number;maxHp:number;phase:'intact'|'damaged'|'destroyed';age:number};
export function applyDamage(state:DamageState,amount:number):'none'|'damaged'|'destroyed' {
  if(!Number.isFinite(amount)||amount<0)throw Error('DAMAGE_INVALID');
  if(state.phase==='destroyed'||amount===0)return 'none';
  state.hp=Math.max(0,state.hp-amount);const next=state.hp===0?'destroyed':state.hp<=state.maxHp*.6?'damaged':'intact';
  if(next===state.phase||next==='intact')return 'none';state.phase=next;state.age=0;return next;
}

/** Cosmetic timeline sampled from authoritative damage age. No wall clock,
 * engine handles or implicit progress state. All lengths use fixed ticks. */
export type DestructionProfile = {
  settleTicks:number; sinkTicks:number; depth:number; pitch:number; roll:number;
  burnTicks:number; smokeFadeTick:number; smokeStopTick:number;
};
const smooth=(v:number)=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};
export function sampleDestruction(age:number,p:DestructionProfile) {
  if(!Number.isFinite(age)||age<0||!Object.values(p).every(Number.isFinite)||p.settleTicks<=0||p.sinkTicks<=0||p.depth<=0||p.burnTicks<=0||p.smokeFadeTick<0||p.smokeStopTick<=p.smokeFadeTick||p.smokeStopTick>p.settleTicks+p.sinkTicks)throw Error('DESTRUCTION_TIMELINE_INVALID');
  const settle=smooth(age/p.settleTicks),sink=smooth((age-p.settleTicks)/p.sinkTicks);
  return {visible:age<p.settleTicks+p.sinkTicks,offset:[0,-p.depth*sink,0] as V3,
    rotation:[p.pitch*sink,0,p.roll*(.18*settle+.82*sink)] as V3,
    fire:1-smooth(age/p.burnTicks),
    smoke:1-smooth((age-p.smokeFadeTick)/(p.smokeStopTick-p.smokeFadeTick)),sink};
}
/** Unit-scale local attachment point transformed with native Rz * Ry * Rx.
 * Newly emitted smoke follows this point; detached older emissions never move. */
export function feedbackAnchor(origin:V3,rotation:V3,local:V3):V3 {
  if(![...origin,...rotation,...local].every(Number.isFinite))throw Error('FEEDBACK_ANCHOR_INVALID');
  const [rx,ry,rz]=rotation.map(v=>v*Math.PI/180),[x,y,z]=local;
  const ay=y*Math.cos(rx)-z*Math.sin(rx),az=y*Math.sin(rx)+z*Math.cos(rx);
  const bx=x*Math.cos(ry)+az*Math.sin(ry),bz=-x*Math.sin(ry)+az*Math.cos(ry);
  return [origin[0]+bx*Math.cos(rz)-ay*Math.sin(rz),origin[1]+bx*Math.sin(rz)+ay*Math.cos(rz),origin[2]+bz];
}
