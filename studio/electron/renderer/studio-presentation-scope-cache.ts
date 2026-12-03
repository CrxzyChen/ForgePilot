import type {RuntimeRenderSnapshot} from '../../contracts/runtime-session-protocol.ts';
type Scalar = string | number | boolean | null | undefined;
type ScopeInput = {
  snapshot: RuntimeRenderSnapshot;
  width: number; height: number; pixelRatio: number;
  editorNavigation?: unknown; showBounds?: boolean; weightBoneId?: string;
  modelResources?: readonly {key: string; status: string; data?: object}[];
  animationResources?: readonly {key: string; status: string; data?: object}[];
};
/** Includes every original scope field, with explicit ordered resource boundaries. */
export function studioPresentationScopeValues(input: ScopeInput,
  objectId: (value: object | undefined) => number): readonly unknown[] {
  const navigation=input.editorNavigation;
  // Exotic navigation must execute the original serializer exactly once.
  // Reflection never invokes a getter/toJSON before that original operation.
  if(!scalar(navigation)){
    if(!navigation||typeof navigation!=='object'||Array.isArray(navigation)||
      ![Object.prototype,null].includes(Object.getPrototypeOf(navigation))||'toJSON' in navigation)
      return [navigation];
    for(const key of Object.keys(navigation)){
      const descriptor=Object.getOwnPropertyDescriptor(navigation,key);
      if(!descriptor||!('value' in descriptor)||!scalar(descriptor.value))return [navigation];
    }
  }
  const s = input.snapshot, c = s.payload.controller?.catalog;
  const values: Scalar[] = [s.sessionId, s.generation, s.payload.activeSceneId,
    c?.controllerHash, c?.poseSourceHash, c?.constraintHash, c?.morphHash, c?.baseHash,
    input.width, input.height, input.pixelRatio, JSON.stringify(navigation),
    input.showBounds, input.weightBoneId, input.modelResources?.length ?? 0];
  for (const row of input.modelResources ?? [])
    values.push(row.key, row.status, objectId(row.data));
  values.push(input.animationResources?.length ?? 0);
  for (const row of input.animationResources ?? [])
    values.push(row.key, row.status, objectId(row.data));
  return values;
}
const scalar = (value: unknown): value is Scalar =>
  value === null || value === undefined || typeof value === 'string' ||
  typeof value === 'number' || typeof value === 'boolean';

/** One canvas-owned admission string, independent of authoritative Tick/state. */
export class StudioPresentationScopeCache {
  private row: {values: Scalar[]; scope: string; bytes: number} | undefined;
  private prepared = 0;
  private reused = 0;
  get(values: readonly unknown[], prepare: () => string): string {
    const row = this.row;
    if (row && row.values.length === values.length) {
      let same = true;
      for (let i = 0; i < values.length; i++) {
        if (!scalar(values[i]) || !Object.is(row.values[i], values[i])) {
          same = false; break;
        }
      }
      if (same) { this.reused++; return row.scope; }
    }
    const scope = prepare(); this.prepared++;
    let bytes = 256 + scope.length * 2 + values.length * 8;
    let retain = values.length <= 8192;
    for (const value of values) {
      if (!scalar(value)) { retain = false; break; }
      if (typeof value === 'string') bytes += value.length * 2;
    }
    this.row = retain && bytes <= 4 * 1024 * 1024
      ? {values: [...values] as Scalar[], scope, bytes} : undefined;
    return scope;
  }
  clear() { this.row = undefined; }
  report() { return {prepared: this.prepared, reused: this.reused,
    entries: Number(Boolean(this.row)), retainedBytesEstimate: this.row?.bytes ?? 0}; }
}
