import assert from 'node:assert/strict';
import { readGlbContainer } from '../../studio/model/model-glb-container.ts';

/** Test-only revisions of pinned third-party files, not a ForgePilot re-export. */
export function translatedImportSource(
  sourcePath: string,
  files: ReadonlyMap<string, Uint8Array>,
  deltaX: number,
) {
  assert(Number.isFinite(deltaX) && deltaX !== 0);
  const result = new Map(
    [...files].map(([path, bytes]) => [path, Buffer.from(bytes)]),
  );
  const entry = result.get(sourcePath);
  assert(entry, 'The selected fixture must include its entry.');
  if (sourcePath.toLowerCase().endsWith('.obj')) {
    let count = 0;
    const text = entry
      .toString('utf8')
      .replace(
        /^(\s*v\s+)([^\s]+)([^\r\n]*)$/gmu,
        (_line, prefix: string, x: string, rest: string) => {
          assert(Number.isFinite(Number(x)));
          count++;
          return `${prefix}${Number(x) + deltaX}${rest}`;
        },
      );
    assert(count > 0, 'Expected OBJ vertices, not only metadata.');
    result.set(sourcePath, Buffer.from(text));
    return result;
  }
  const binaryFormat = sourcePath.toLowerCase().endsWith('.glb');
  assert(binaryFormat || sourcePath.toLowerCase().endsWith('.gltf'));
  const container = binaryFormat ? readGlbContainer(entry) : null;
  assert(
    !container?.ignoredChunkTypes.length,
    'Do not silently discard fixture chunks.',
  );
  const document = container?.document ?? JSON.parse(entry.toString('utf8'));
  const nodes = document.nodes as {
    children?: number[];
    matrix?: number[];
    translation?: number[];
  }[];
  assert(Array.isArray(nodes) && nodes.length > 0);
  const children = new Set(nodes.flatMap((node) => node.children ?? []));
  nodes.forEach((node, index) => {
    if (children.has(index)) return;
    if (node.matrix) {
      assert.equal(node.matrix.length, 16);
      node.matrix[12] += deltaX;
    } else {
      node.translation = [...(node.translation ?? [0, 0, 0])];
      node.translation[0] += deltaX;
    }
  });
  const json = Buffer.from(JSON.stringify(document));
  if (!binaryFormat) result.set(sourcePath, json);
  else {
    const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
    json.copy(padded);
    const binary = container!.binary;
    const output = Buffer.alloc(
      20 + padded.length + (binary ? 8 + binary.length : 0),
    );
    output.writeUInt32LE(0x46546c67, 0);
    output.writeUInt32LE(2, 4);
    output.writeUInt32LE(output.length, 8);
    output.writeUInt32LE(padded.length, 12);
    output.writeUInt32LE(0x4e4f534a, 16);
    padded.copy(output, 20);
    if (binary) {
      output.writeUInt32LE(binary.length, 20 + padded.length);
      output.writeUInt32LE(0x004e4942, 24 + padded.length);
      Buffer.from(binary).copy(output, 28 + padded.length);
    }
    result.set(sourcePath, output);
  }
  return result;
}
