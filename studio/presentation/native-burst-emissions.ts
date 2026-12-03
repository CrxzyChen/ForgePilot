import type { RuntimeRenderSnapshot } from '../contracts/runtime-session-protocol.ts';
type Draw = RuntimeRenderSnapshot['payload']['drawables'][number];
/** Ordered projection owns trigger capture. Display cadence cannot move old smoke. */
export function captureBurstEmissions(draw: Draw, previous: Draw | undefined, tick: number): Draw {
  const b = draw.burst;
  if (!b?.detachOnTrigger) return draw;
  if (b.startTick < 0 || draw.visible === false) return {...draw, burstEmissions: []};
  const sameSettings = previous?.burst && Object.entries(b).every(([key,value]) =>
    key === 'startTick' || key === 'seed' || JSON.stringify(value) === JSON.stringify(previous.burst![key as keyof typeof b]));
  const emissions = sameSettings && JSON.stringify(previous?.particleMedium) === JSON.stringify(draw.particleMedium) && JSON.stringify(previous?.asset) === JSON.stringify(draw.asset)
    ? (previous?.burstEmissions ?? []).filter(e => e.burst.startTick + e.burst.delayTicks + e.burst.durationTicks > tick) : [];
  if (b.startTick >= tick && previous?.burst?.startTick !== b.startTick && draw.worldMatrix)
    emissions.push({burst: structuredClone(b), worldMatrix: [...draw.worldMatrix] as typeof draw.worldMatrix});
  return {...draw, burstEmissions: emissions.slice(-b.maxBursts)};
}
