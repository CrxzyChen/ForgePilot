import assert from 'node:assert/strict';
import { readGlbContainer } from '../../studio/model/model-glb-container.ts';
import { modelPng } from './model-png.ts';

/** Change only base-color image inputs, preserving the external mesh/accessors. */
export function retexturedImportSource(
  sourcePath: string,
  files: ReadonlyMap<string, Uint8Array>,
) {
  const result = new Map(
    [...files].map(([path, bytes]) => [path, Buffer.from(bytes)]),
  );
  const replacement = modelPng(2, 255, 2, [25, 180, 220]);
  if (sourcePath.endsWith('.obj')) {
    const images = [...result.keys()].filter((path) => path.endsWith('.png'));
    assert.equal(images.length, 1, 'Pinned OBJ has one base-color PNG.');
    result.set(images[0], replacement);
    return result;
  }
  const entry = result.get(sourcePath)!;
  const glb = sourcePath.endsWith('.glb');
  const container = glb ? readGlbContainer(entry) : null;
  assert(!container?.ignoredChunkTypes.length);
  const document = container?.document ?? JSON.parse(entry.toString('utf8'));
  const imageIds = new Set<number>();
  for (const material of document.materials) {
    const texture = material.pbrMetallicRoughness?.baseColorTexture;
    if (texture) imageIds.add(document.textures[texture.index].source);
  }
  assert(imageIds.size > 0);
  let binary: Buffer | null = null;
  let bufferIndex: number;
  let offset: number;
  if (glb) {
    assert.equal(document.buffers.length, 1);
    assert(container?.binary);
    bufferIndex = 0;
    offset = Math.ceil(container.binary.length / 4) * 4;
    binary = Buffer.alloc(Math.ceil((offset + replacement.length) / 4) * 4);
    Buffer.from(container.binary).copy(binary);
    replacement.copy(binary, offset);
    document.buffers[0].byteLength = offset + replacement.length;
  } else {
    bufferIndex = document.buffers.length;
    offset = 0;
    const uri = 'reimport-base-color.bin';
    assert(!result.has(uri));
    document.buffers.push({ uri, byteLength: replacement.length });
    result.set(uri, replacement);
  }
  const view = document.bufferViews.length;
  document.bufferViews.push({
    buffer: bufferIndex,
    byteOffset: offset,
    byteLength: replacement.length,
  });
  for (const id of imageIds) {
    const image = document.images[id];
    delete image.uri;
    image.bufferView = view;
    image.mimeType = 'image/png';
  }
  const json = Buffer.from(JSON.stringify(document));
  if (!glb) result.set(sourcePath, json);
  else {
    const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
    json.copy(padded);
    const output = Buffer.alloc(28 + padded.length + binary!.length);
    output.writeUInt32LE(0x46546c67, 0);
    output.writeUInt32LE(2, 4);
    output.writeUInt32LE(output.length, 8);
    output.writeUInt32LE(padded.length, 12);
    output.writeUInt32LE(0x4e4f534a, 16);
    padded.copy(output, 20);
    output.writeUInt32LE(binary!.length, 20 + padded.length);
    output.writeUInt32LE(0x004e4942, 24 + padded.length);
    binary!.copy(output, 28 + padded.length);
    result.set(sourcePath, output);
  }
  return result;
}
