import { AnimationSourceError, type AnimationNode, type AnimationPose } from '../contracts/animation-source.ts';
import { type AnimationMatrix, type AnimationVector3 } from '../contracts/animation-bindings.ts';

export function animationIdentity(): AnimationMatrix {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function matrixError(path: string, message: string): never {
  throw new AnimationSourceError([{ code: 'ANIMATION_MATRIX', path, message }]);
}

/** Column-major matrices acting on column vectors. */
export function multiplyAnimationMatrices(
  a: AnimationMatrix,
  b: AnimationMatrix,
): AnimationMatrix {
  const result = Array.from({ length: 16 }, () => 0);
  for (let column = 0; column < 4; column++)
    for (let row = 0; row < 4; row++)
      for (let k = 0; k < 4; k++)
        result[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
  if (result.some((v) => !Number.isFinite(v)))
    matrixError('/sample', 'Matrix composition overflowed.');
  return result as AnimationMatrix;
}

/** Caller-owned f64 scratch; preserve the original zero-initialized k order. */
export function multiplyAnimationMatricesInto(a:ArrayLike<number>,b:ArrayLike<number>,output:Float64Array):Float64Array{
  if(!(output instanceof Float64Array)||output.length!==16||output===a||output===b)
    matrixError('/sample/storage','Expected non-aliased16-lane Float64 storage.');
  for(let column=0;column<4;column++)for(let row=0;row<4;row++){
    const at=column*4+row;output[at]=0;
    for(let k=0;k<4;k++)output[at]+=a[k*4+row]*b[column*4+k];
  }
  for(let i=0;i<16;i++)if(!Number.isFinite(output[i]))matrixError('/sample','Matrix composition overflowed.');
  return output;
}

export function animationPoseMatrix(pose: AnimationPose): AnimationMatrix {
  const length = Math.hypot(...pose.rotation);
  if (!Number.isFinite(length) || length < 1e-12)
    matrixError('/pose/rotation', 'Rotation is singular.');
  const [x, y, z, w] = pose.rotation.map((v) => v / length);
  const [sx, sy, sz] = pose.scale;
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    ...pose.translation,
    1,
  ];
}

/** Reject projective, singular, and numerically degenerate affine transforms. */
export function invertAnimationMatrix(
  m: AnimationMatrix,
  path?: string,
): AnimationMatrix;
/** Private caller-owned storage; default callers still receive a fresh array. */
export function invertAnimationMatrix(
  m: AnimationMatrix,
  path: string,
  output: Float64Array,
): Float64Array;
export function invertAnimationMatrix(
  m: AnimationMatrix,
  path = '/matrix',
  output?: Float64Array,
): AnimationMatrix | Float64Array {
  if (output !== undefined && (!(output instanceof Float64Array) || output.length !== 16 || (output as unknown) === m))
    matrixError(path, 'Expected non-aliased 16-lane Float64 storage.');
  if (
    m.some((v) => !Number.isFinite(v)) ||
    m[3] !== 0 ||
    m[7] !== 0 ||
    m[11] !== 0 ||
    m[15] !== 1
  )
    matrixError(path, 'Expected a finite affine matrix.');
  const a = m[0],
    b = m[4],
    c = m[8],
    d = m[1],
    e = m[5],
    f = m[9],
    g = m[2],
    h = m[6],
    i = m[10];
  const determinant =
    a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const scale = Math.hypot(a, d, g) * Math.hypot(b, e, h) * Math.hypot(c, f, i);
  if (
    !Number.isFinite(scale) ||
    scale === 0 ||
    Math.abs(determinant) <= scale * 1e-12
  )
    matrixError(path, 'Affine matrix is singular or ill-conditioned.');
  const result = output ?? ([] as unknown as AnimationMatrix);
  result[0] = (e * i - f * h) / determinant;
  result[1] = (f * g - d * i) / determinant;
  result[2] = (d * h - e * g) / determinant;
  result[3] = 0;
  result[4] = (c * h - b * i) / determinant;
  result[5] = (a * i - c * g) / determinant;
  result[6] = (b * g - a * h) / determinant;
  result[7] = 0;
  result[8] = (b * f - c * e) / determinant;
  result[9] = (c * d - a * f) / determinant;
  result[10] = (a * e - b * d) / determinant;
  result[11] = 0;
  result[12] = 0;
  result[13] = 0;
  result[14] = 0;
  result[15] = 1;
  for (let row = 0; row < 3; row++)
    result[12 + row] = -(
      result[row] * m[12] +
      result[4 + row] * m[13] +
      result[8 + row] * m[14]
    );
  if (result.some((v) => !Number.isFinite(v)))
    matrixError(path, 'Matrix inverse overflowed.');
  return result;
}

/** Iterative parent-first composition, independent of source array order. */
export function animationWorldMatrices(
  nodes: AnimationNode[],
  poses?: ReadonlyMap<string, AnimationPose>,
): Map<string, AnimationMatrix> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const result = new Map<string, AnimationMatrix>();
  for (const node of nodes) {
    const chain: AnimationNode[] = [];
    const visited = new Set<string>();
    let current: AnimationNode | undefined = node;
    while (current && !result.has(current.id)) {
      if (visited.has(current.id))
        matrixError('/hierarchy', 'Hierarchy contains a cycle.');
      visited.add(current.id);
      chain.push(current);
      if (current.parentId === null) break;
      const parent = byId.get(current.parentId);
      if (!parent) matrixError('/hierarchy', 'Missing parent.');
      current = parent;
    }
    for (let index = chain.length - 1; index >= 0; index--) {
      const entry = chain[index];
      const local = animationPoseMatrix(poses?.get(entry.id) ?? entry.pose);
      result.set(
        entry.id,
        entry.parentId === null
          ? local
          : multiplyAnimationMatrices(result.get(entry.parentId)!, local),
      );
    }
  }
  return result;
}

export function transformAnimationPoint(
  matrix: AnimationMatrix,
  point: AnimationVector3,
): AnimationVector3 {
  const [x, y, z] = point;
  const result: AnimationVector3 = [
    matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  ];
  if (result.some((v) => !Number.isFinite(v)))
    matrixError('/sample', 'Point transformation overflowed.');
  return result;
}

/** Validate an inverse that the caller does not consume. Preserve the same
 * coefficient/translation arithmetic and all finite, affine and range checks. */
export function assertAnimationMatrixInverse(m:AnimationMatrix,path='/matrix'):void {
  if (
    m.some((v) => !Number.isFinite(v)) ||
    m[3] !== 0 ||
    m[7] !== 0 ||
    m[11] !== 0 ||
    m[15] !== 1
  )
    matrixError(path, 'Expected a finite affine matrix.');
  const a = m[0],
    b = m[4],
    c = m[8],
    d = m[1],
    e = m[5],
    f = m[9],
    g = m[2],
    h = m[6],
    i = m[10];
  const determinant =
    a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const scale = Math.hypot(a, d, g) * Math.hypot(b, e, h) * Math.hypot(c, f, i);
  if (
    !Number.isFinite(scale) ||
    scale === 0 ||
    Math.abs(determinant) <= scale * 1e-12
  )
    matrixError(path, 'Affine matrix is singular or ill-conditioned.');

  const r0=(e*i-f*h)/determinant,r1=(f*g-d*i)/determinant,r2=(d*h-e*g)/determinant;
  const r4=(c*h-b*i)/determinant,r5=(a*i-c*g)/determinant,r6=(b*g-a*h)/determinant;
  const r8=(b*f-c*e)/determinant,r9=(c*d-a*f)/determinant,r10=(a*e-b*d)/determinant;
  const r12=-(r0*m[12]+r4*m[13]+r8*m[14]);
  const r13=-(r1*m[12]+r5*m[13]+r9*m[14]);
  const r14=-(r2*m[12]+r6*m[13]+r10*m[14]);
  // The other four affine lanes are literal0,0,0,1 in the original inverse.
  if(!Number.isFinite(r0)||!Number.isFinite(r1)||!Number.isFinite(r2)
    ||!Number.isFinite(r4)||!Number.isFinite(r5)||!Number.isFinite(r6)
    ||!Number.isFinite(r8)||!Number.isFinite(r9)||!Number.isFinite(r10)
    ||!Number.isFinite(r12)||!Number.isFinite(r13)||!Number.isFinite(r14))
    matrixError(path,'Matrix inverse overflowed.');
}
