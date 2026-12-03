import { crc32, inflateSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { silhouetteReference } from './static-mesh-silhouette.ts';

export type MeshLodRule = {
  farTriangleRatio: number;
  maxRelativeError: number;
  transitionMeters: [number, number];
  minSilhouetteOverlap?: number;
};

type Accessor = {
  bufferView: number;
  count: number;
  componentType: number;
  type: string;
  byteOffset?: number;
  normalized?: boolean;
  sparse?: unknown;
  min?: number[];
  max?: number[];
};
type View = {
  buffer: number;
  byteLength: number;
  byteOffset?: number;
  byteStride?: number;
};
type Primitive = {
  attributes: Record<string, number>;
  indices: number;
  material: number;
  mode?: number;
  extensions?: unknown;
  targets?: unknown;
};
type Material = {
  alphaMode?: string;
  extensions?: unknown;
  extras?: Record<string, unknown>;
};
type Glb = {
  buffers: { byteLength: number; uri?: string }[];
  accessors: Accessor[];
  bufferViews: View[];
  meshes: { primitives: Primitive[]; weights?: unknown }[];
  materials: Material[];
  nodes?: { mesh?: number; skin?: number; weights?: unknown }[];
  skins?: unknown[];
  animations?: unknown[];
  extensionsUsed?: string[];
};
const align = (n: number) => Math.ceil(n / 4) * 4;
const unsupported = (reason: string) => ({
  status: 'skipped' as const,
  reason,
});

function readAccessor(doc: Glb, bin: Buffer, id: number, type: string, allowPackedUv = false) {
  const a = doc.accessors[id],
    view = a && doc.bufferViews[a.bufferView];
  const packedUv = allowPackedUv && type === 'VEC2' && a?.normalized === true && [5121,5123].includes(a.componentType);
  if (
    !a ||
    !view ||
    view.buffer !== 0 ||
    a.sparse ||
    (a.normalized && !packedUv) ||
    a.type !== type
  )
    return;
  const index = type === 'SCALAR',
    channels = index ? 1 : type === 'VEC3' ? 3 : 2;
  const width = index || packedUv
    ? ({ 5121: 1, 5123: 2, 5125: 4 } as Record<number, number>)[a.componentType]
    : a.componentType === 5126
      ? 4
      : 0;
  if (!width) return;
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0),
    stride = view.byteStride ?? channels * width;
  const end = start + (a.count - 1) * stride + channels * width;
  if (
    !Number.isSafeInteger(a.count) ||
    a.count <= 0 ||
    a.count > 3000000 ||
    stride < channels * width ||
    start < 0 ||
    end > bin.length ||
    end > (view.byteOffset ?? 0) + view.byteLength
  )
    throw Error('AUTO_LOD_ACCESSOR_BOUNDS');
  const values = index
    ? new Uint32Array(a.count)
    : new Float32Array(a.count * channels);
  for (let v = 0; v < a.count; v++)
    for (let c = 0; c < channels; c++) {
      const offset = start + v * stride + c * width;
      const value = index
        ? bin.readUIntLE(offset, width)
        : packedUv ? bin.readUIntLE(offset,width)/(width===1?255:65535) : bin.readFloatLE(offset);
      if (!Number.isFinite(value)) throw Error('AUTO_LOD_NONFINITE_ATTRIBUTE');
      values[v * channels + c] = value;
    }
  return values;
}

function readDetailGlb(bytes: Buffer) {
  if (bytes.length < 28) throw Error('AUTO_LOD_DETAIL_GLB');
  const docEnd = 20 + bytes.readUInt32LE(12);
    if (bytes.toString('ascii',0,4)!=='glTF' || bytes.readUInt32LE(4)!==2 ||
        bytes.readUInt32LE(8)!==bytes.length || bytes.toString('ascii',16,20)!=='JSON' ||
        docEnd+8>bytes.length || bytes.readUInt32LE(docEnd+4)!==0x004e4942 ||
        bytes.readUInt32LE(docEnd)+docEnd+8!==bytes.length) throw Error('AUTO_LOD_DETAIL_GLB');
    return { doc: JSON.parse(bytes.toString('utf8',20,docEnd)), bin: bytes.subarray(docEnd+8) };
}

/** The extension keeps the original filtered scanlines byte-for-byte. Only
 * bottom rows contain the bounded, linear R8 cover field. */
function surveyRows(png: Buffer) {
  const reject = (): never => { throw Error('AUTO_LOD_COVER_PNG'); };
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (png.length < 45 || !png.subarray(0, 8).equals(signature) ||
      png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR' ||
      !png.subarray(24, 29).equals(Buffer.from([8, 6, 0, 0, 0]))) return reject();

  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), stride = width * 4 + 1;
  if (width < 4 || !height || height * stride > 64 * 1024 * 1024) return reject();
  const chunks: Buffer[] = [];
  let at = 8, ended = false;
  while (at + 12 <= png.length && !ended) {
    const length = png.readUInt32BE(at), end = at + 12 + length;
    if (end > png.length || png.readUInt32BE(end - 4) !== crc32(png.subarray(at + 4, end - 4))) return reject();
    const kind = png.toString('ascii', at + 4, at + 8);
    if (kind === 'IDAT') chunks.push(png.subarray(at + 8, end - 4));
    else if (kind === 'IEND' && length === 0) ended = true;
    else if (kind !== 'IHDR' || at !== 8) return reject();
    at = end;
  }
  if (!ended || at !== png.length || !chunks.length) return reject();
  const data = inflateSync(Buffer.concat(chunks), {maxOutputLength: stride * height});
  if (data.length !== stride * height) return reject();
  return {width, height, stride, data};
}

export function bindRootCover(source: Buffer, detail: Buffer): Buffer {
  const old = readDetailGlb(source), now = readDetailGlb(detail);
  const expected = structuredClone(old.doc);
  const fail = (): never => { throw Error('AUTO_LOD_COVER_SOURCE_CHANGED'); };
  if (expected.images?.length !== 1 || expected.images[0].mimeType !== 'image/png' ||
      !expected.materials?.length || !now.bin.subarray(0, old.bin.length).equals(old.bin)) return fail();
  for (const material of expected.materials) {
    const band = material.extras?.forgepilotDistanceBand;
    const texture = material.pbrMetallicRoughness?.baseColorTexture?.index;
    if (band?.surface !== 'triangulated-grid/1' ||
        ![2, 3].includes(material.extras.forgepilotBladeWind?.version) ||
        expected.textures?.[texture]?.source !== 0) return fail();
    band.surface = 'triangulated-grid/2';
  }
  const original = expected.bufferViews[expected.images[0].bufferView];
  const next = now.doc.bufferViews?.[expected.bufferViews.length];
  if (!original || !next || next.buffer !== 0 || next.byteOffset !== old.bin.length ||
      !Number.isSafeInteger(next.byteLength) || next.byteLength <= 0 || Object.keys(next).length !== 3 ||
      align(next.byteLength) + old.bin.length !== now.bin.length) return fail();
  expected.images[0].bufferView = expected.bufferViews.length;
  expected.bufferViews.push(next);
  expected.buffers[0].byteLength = old.bin.length + next.byteLength;
  if (!isDeepStrictEqual(expected, now.doc)) return fail();

  const start = original.byteOffset ?? 0;
  const ground = surveyRows(old.bin.subarray(start, start + original.byteLength));
  const covered = surveyRows(now.bin.subarray(next.byteOffset, next.byteOffset + next.byteLength));
  if (ground.width !== covered.width || ground.height >= covered.height ||
      !covered.data.subarray(0, ground.data.length).equals(ground.data)) return fail();
  const tail = covered.data.subarray(ground.data.length);
  for (let row = 0; row < tail.length; row += covered.stride) if (tail[row] !== 0) return fail();
  const width = tail.readUInt16LE(5), height = tail.readUInt16LE(7), step = tail.readFloatLE(9);
  if (width < 2 || height < 2 || !(step >= 0.125 && step <= 64) ||
      Math.ceil((12 + width * height) / (covered.width * 4)) !== covered.height - ground.height) return fail();
  return detail;
}

/** Edit the geometry of existing rigid instances. Source matrices, resource
 * bindings and each primitive's original LOD and material remain authoritative. */
export function bindInstancedDetail(source: Buffer, detail: Buffer, allowVariants = false): Buffer {
  const base = readDetailGlb(source), next = readDetailGlb(detail);
  function sceneFields(document: Record<string, unknown>) {
    const geometryKeys = ['meshes', 'accessors', 'bufferViews', 'buffers'];
    return Object.fromEntries(Object.entries(document).filter(([key]) => !geometryKeys.includes(key)));
  }
  const doc = base.doc as Glb;
  const nodes = doc.nodes ?? [];
  const roots: number[] = base.doc.scenes?.[0]?.nodes ?? [];
  if (nodes.length < 1 || base.doc.scenes?.length !== 1 || roots.length !== nodes.length ||
      new Set(roots).size !== nodes.length || roots.some(i => !Number.isInteger(i) || !nodes[i]) ||
      nodes.some(n => !Number.isInteger(n.mesh) || !doc.meshes[n.mesh!] ||
        Object.keys(n).some(k => !['name','mesh','matrix','translation','scale','rotation'].includes(k))) ||
      doc.extensionsUsed?.length || doc.animations?.length || doc.skins?.length)
    throw Error('AUTO_LOD_INSTANCE_LAYOUT');
  // A variant can refine one placement of a shared prototype. Resolve its
  // source from that placement, never from a name supplied by the detail file.
  const revisedNodes = (next.doc as Glb).nodes;
  const owners = doc.meshes.map((_, i) => i);
  if (!Array.isArray(revisedNodes) || revisedNodes.length !== nodes.length ||
      !Array.isArray(next.doc.meshes) || next.doc.meshes.length < owners.length ||
      next.doc.meshes.length > owners.length + (allowVariants ? nodes.length : 0))
    throw Error('AUTO_LOD_INSTANCE_SOURCE_CHANGED');
  for (const [i, node] of revisedNodes.entries()) {
    const prior = nodes[i]!, id = node?.mesh;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0 || id >= next.doc.meshes.length ||
        !isDeepStrictEqual({...node, mesh: prior.mesh}, prior))
      throw Error('AUTO_LOD_INSTANCE_SOURCE_CHANGED');
    if (id === prior.mesh) continue;
    if (!allowVariants || id < doc.meshes.length ||
        (owners[id] !== undefined && owners[id] !== prior.mesh))
      throw Error('AUTO_LOD_INSTANCE_VARIANT_BINDING');
    owners[id] = prior.mesh!;
  }
  if ((next.doc as Glb).meshes.some((_, i) => owners[i] === undefined))
    throw Error('AUTO_LOD_INSTANCE_VARIANT_BINDING');
  if (!isDeepStrictEqual(sceneFields(base.doc), sceneFields({...next.doc, nodes})) ||
      [base,next].some(({doc:d,bin}) => d.buffers?.length !== 1 ||
        d.buffers[0].uri || !Number.isSafeInteger(d.buffers[0].byteLength) || align(d.buffers[0].byteLength) !== bin.length) ||
      !next.bin.subarray(0, base.bin.length).equals(base.bin) ||
      !isDeepStrictEqual(next.doc.accessors.slice(0,doc.accessors.length), doc.accessors) ||
      !isDeepStrictEqual(next.doc.bufferViews.slice(0,doc.bufferViews.length), doc.bufferViews))
    throw Error('AUTO_LOD_INSTANCE_SOURCE_CHANGED');

  const bounds = doc.meshes.map(({primitives}) => {
    // Copse and prop origins are possible ground attachments even when their
    // previous distant mesh omitted the lower trunk/footing.
    const lo = [0,0,0], hi = [0,0,0];
    for (const p of primitives) {
      const position = readAccessor(doc,base.bin,p.attributes.POSITION!,'VEC3');
      if (!position) throw Error('AUTO_LOD_DETAIL_POSITION');
      for (let j=0;j<position.length;j++) {
        const k=j%3;lo[k]=Math.min(lo[k]!,position[j]!);hi[k]=Math.max(hi[k]!,position[j]!);
      }
    }
    return {lo, hi};
  });
  const counts = owners.map((owner, i) => {
    const { primitives, ...properties } = doc.meshes[owner]!;
    const { primitives:revised, ...revisedProperties } = (next.doc as Glb).meshes[i]!;
    if (revised.length !== primitives.length || !isDeepStrictEqual(properties,revisedProperties))
      throw Error('AUTO_LOD_INSTANCE_LAYOUT');
    const {lo, hi} = bounds[owner]!;
    let triangles=0;
    for (const [pi,p] of revised.entries()) {
      const { attributes, indices, ...binding } = p;
      const { attributes:originalAttributes, indices:_originalIndices, ...oldBinding } = primitives[pi]!;
      if (!isDeepStrictEqual(binding,oldBinding) || (p.mode ?? 4)!==4 || p.targets || p.extensions ||
          !isDeepStrictEqual(Object.keys(attributes).sort(),Object.keys(originalAttributes).sort()) ||
          Object.keys(attributes).some(k => !['POSITION','NORMAL','TEXCOORD_0'].includes(k)))
        throw Error('AUTO_LOD_INSTANCE_BINDING');
      const positions=readAccessor(next.doc,next.bin,attributes.POSITION!,'VEC3');
      const normals=readAccessor(next.doc,next.bin,attributes.NORMAL!,'VEC3');
      const ix=readAccessor(next.doc,next.bin,indices,'SCALAR');
      if (!positions || !normals || normals.length!==positions.length || !ix ||
          ix.length%3 || ix.some(j => j>=positions.length/3) ||
          (attributes.TEXCOORD_0!==undefined &&
           readAccessor(next.doc,next.bin,attributes.TEXCOORD_0,'VEC2',true)?.length!==positions.length/3*2))
        throw Error('AUTO_LOD_INSTANCE_ATTRIBUTES');
      if (positions.some((v,j) => v<lo[j%3]!-1e-5 || v>hi[j%3]!+1e-5))
        throw Error('AUTO_LOD_DETAIL_OUTSIDE_SOURCE_BOUNDS');
      triangles+=ix.length/3;
    }
    return triangles;
  });
  if (revisedNodes.reduce((sum,n) => sum+counts[n.mesh!]!,0)>100000) throw Error('AUTO_LOD_AUTHORED_TRIANGLES');
  return detail;
}

/** Include a separately authored rigid detail mesh without expanding the original
 * streaming envelope. Keep the original buffer prefix required by delta delivery. */
export function bindStaticMeshDetail(source: Buffer, detail: Buffer, keepAuthoredLevels = false): Buffer {
  function inspect(bytes: Buffer) {
    const {doc,bin}=readDetailGlb(bytes);
    if (doc.nodes?.length!==1 || doc.meshes?.length!==1 || doc.nodes[0].mesh!==0 ||
        Object.keys(doc.nodes[0]).some(k=>!['name','mesh'].includes(k)) ||
        doc.scenes?.length!==1 || JSON.stringify(doc.scenes[0].nodes)!=='[0]' ||
        doc.buffers?.length!==1 || doc.buffers[0].uri || doc.extensionsUsed?.length ||
        doc.skins?.length || doc.animations?.length || !doc.materials?.length ||
        doc.materials.some((m:{extensions?:unknown;extras?:unknown;alphaMode?:string;pbrMetallicRoughness?:{metallicFactor?:number;roughnessFactor?:number}})=>
          m.extensions || (m.extras && !(keepAuthoredLevels && Object.keys(m.extras).length===1 &&
            Object.hasOwn(m.extras,'forgepilotDistanceBand'))) || (m.alphaMode??'OPAQUE')!=='OPAQUE' ||
          m.pbrMetallicRoughness?.metallicFactor!==0 || (m.pbrMetallicRoughness.roughnessFactor??1)!==1) ||
        doc.images?.some((im:{uri?:string;bufferView?:number})=>im.uri || !Number.isInteger(im.bufferView)))
      throw Error('AUTO_LOD_DETAIL_STATIC_ONLY');
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const primitive of doc.meshes[0].primitives) {
      const positions=readAccessor(doc,bin,primitive.attributes.POSITION,'VEC3');
      if(!positions || primitive.targets || primitive.extensions) throw Error('AUTO_LOD_DETAIL_POSITION');
      for(let i=0;i<positions.length;i++) {
        const k=i%3;lo[k]=Math.min(lo[k]!,positions[i]!);hi[k]=Math.max(hi[k]!,positions[i]!);
      }
    }
    return {doc,bin,lo,hi};
  }
  const base=inspect(source), next=inspect(detail);
  if(next.lo.some((v,k)=>v<base.lo[k]!-1e-5 || next.hi[k]!>base.hi[k]!+1e-5))
    throw Error('AUTO_LOD_DETAIL_OUTSIDE_SOURCE_BOUNDS');
  if (keepAuthoredLevels) {
    // Referenced source bytes remain shared with the save-bound asset. Previously
    // authored vegetation bands must still reference their original draw data.
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    for (const key of ['materials','accessors','bufferViews','images','textures','samplers']) {
      const original = base.doc[key] ?? [], edited = next.doc[key] ?? [];
      if (!same(original, edited.slice(0, original.length))) throw Error('AUTO_LOD_AUTHORED_SOURCE_CHANGED');
    }
    const bands = (doc: Glb) => doc.meshes[0]!.primitives.filter(p => doc.materials[p.material]?.extras);
    if (!next.bin.subarray(0,base.bin.length).equals(base.bin) ||
        !same(bands(base.doc), bands(next.doc)) ||
        next.doc.materials.slice(base.doc.materials.length).some((m: Material) => m.extras))
      throw Error('AUTO_LOD_AUTHORED_SOURCE_CHANGED');
    let triangles = 0;
    for (const p of next.doc.meshes[0].primitives as Primitive[]) {
      const indices = readAccessor(next.doc,next.bin,p.indices,'SCALAR');
      const vertexCount = next.doc.accessors[p.attributes.POSITION!].count;
      if ((p.mode ?? 4) !== 4 || !indices || indices.length % 3 || indices.some(x => x >= vertexCount))
        throw Error('AUTO_LOD_AUTHORED_TRIANGLES');
      triangles += indices.length / 3;
    }
    if (triangles > 100000) throw Error('AUTO_LOD_AUTHORED_TRIANGLES');
    return detail;
  }
  for(const view of next.doc.bufferViews) view.byteOffset=(view.byteOffset??0)+base.bin.length;
  const length=base.bin.length+next.bin.length;
  next.doc.buffers[0].byteLength=length;
  const json=Buffer.from(JSON.stringify(next.doc));
  const head=Buffer.alloc(28+align(json.length),32);
  detail.copy(head,0,0,20);
  head.writeUInt32LE(head.length+length,8);head.writeUInt32LE(align(json.length),12);
  json.copy(head,20);head.writeUInt32LE(length,head.length-8);head.writeUInt32LE(0x004e4942,head.length-4);
  return Buffer.concat([head,base.bin,next.bin]);
}

/** Build-time only. Both levels index the exact same authored positions, normals and UVs. */
export async function cookStaticMeshLod(input: Buffer, rule: MeshLodRule) {
  if (
    input.length < 28 ||
    input.readUInt32LE(0) !== 0x46546c67 ||
    input.readUInt32LE(4) !== 2 ||
    input.readUInt32LE(8) !== input.length ||
    input.readUInt32LE(16) !== 0x4e4f534a
  )
    throw Error('AUTO_LOD_INVALID_GLB');
  const binaryHeader = 20 + input.readUInt32LE(12);
  if (
    binaryHeader + 8 > input.length ||
    input.readUInt32LE(binaryHeader + 4) !== 0x004e4942 ||
    binaryHeader + 8 + input.readUInt32LE(binaryHeader) !== input.length
  )
    throw Error('AUTO_LOD_INVALID_BIN');
  const doc = JSON.parse(input.toString('utf8', 20, binaryHeader)) as Glb;
  if (
    doc.animations?.length ||
    doc.skins?.length ||
    doc.nodes?.some((n) => n.skin !== undefined || n.weights) ||
    doc.extensionsUsed?.length ||
    doc.buffers?.length !== 1 ||
    doc.buffers[0]!.uri ||
    !doc.materials?.length ||
    !doc.meshes?.length
  )
    return unsupported('animated-or-unsupported-layout');
  if (
    doc.materials.some(
      (m) =>
        m.extensions ||
        (m.alphaMode ?? 'OPAQUE') !== 'OPAQUE' ||
        Object.keys(m.extras ?? {}).length,
    )
  )
    return unsupported('authored-bands-or-special-material');
  if (
    doc.meshes.some(
      (m) =>
        m.weights ||
        m.primitives.some(
          (p) =>
            p.targets ||
            p.extensions ||
            (p.mode ?? 4) !== 4 ||
            !doc.materials[p.material] ||
            Object.keys(p.attributes).some(
              (k) => !['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(k),
            ),
        ),
    )
  )
    return unsupported('unsupported-primitive');
  await MeshoptSimplifier.ready;
  const bin = input.subarray(binaryHeader + 8),
    chunks = [bin];
  let size = bin.length,
    nearTriangles = 0,
    farTriangles = 0,
    worstRelativeError = 0;
  const materialPairs = new Map<number, [number, number]>();
  let silhouetteRejected = false;
  for (const mesh of doc.meshes) {
    const far: Primitive[] = [];
    for (const p of mesh.primitives) {
      const indices = readAccessor(doc, bin, p.indices, 'SCALAR');
      const positions = readAccessor(doc, bin, p.attributes.POSITION!, 'VEC3');
      const normals = readAccessor(doc, bin, p.attributes.NORMAL!, 'VEC3');
      const uv =
        p.attributes.TEXCOORD_0 === undefined
          ? undefined
          : readAccessor(doc, bin, p.attributes.TEXCOORD_0, 'VEC2');
      if (
        !(indices instanceof Uint32Array) ||
        !(positions instanceof Float32Array) ||
        !(normals instanceof Float32Array) ||
        (p.attributes.TEXCOORD_0 !== undefined && !uv)
      )
        return unsupported('unsupported-accessor');
      const vertices = positions.length / 3;
      if (
        indices.length % 3 ||
        normals.length !== positions.length ||
        (uv && uv.length !== vertices * 2) ||
        indices.some((i) => i >= vertices)
      )
        throw Error('AUTO_LOD_INVALID_PRIMITIVE');
      const weights = uv ? [0.25, 0.25, 0.25, 1, 1] : [0.25, 0.25, 0.25];
      const attrs = new Float32Array(vertices * weights.length);
      for (let v = 0; v < vertices; v++) {
        const dest = v * weights.length;
        attrs.set(normals.subarray(v * 3, v * 3 + 3), dest);
        if (uv) attrs.set(uv.subarray(v * 2, v * 2 + 2), dest + 3);
      }
      const target = Math.max(
        3,
        Math.floor((indices.length / 3) * rule.farTriangleRatio) * 3,
      );
      let reduced: Uint32Array = indices,
        error = 0;
      const overlap = rule.minSilhouetteOverlap
        ? silhouetteReference(positions, indices)
        : undefined;
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = MeshoptSimplifier.simplifyWithAttributes(
          indices,
          positions,
          3,
          attrs,
          weights.length,
          weights,
          null,
          target,
          rule.maxRelativeError / 3 ** attempt,
          ['PreserveFolds'],
        );
        if (
          !candidate[0].length ||
          candidate[0].length >= indices.length * 0.96
        )
          break;
        if (
          overlap &&
          overlap(candidate[0], rule.minSilhouetteOverlap!) <
            rule.minSilhouetteOverlap!
        ) {
          silhouetteRejected = true;
          continue;
        }
        [reduced, error] = candidate;
        break;
      }
      nearTriangles += indices.length / 3;
      if (!reduced.length || reduced.length >= indices.length) {
        farTriangles += indices.length / 3;
        continue;
      }
      farTriangles += reduced.length / 3;
      worstRelativeError = Math.max(worstRelativeError, error);
      let pair = materialPairs.get(p.material);
      if (!pair) {
        const original = doc.materials[p.material]!;
        const band = (enter: number[] | null, exit: number[] | null) => ({
          ...original,
          extras: {
            forgepilotDistanceBand: {
              version: 1,
              enter,
              exit,
              surface: 'model',
            },
          },
        });
        pair = [doc.materials.length, doc.materials.length + 1];
        doc.materials.push(
          band(null, rule.transitionMeters),
          band(rule.transitionMeters, null),
        );
        materialPairs.set(p.material, pair);
      }
      const indexSize = vertices > 65535 ? 4 : 2,
        length = indexSize * reduced.length;
      const data = Buffer.alloc(align(length));
      for (let i = 0; i < reduced.length; i++)
        data.writeUIntLE(reduced[i]!, i * indexSize, indexSize);
      const view =
        doc.bufferViews.push({
          buffer: 0,
          byteOffset: size,
          byteLength: length,
        }) - 1;
      const accessor =
        doc.accessors.push({
          bufferView: view,
          componentType: indexSize === 4 ? 5125 : 5123,
          count: reduced.length,
          type: 'SCALAR',
        }) - 1;
      size += data.length;
      chunks.push(data);
      p.material = pair[0];
      far.push({ ...p, indices: accessor, material: pair[1] });
    }
    mesh.primitives.push(...far);
  }
  if (nearTriangles === farTriangles)
    return unsupported(
      silhouetteRejected
        ? 'silhouette-threshold'
        : 'no-reduction-at-selected-error',
    );
  // Native static GLB admission counts drawn node instances, including repeated meshes.
  let deliveredTriangles = 0,
    deliveredParts = 0;
  for (const node of doc.nodes ?? []) {
    if (node.mesh === undefined) continue;
    for (const part of doc.meshes[node.mesh]!.primitives) {
      deliveredParts++;
      deliveredTriangles += doc.accessors[part.indices]!.count / 3;
    }
  }
  if (deliveredParts > 250 || deliveredTriangles > 100000)
    return unsupported('native-static-model-capacity');
  doc.buffers[0]!.byteLength = size;
  const json = Buffer.from(JSON.stringify(doc)),
    head = Buffer.alloc(20 + align(json.length) + 8, 32);
  if (head.length + size > 128 * 1024 * 1024)
    return unsupported('native-static-model-capacity');
  input.copy(head, 0, 0, 20);
  head.writeUInt32LE(head.length + size, 8);
  head.writeUInt32LE(align(json.length), 12);
  json.copy(head, 20);
  head.writeUInt32LE(size, head.length - 8);
  head.writeUInt32LE(0x004e4942, head.length - 4);
  return {
    status: 'generated' as const,
    bytes: Buffer.concat([head, ...chunks]),
    nearTriangles,
    farTriangles,
    worstRelativeError,
  };
}
