/** Diagnostic only: no GL calls and no resource or frame history retained. */
export function createShadowDepthReuseObserver() {
  let enabled = false, next = 0, frames = 0, equalFrames = 0, deformed = 0, maximumCasters = 0;
  let previous: number[][] | undefined;
  const ids = new WeakMap<object, number>();
  const changes: Record<string, number> = {};
  const keys = ['buffer', 'deformedBuffer', 'outputVersion', 'byteOffset', 'count',
    'stride', 'texture', 'alpha', 'cutoff', 'doubleSided', ...Array.from({length:16}, (_, i) => 'model:'+i)];
  const id = (value: object | undefined) => {
    if (!value) return 0;
    let result = ids.get(value);
    if (result === undefined) { result = ++next; ids.set(value, result); }
    if (next > 1e9) throw Error('N08_SHADOW_DEPTH_ID_LIMIT');
    return result;
  };
  return {
    begin() { if (enabled || frames) throw Error('N08_SHADOW_DEPTH_STARTED'); enabled = true; },
    add(matrix: readonly number[], casters: readonly {
      buffer: object; deformedBuffer?: object; diagnosticDepthVersion?: object; deformedByteOffset?: number;
      count: number; vertexStride?: number; texture: object; alpha: number; cutoff: number;
      doubleSided: boolean; matrix: ArrayLike<number>;
    }[]) {
      if (!enabled) return;
      if (frames >= 8192 || casters.length > 4096 || matrix.length !== 16) throw Error('N08_SHADOW_DEPTH_BOUND');
      const rows = [Array.from(matrix), ...casters.map(c => {
        if (c.matrix.length !== 16) throw Error('N08_SHADOW_DEPTH_MATRIX');
        if (c.deformedBuffer) {
          if (!c.diagnosticDepthVersion || !Object.isFrozen(c.diagnosticDepthVersion)) throw Error('N08_SHADOW_DEPTH_VERSION');
          deformed++;
        }
        return [id(c.buffer), id(c.deformedBuffer), id(c.diagnosticDepthVersion), c.deformedByteOffset ?? 0,
          c.count, c.vertexStride ?? 44, id(c.texture), c.alpha, c.cutoff, Number(c.doubleSided), ...Array.from(c.matrix)];
      })];
      if (rows.some(row => row.some(value => !Number.isFinite(value)))) throw Error('N08_SHADOW_DEPTH_NONFINITE');
      const reasons = new Set<string>();
      if (previous) {
        if (previous.length !== rows.length) reasons.add('caster-count');
        for (let r = 0; r < Math.min(previous.length, rows.length); r++) {
          for (let i = 0; i < rows[r].length; i++) if (!Object.is(previous[r][i], rows[r][i])) {
            reasons.add(r === 0 ? 'light-matrix' : keys[i].startsWith('model:') ? 'model-matrix' : keys[i]);
          }
        }
        if (!reasons.size) equalFrames++;
        for (const reason of reasons) changes[reason] = (changes[reason] ?? 0)+1;
      }
      previous = rows; frames++; maximumCasters = Math.max(maximumCasters, casters.length);
    },
    report() {
      enabled = false;
      return {identity:'n08-shadow-depth-reuse-census/1', frames, comparisons:Math.max(0, frames-1),
        equalFrames, changes:{...changes}, deformedCasters:deformed, maximumCasters,
        retainedBytesEstimate:previous?.reduce((n,r) => n+r.length*8+128, 0) ?? 0,
        boundBytes:4*1024*1024, retainedFrames:previous ? 1 : 0};
    },
  };
}
