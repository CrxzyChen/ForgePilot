import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationMatrix } from '../../contracts/animation-bindings.ts';
import { animationSkinPalette } from '../../animation/animation-skinning.ts';
import type { AnimationInstance } from '../../contracts/animation-bindings.ts';
import type { AnimationFrameCache } from '../../animation/animation-frame-cache.ts';
import { animationInstancePosition, sampleAnimationInstance } from '../../animation/animation-instance-sampling.ts';

const admitted = new WeakSet<AnimationSource>();
/** Cold derived preview ownership only; never authoritative Game IR. */
export function admitSelectedPaletteSource(source: AnimationSource) {
  const seen = new WeakSet<object>();
  const freeze = (value: unknown) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  };
  freeze(source); admitted.add(source);
}
const copy = (palette: ReadonlyMap<string, AnimationMatrix>) =>
  new Map([...palette].map(([id, matrix]) => [id, [...matrix] as AnimationMatrix]));
type Poses = ReturnType<typeof sampleAnimationInstance>['poses'];
type PoseRow = { skinId: string; poses: Poses; palette: Map<string, AnimationMatrix> };
type PackedRow={ids:readonly string[];bytes:Uint8Array};
function samePoses(a: Poses, b: Poses) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].kind !== b[i].kind) return false;
    for (const channel of ['translation', 'rotation', 'scale'] as const) {
      const left = a[i].pose[channel], right = b[i].pose[channel];
      if (left.length !== right.length) return false;
      for (let j = 0; j < left.length; j++) if (!Object.is(left[j], right[j])) return false;
    }
  }
  return true;
}

/** One completed renderer invocation owns this cache; no resource history. */
export class SelectedFramePaletteCache {
  private readonly rows = new Map<AnimationSource, Map<string, Map<string, AnimationMatrix>>>();
  private readonly poses = new Map<AnimationSource, PoseRow[]>();
  private readonly packed=new WeakMap<Map<string,AnimationMatrix>,PackedRow[]>();
  private packedRows=0;
  private packedBytesEstimate=0;
  private packedPrepared=0;
  private packedReused=0;
  private readonly bits = new DataView(new ArrayBuffer(8));
  private entries = 0;
  private retainedBytesEstimate = 0;
  private prepared = 0;
  private reused = 0;
  private timeHits = 0;
  private poseHits = 0;
  private poseRows = 0;
  readonly enabled: boolean;
  constructor(enabled = true) { this.enabled = enabled; }
  report() { return { prepared: this.prepared, reused: this.reused,
    timeHits: this.timeHits, poseHits: this.poseHits, poseRows: this.poseRows,
    entries: this.entries, retainedBytesEstimate: this.retainedBytesEstimate,
    packedRows:this.packedRows,packedBytesEstimate:this.packedBytesEstimate,
    packedPrepared:this.packedPrepared,packedReused:this.packedReused }; }
  playbackPalette(source: AnimationSource, sourceHash: string, skinId: string,
    state: AnimationInstance, tick: number, frameCache?: AnimationFrameCache) {
    return copy(this.resolvePalette(source,sourceHash,skinId,state,tick,frameCache));
  }
  playbackPackedPalette(source:AnimationSource,sourceHash:string,skinId:string,state:AnimationInstance,
    tick:number,boneIds:readonly string[],frameCache?:AnimationFrameCache,onResolved?:()=>void){
    const palette=this.resolvePalette(source,sourceHash,skinId,state,tick,frameCache);
    onResolved?.();
    if(!Array.isArray(boneIds)||!boneIds.length||boneIds.length>16384)throw Error('动画骨骼映射已失效。');
    // IDs and their current matrix correspondence are checked before a packed hit.
    for(const id of boneIds)if(typeof id!=='string'||id.length>160||palette.get(id)?.length!==16)
      throw Error('动画骨骼映射已失效。');
    const rows=this.enabled?this.packed.get(palette):undefined;
    const hit=rows?.find(row=>row.ids.length===boneIds.length&&row.ids.every((id,i)=>id===boneIds[i]));
    if(hit){this.packedReused++;return hit.bytes.slice();}
    const values=new Float32Array(boneIds.length*16);
    boneIds.forEach((id,i)=>values.set(palette.get(id)!,i*16));
    const bytes=new Uint8Array(values.buffer),estimate=bytes.byteLength+256+boneIds.reduce((n,id)=>n+id.length*2+32,0);
    this.packedPrepared++;
    if(this.enabled&&this.packedRows<256&&this.packedBytesEstimate+estimate<=4*1024*1024){
      const stored=rows??[];stored.push({ids:[...boneIds],bytes:bytes.slice()});this.packed.set(palette,stored);
      this.packedRows++;this.packedBytesEstimate+=estimate;
    }
    return bytes;
  }
  private resolvePalette(source: AnimationSource, sourceHash: string, skinId: string,
    state: AnimationInstance, tick: number, frameCache?: AnimationFrameCache) {
    if (!admitted.has(source)) throw Error('SELECTED_PALETTE_SOURCE_NOT_ADMITTED');
    const clip = source.clips.find(c => c.id === state.clipId);
    if (!clip || state.animationId !== source.animationId) throw Error('ANIMATION_FRAME_SOURCE: invalid source/clip');
    const position = animationInstancePosition(source, state, tick);
    const time = state.loop ? position % clip.durationTicks : Math.min(position, clip.durationTicks);
    this.bits.setFloat64(0, time, true);
    const key = JSON.stringify(['playback', skinId, clip.id,
      this.bits.getUint32(0, true), this.bits.getUint32(4, true)]);
    const hit = this.enabled ? this.rows.get(source)?.get(key) : undefined;
    if (hit) { this.reused++; this.timeHits++; return hit; }
    const sample = frameCache ? frameCache.sample(source, sourceHash, state, tick)
      : sampleAnimationInstance(source, state, tick);
    const poseHit = this.enabled ? this.poses.get(source)?.find(row =>
      row.skinId === skinId && samePoses(row.poses, sample.poses)) : undefined;
    if (poseHit) {
      this.reused++; this.poseHits++;
      this.rememberTime(source, key, poseHit.palette);
      return poseHit.palette;
    }
    const palette = animationSkinPalette(source, skinId, new Map(sample.poses.map(p => [p.id, p.pose])));
    this.prepared++;
    return this.remember(source, key, skinId, sample.poses, palette)??palette;
  }
  private rememberTime(source: AnimationSource, key: string, palette: Map<string, AnimationMatrix>) {
    const bytes = key.length * 2 + 256;
    if (!this.enabled || this.entries >= 256 || this.retainedBytesEstimate + bytes > 8 * 1024 * 1024) return;
    const rows = this.rows.get(source) ?? new Map<string, Map<string, AnimationMatrix>>();
    rows.set(key, palette); this.rows.set(source, rows);
    this.entries++; this.retainedBytesEstimate += bytes;
  }
  private remember(source: AnimationSource, key: string, skinId: string, poses: Poses, palette: Map<string, AnimationMatrix>) {
    // Numeric array/strings and per-entry/map overhead; resource source heaps
    // stay in their loader's accounting. This is not a measured OS heap size.
    const bytes = skinId.length * 2 + 256 + poses.reduce((sum, p) =>
      sum + p.id.length * 2 + 10 * 8 + 320, 0) + [...palette].reduce((sum, [id, matrix]) =>
      sum + id.length * 2 + matrix.length * 8 + 160, 0);
    if (this.enabled && this.poseRows < 256 && this.retainedBytesEstimate + bytes <= 8 * 1024 * 1024) {
      const stored = copy(palette);
      const rows = this.poses.get(source) ?? [];
      rows.push({skinId, palette: stored, poses: poses.map(p => ({id: p.id, kind: p.kind,
        pose: {translation: [...p.pose.translation], rotation: [...p.pose.rotation], scale: [...p.pose.scale]}}))});
      this.poses.set(source, rows); this.poseRows++; this.retainedBytesEstimate += bytes;
      this.rememberTime(source, key, stored);
      return stored;
    }
  }
}
