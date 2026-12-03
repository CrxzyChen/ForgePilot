/** Pure conservative homogeneous AABB clipping; no I/O or presentation handles. */
export type RenderBounds = { min: readonly number[]; max: readonly number[] };
export function vertexBounds(
  values: ArrayLike<number>,
  stride = 3,
): RenderBounds {
  if (
    !Number.isSafeInteger(stride) ||
    stride < 3 ||
    values.length === 0 ||
    values.length % stride !== 0
  )
    throw Error('RENDER_VISIBILITY_INVALID_VERTICES');
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < values.length; i += stride)
    for (let axis = 0; axis < 3; axis++) {
      const v = values[i + axis]!;
      if (!Number.isFinite(v))
        throw Error('RENDER_VISIBILITY_INVALID_VERTICES');
      min[axis] = Math.min(min[axis]!, v);
      max[axis] = Math.max(max[axis]!, v);
    }
  return { min, max };
}
export function conservativeFrustumVisible(
  bounds: RenderBounds,
  matrix: ArrayLike<number>,
  depth: 'zero-to-one' | 'minus-one-to-one',
  outline = 0,
): boolean {
  if (
    bounds.min.length !== 3 ||
    bounds.max.length !== 3 ||
    matrix.length !== 16 ||
    !Number.isFinite(outline) ||
    outline < 0 ||
    bounds.min.some((v, i) => v > bounds.max[i]!)
  )
    throw Error('RENDER_VISIBILITY_INVALID_BOUNDS_OR_MATRIX');
  for(let i=0;i<3;i++)if(!Number.isFinite(bounds.min[i])||!Number.isFinite(bounds.max[i]))throw Error('RENDER_VISIBILITY_INVALID_BOUNDS_OR_MATRIX');
  for(let i=0;i<16;i++)if(!Number.isFinite(matrix[i]))throw Error('RENDER_VISIBILITY_INVALID_BOUNDS_OR_MATRIX');
  let outside0=true,outside1=true,outside2=true,outside3=true,outside4=true,outside5=true;
  for(let ix=0;ix<2;ix++)for(let iy=0;iy<2;iy++)for(let iz=0;iz<2;iz++){
        const x=ix===0?bounds.min[0]!-outline:bounds.max[0]!+outline,
          y=iy===0?bounds.min[1]!-outline:bounds.max[1]!+outline,
          z=iz===0?bounds.min[2]!-outline:bounds.max[2]!+outline;
        const px=Math.fround(matrix[0]!*x+matrix[4]!*y+matrix[8]!*z+matrix[12]!),
          py=Math.fround(matrix[1]!*x+matrix[5]!*y+matrix[9]!*z+matrix[13]!),
          pz=Math.fround(matrix[2]!*x+matrix[6]!*y+matrix[10]!*z+matrix[14]!),
          w=Math.fround(matrix[3]!*x+matrix[7]!*y+matrix[11]!*z+matrix[15]!);
        if(!Number.isFinite(px)||!Number.isFinite(py)||!Number.isFinite(pz)||!Number.isFinite(w))
          throw Error('RENDER_VISIBILITY_CLIP_OVERFLOW');
        const tolerance=Math.max(1,Math.abs(px),Math.abs(py),Math.abs(pz),Math.abs(w))*1e-5;
        outside0&&=w+px<-tolerance;outside1&&=w-px<-tolerance;
        outside2&&=w+py<-tolerance;outside3&&=w-py<-tolerance;
        outside4&&=(depth==='zero-to-one'?pz:w+pz)<-tolerance;outside5&&=w-pz<-tolerance;
  }
  return !(outside0||outside1||outside2||outside3||outside4||outside5);
}
