import { animationDemoRobotGlb } from './animation-demo-robot-glb.ts';
import { readGlbContainer } from '../../studio/model/model-glb-container.ts';
export const RETARGET_ROBOT_PROPORTIONS = {
  bodyWidth: 1.45,
  torsoHeight: 0.85,
  armLength: 1.3,
  legLength: 1.6,
  headScale: 0.85,
};
/** Original mechanical character variant. Changes bind geometry and joint offsets,
 * never skeleton scales; original generator and animation curves remain unchanged. */
export function animationProportionedRobotGlb() {
  const parsed = readGlbContainer(animationDemoRobotGlb());
  const doc = parsed.document as unknown as {
    asset: { generator: string };
    extras?: unknown;
    nodes: { translation?: number[] }[];
    accessors: {
      bufferView: number;
      byteOffset?: number;
      count: number;
      min?: number[];
      max?: number[];
    }[];
    bufferViews: { byteOffset: number }[];
    meshes: {
      primitives: { attributes: { POSITION: number; JOINTS_0: number } }[];
    }[];
    skins: { inverseBindMatrices: number }[];
    materials: { pbrMetallicRoughness: { baseColorFactor: number[] } }[];
  };
  const binary = Buffer.from(parsed.binary!);
  const p = RETARGET_ROBOT_PROPORTIONS,
    hip = 0.08 + 0.92 * p.legLength;
  const old = [
    [0, 0, 0],
    [0, 1, 0],
    [0, 1.9, 0],
    [-0.58, 1.45, 0],
    [0.58, 1.45, 0],
    [-0.22, 1, 0],
    [0.22, 1, 0],
  ];
  const origins = [
    [0, 0, 0],
    [0, hip, 0],
    [0, hip + 0.9 * p.torsoHeight, 0],
    [-0.58 * p.bodyWidth, hip + 0.45 * p.torsoHeight, 0],
    [0.58 * p.bodyWidth, hip + 0.45 * p.torsoHeight, 0],
    [-0.22 * p.bodyWidth, hip, 0],
    [0.22 * p.bodyWidth, hip, 0],
  ];
  const scales = [
    [1, 1, 1],
    [p.bodyWidth, p.torsoHeight, 1],
    [p.headScale, p.headScale, p.headScale],
    [1, p.armLength, 1],
    [1, p.armLength, 1],
    [1, p.legLength, 1],
    [1, p.legLength, 1],
  ];
  const offset = (index: number) =>
    doc.bufferViews[doc.accessors[index].bufferView].byteOffset +
    (doc.accessors[index].byteOffset ?? 0);
  const attributes = doc.meshes[0].primitives[0].attributes;
  const position = doc.accessors[attributes.POSITION],
    po = offset(attributes.POSITION),
    jo = offset(attributes.JOINTS_0);
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let vertex = 0; vertex < position.count; vertex++) {
    const bone = binary.readUInt8(jo + vertex * 4);
    for (let axis = 0; axis < 3; axis++) {
      const at = po + vertex * 12 + axis * 4;
      binary.writeFloatLE(
        origins[bone][axis] +
          (binary.readFloatLE(at) - old[bone][axis]) * scales[bone][axis],
        at,
      );
      const value = binary.readFloatLE(at);
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  position.min = min;
  position.max = max;
  const ibm = offset(doc.skins[0].inverseBindMatrices);
  for (let bone = 0; bone < 7; bone++)
    for (let axis = 0; axis < 3; axis++)
      binary.writeFloatLE(
        -origins[bone][axis],
        ibm + bone * 64 + 48 + axis * 4,
      );
  for (let bone = 1; bone < 7; bone++) {
    const parent = bone >= 2 && bone <= 4 ? 1 : 0;
    doc.nodes[bone].translation = origins[bone].map(
      (v, i) => v - origins[parent][i],
    );
  }
  doc.materials[0].pbrMetallicRoughness.baseColorFactor = [0.9, 0.55, 0.2, 1];
  doc.asset.generator =
    'ForgePilot original proportioned R8 robot; procedural source included';
  doc.extras = {
    provenance: 'scripts/fixtures/animation-proportioned-robot-glb.ts',
    proportions: p,
  };
  const json = Buffer.from(JSON.stringify(doc)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const out = Buffer.alloc(28 + padded.length + binary.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(out, 20);
  out.writeUInt32LE(binary.length, 20 + padded.length);
  out.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(out, 28 + padded.length);
  return out;
}
