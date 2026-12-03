import { modelPng } from '../fixtures/model-png.ts';

export function packReviewGlb(document, binary) {
  const json = Buffer.from(JSON.stringify(document));
  const jsonSize = Math.ceil(json.length / 4) * 4, binSize = Math.ceil(binary.length / 4) * 4;
  const bytes = Buffer.alloc(28 + jsonSize + binSize);
  bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(jsonSize, 12); bytes.writeUInt32LE(0x4e4f534a, 16); bytes.fill(32, 20, 20 + jsonSize); json.copy(bytes, 20);
  bytes.writeUInt32LE(binSize, 20 + jsonSize); bytes.writeUInt32LE(0x004e4942, 24 + jsonSize); Buffer.from(binary).copy(bytes, 28 + jsonSize);
  return bytes;
}

/** Independent hand-authored mesh/instances; not a Studio-generated shape recipe. */
export function texturedReviewGlb(after = false) {
  const chunks = [], views = [];
  let offset = 0;
  const append = (bytes, target) => {
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4); bytes.copy(padded);
    const index = views.length; views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    chunks.push(padded); offset += padded.length; return index;
  };
  const floats = values => Buffer.from(new Float32Array(values).buffer);
  append(floats([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0]), 34962);
  append(floats([0,0,1, 0,0,1, 0,0,1, 0,0,1]), 34962);
  append(floats([0,0, 1,0, 1,1, 0,1]), 34962);
  append(Buffer.from(new Uint16Array([0,1,2,0,2,3]).buffer), 34963);
  append(floats([1,0,0,1, 1,0,0,1, 1,0,0,1, 1,0,0,1]), 34962);
  const images = [
    modelPng(32,255,32,undefined,(x,y)=>after ? (x<16?[40,200,80]:[180,60,200]) : (y<16?[220,70,40]:[40,120,220])),
    modelPng(4,255,4,[128,128,255]),
    modelPng(4,255,4,[255,180,20]),
    modelPng(4,255,4,[230,230,230]),
    modelPng(4,255,4,[40,20,10]),
  ].map(bytes => ({ bytes, view: append(bytes) }));
  const document = {
    asset: { version: '2.0', generator: 'independent-neutral-review-fixture/1' },
    scene: 0, scenes: [{ nodes: [0,1] }],
    nodes: [{ name: 'Front', mesh: 0, translation: after ? [-0.4,0.25,0] : [0,0,0] }, { name: 'Wing', mesh: 0, translation: [1,0,0], rotation: [0,Math.SQRT1_2,0,Math.SQRT1_2], scale: after ? [0.6,1.3,1] : [0.7,0.7,0.7] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, TANGENT: 4 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'Embedded maps', extras: { forgepilotPbr: {version:1} }, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [1,1,1,1], baseColorTexture: {index:0}, metallicFactor: 0.2, roughnessFactor: 0.8, metallicRoughnessTexture: {index:2} }, normalTexture: {index:1}, occlusionTexture: {index:3, strength:0.7}, emissiveTexture: {index:4}, emissiveFactor: [0.1,0.1,0.1] }],
    textures: images.map((_, source) => ({source,sampler:0})), samplers: [{wrapS:33071,wrapT:33071,minFilter:9729,magFilter:9729}],
    images: images.map(image => ({bufferView:image.view,mimeType:'image/png'})),
    buffers: [{byteLength:offset}], bufferViews: views,
    accessors: [{bufferView:0,componentType:5126,count:4,type:'VEC3',min:[-1,-1,0],max:[1,1,0]}, {bufferView:1,componentType:5126,count:4,type:'VEC3'}, {bufferView:2,componentType:5126,count:4,type:'VEC2'}, {bufferView:3,componentType:5123,count:6,type:'SCALAR'}, {bufferView:4,componentType:5126,count:4,type:'VEC4'}],
  };
  return { bytes: packReviewGlb(document, Buffer.concat(chunks)), document, binary: Buffer.concat(chunks), images: images.map(image=>image.bytes) };
}
