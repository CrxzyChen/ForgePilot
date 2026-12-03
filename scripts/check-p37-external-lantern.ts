import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { modelDependencyPath } from '../studio/model/model-gltf-image.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';

const revision = '9429648735279342b4c32b8745f7904196607379';
const base = `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/${revision}/`;
const root = resolve('artifacts/r6-external-models', revision);
const lockedHashes: Record<string, string> = {
  'Models/Lantern/README.md':
    '58a4903ae9c0bbb7d3f6ff1b9263b3b480edb7ca82109afdb06723275835a6c7',
  'LICENSES/CC0-1.0.txt':
    'a43fc2004d1e073f1107a1f6146664d08dae6cea93cb828742a4bec6da828e91',
  'Models/Lantern/glTF-Binary/Lantern.glb':
    'a79458c4b02d695187a952f23a63b8bf278e7bc3d316a3c2a314f2d6974181f1',
  'Models/Lantern/glTF/Lantern.gltf':
    '2106fea76c458caf43078c34ae7da7016cedd1f22e6f4badf94590be590f53d6',
  'Models/Lantern/glTF/Lantern.bin':
    'ef0e2e89e4b14ff9035b43867a16dc3218569b29363ccb16b283b86f1dc50eb0',
  'Models/Lantern/glTF/Lantern_baseColor.png':
    'a2d6aa660f0b9ce46b3863e955248454e73be96063218b799af9f750e0f7be71',
  'Models/Lantern/glTF/Lantern_roughnessMetallic.png':
    '01b8105756fd86f13e66602f85ee03e7e5daf22a8531f32bef8bbe678cf38cf6',
  'Models/Lantern/glTF/Lantern_normal.png':
    '3318a4d3bef8be53c192d87b7401145493774126c54a22e50e1269f9476065fa',
  'Models/Lantern/glTF/Lantern_emissive.png':
    'eafa6390501d537f5bbcf92c64ad1c39d2493aef4508e9cc9d537771efe8bad7',
};
const sha = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const provenance: {
  path: string;
  url: string;
  bytes: number;
  sha256: string;
}[] = [];
let total = 0;
async function source(path: string) {
  modelDependencyPath(path);
  assert.ok(lockedHashes[path], `Unpinned dependency: ${path}`);
  const target = join(root, path);
  let bytes: Uint8Array;
  if (existsSync(target)) bytes = readFileSync(target);
  else {
    if (!process.argv.includes('--fetch'))
      throw Error(
        `Missing fixture ${path}; explicitly run --fetch to populate pinned assets.`,
      );
    const response = await fetch(base + path, {
      signal: AbortSignal.timeout(90000),
      redirect: 'error',
    });
    if (!response.ok || !response.body)
      throw Error(`Fixture HTTP ${response.status}: ${path}`);
    const chunks: Uint8Array[] = [];
    let count = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        count += value.byteLength;
        if (count + total > 128 * 1024 * 1024)
          throw Error('Fixture download exceeds byte budget.');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    bytes = Buffer.concat(chunks);
    assert.equal(
      sha(bytes),
      lockedHashes[path],
      `Downloaded fixture hash mismatch: ${path}`,
    );
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes, { flag: 'wx' });
  }
  assert.equal(
    sha(bytes),
    lockedHashes[path],
    `Cached fixture hash mismatch: ${path}`,
  );
  total += bytes.byteLength;
  if (total > 128 * 1024 * 1024)
    throw Error('Fixture set exceeds byte budget.');
  provenance.push({
    path,
    url: base + path,
    bytes: bytes.byteLength,
    sha256: sha(bytes),
  });
  console.log(`fixture ${path}: ${bytes.byteLength} bytes ${sha(bytes)}`);
  return bytes;
}
await source('Models/Lantern/README.md');
await source('LICENSES/CC0-1.0.txt');
const reports: unknown[] = [];
for (const format of ['glb', 'gltf'] as const) {
  const directory = format === 'glb' ? 'glTF-Binary' : 'glTF';
  const prefix = `Models/Lantern/${directory}/`;
  const path = `Lantern.${format}`;
  const bytes = await source(prefix + path);
  const files = new Map([[path, bytes]]);
  const document =
    format === 'glb'
      ? readGlbContainer(bytes).document
      : JSON.parse(new TextDecoder().decode(bytes));
  if (format === 'gltf') {
    for (const table of [document.buffers, document.images])
      for (const entry of table ?? []) {
        if (entry.uri === undefined) continue;
        const dependency = modelDependencyPath(entry.uri);
        if (!files.has(dependency))
          files.set(dependency, await source(prefix + dependency));
      }
  }
  const input = {
    importId: 'import:external-lantern',
    sourcePath: path,
    files,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  };
  assert.throws(
    () => planGltfImport(input),
    /explicit compatibility conversion/,
  );
  const converted = planGltfImport({
    ...input,
    materialPolicy: 'base-color-only',
  });
  assert.ok(converted.document);
  assert.equal(converted.document.meshes.length, 3);
  assert.equal(converted.report.compatibility, 'converted_with_warnings');
  assert.deepEqual(converted.report.blockingLimitations, []);
  assert.ok(
    converted.report.conversions.includes('DROPPED_TANGENTS_FOR_BASE_COLOR'),
  );
  assert.ok(converted.report.limitations.includes('NORMAL_TEXTURE'));
  assert.ok(!converted.report.limitations.includes('EMISSIVE'));
  assert.ok(
    converted.document.materials.some((material) => material.emissiveTexture),
  );
  assert.ok(converted.imageSources.length >= 4);
  reports.push({
    format,
    generator: document.asset?.generator ?? null,
    producerVersion: null,
    report: converted.report,
    decodedImages: converted.imageSources.map((image) => ({
      sha256: image.sha256,
      width: image.width,
      height: image.height,
    })),
    nodes: converted.document.nodes.length,
    meshes: converted.document.meshes.length,
  });
}
const report = {
  gate: 'Pinned external Lantern GLB/glTF compatibility',
  revision,
  license: 'CC0-1.0',
  provenance,
  reports,
  result: 'passed',
  exclusions: [
    'producer tool version is not present in asset metadata',
    'independent OBJ samples',
    'Studio UI and scene/native Player rendering',
    'game packaging and round acceptance',
  ],
};
writeFileSync(
  join(root, 'lantern-report.json'),
  JSON.stringify(report, null, 2),
);
console.log(
  JSON.stringify({
    result: report.result,
    evidence: join(root, 'lantern-report.json'),
    formats: 2,
  }),
);
