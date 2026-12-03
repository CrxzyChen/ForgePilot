import type {RuntimeRenderSnapshot} from '../contracts/runtime-session-protocol.ts';
type Draw=RuntimeRenderSnapshot['payload']['drawables'][number];
export function captureWaterImpulses(draw:Draw,old:Draw|undefined,tick:number):Draw {
  const b=draw.waterInteraction;if(!b)return draw;
  const same=old?.waterInteraction&&JSON.stringify(old.asset)===JSON.stringify(draw.asset)&&Object.keys(b).every(k=>k==='startTick'||b[k as keyof typeof b]===old.waterInteraction![k as keyof typeof b]);
  let records= b.startTick>=0&&draw.visible!==false&&same ? (old.waterImpulses??[]).filter(e=>e.settings.startTick+e.settings.durationTicks>tick):[];
  if(b.startTick===tick&&draw.visible!==false&&old?.waterInteraction?.startTick!==b.startTick){const m=draw.worldMatrix!;records=[...records,{settings:structuredClone(b),origin:[m[12],m[14]]}];}
  return {...draw,waterImpulses:records.slice(-b.maxImpulses)};
}
