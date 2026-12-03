import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-import-removal-'));
const root = join(output, 'project');
const boundFixture = process.argv[3]
  ? JSON.parse(readFileSync(process.argv[3], 'utf8'))
  : null;
cpSync(boundFixture?.root ?? base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const hash = (s: string | Uint8Array) =>
  createHash('sha256').update(s).digest('hex');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const morphPath = base.info.morphResources[0].path;
const original = read(morphPath);
const scenePath = 'scenes/main.game.json';
const sceneBefore = read(scenePath);
const boundScene = JSON.parse(sceneBefore);
const boundObject = boundFixture
  ? boundScene.objects.find(
      (o: { components: { data?: { morph?: unknown } }[] }) =>
        o.components.some((c) => c.data?.morph),
    )
  : null;
const boundMesh = boundObject?.components.find(
  (c: { data?: { morph?: unknown } }) => c.data?.morph,
);
const { document: raw, binary } = readGlbContainer(
  readFileSync(join(root, 'source.glb')),
);
// Disposable original technical fixture: keep a TRS clip while dropping morphs.
const document = raw as {
  meshes: { weights?: number[]; primitives: { targets?: unknown[] }[] }[];
  nodes: { weights?: number[] }[];
  animations: {
    channels: { target: { node: number; path: string }; sampler: number }[];
    samplers: { input: number; output: number; interpolation?: string }[];
  }[];
  accessors: {
    count: number;
    type: string;
    componentType: number;
    bufferView?: number;
  }[];
  bufferViews: { buffer: number; byteOffset: number; byteLength: number }[];
  buffers: { byteLength: number }[];
};
for (const mesh of document.meshes) {
  delete mesh.weights;
  for (const p of mesh.primitives) delete p.targets;
}
for (const node of document.nodes) delete node.weights;
const clip = document.animations[0],
  previous = clip.samplers[clip.channels[0].sampler];
const count = document.accessors[previous.input].count;
const offset = binary!.length;
const view = document.bufferViews.length;
document.bufferViews.push({
  buffer: 0,
  byteOffset: offset,
  byteLength: count * 12,
});
const accessor = document.accessors.length;
document.accessors.push({
  bufferView: view,
  componentType: 5126,
  count,
  type: 'VEC3',
});
clip.samplers = [
  { input: previous.input, output: accessor, interpolation: 'LINEAR' },
];
clip.channels = [
  {
    sampler: 0,
    target: { node: clip.channels[0].target.node, path: 'translation' },
  },
];
const bin = Buffer.concat([binary!, Buffer.alloc(count * 12)]);
document.buffers[0].byteLength = bin.length;
const json = Buffer.from(JSON.stringify(document)),
  padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
json.copy(padded);
const bytes = Buffer.alloc(28 + padded.length + bin.length);
bytes.writeUInt32LE(0x46546c67, 0);
bytes.writeUInt32LE(2, 4);
bytes.writeUInt32LE(bytes.length, 8);
bytes.writeUInt32LE(padded.length, 12);
bytes.writeUInt32LE(0x4e4f534a, 16);
padded.copy(bytes, 20);
bytes.writeUInt32LE(bin.length, 20 + padded.length);
bytes.writeUInt32LE(0x004e4942, 24 + padded.length);
bin.copy(bytes, 28 + padded.length);
writeFileSync(join(root, 'without-morph.glb'), bytes);
let args = {
  ...base.args,
  sourcePath: 'without-morph.glb',
  expectedSourceHash: hash(bytes),
  descriptorPath: base.info.descriptorPath,
  expectedDescriptorHash: base.info.descriptorHash,
};
type Preview = {
  identity: {
    removedIds: string[];
    conflicts: { sourceKey: string; previousIds: string[] }[];
  };
  morphMerge: {
    resources: unknown;
    removedPaths: string[];
    conflicts: unknown[];
  };
  removedReferences: { complete: boolean; references: unknown[] };
  commitGuards: Record<string, unknown>;
  liveMerge: { source: { schemaVersion: string } | null };
};
let preview = callImportMcp<Preview>(
  root,
  'animation.import.preview_reimport',
  args,
);
if (preview.identity.conflicts.length) {
  const resolutions = preview.identity.conflicts.map((c) => {
    assert.equal(c.previousIds.length, 1);
    return { sourceKey: c.sourceKey, previousId: c.previousIds[0] };
  });
  args = { ...args, resolutions };
  preview = callImportMcp<Preview>(
    root,
    'animation.import.preview_reimport',
    args,
  );
}
writeFileSync(join(output, 'preview.json'), JSON.stringify(preview, null, 2));
assert(preview.morphMerge, JSON.stringify(preview));
assert.deepEqual(preview.morphMerge.conflicts, []);
assert.deepEqual(preview.morphMerge.removedPaths, [morphPath]);
assert(
  preview.identity.removedIds.length > 0 &&
    preview.identity.removedIds.every((id) => id.startsWith('morph-target:')),
);
assert(
  preview.removedReferences.complete &&
    (boundFixture
      ? preview.removedReferences.references.length > 0
      : !preview.removedReferences.references.length),
);
const local = JSON.parse(original);
local.targets[0].defaultWeight += 0.1;
writeFileSync(join(root, morphPath), JSON.stringify(local));
const conflict = callImportMcp<Preview>(
  root,
  'animation.import.preview_reimport',
  args,
);
assert.equal(conflict.morphMerge.resources, null);
assert(conflict.morphMerge.conflicts.length > 0);
writeFileSync(join(root, morphPath), original);
mkdirSync(join(root, 'prefabs'), { recursive: true });
writeFileSync(
  join(root, 'prefabs/reference.json'),
  JSON.stringify({ morphPath }),
);
const referenced = callImportMcp<Preview>(
  root,
  'animation.import.preview_reimport',
  args,
);
assert(referenced.removedReferences.references.length > 0);
const rejected = callImportMcp(
  root,
  'change.propose',
  {
    summary: 'Reject referenced morph removal',
    operations: [
      {
        command: 'animation.import.reimport',
        input: { ...args, ...referenced.commitGuards },
      },
    ],
  },
  { expectError: true },
);
assert.match(JSON.stringify(rejected), /conflict/i);
assert.equal(read(morphPath), original);
writeFileSync(join(root, 'prefabs/reference.json'), '{}');
preview = callImportMcp<Preview>(
  root,
  'animation.import.preview_reimport',
  args,
);
const paths = [
  morphPath,
  base.info.descriptorPath,
  base.info.animationPath,
  base.info.modelPath,
  'assets/asset-manifest.json',
  scenePath,
];
const before = new Map(paths.map((p) => [p, read(p)]));
type Proposal = { id: string; proposalHash: string };
const proposal = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Remove unchanged unreferenced imported morph',
  operations: [
    ...(boundFixture
      ? [
          {
            command: 'scene.mesh.morph',
            input: {
              scene: scenePath,
              objectId: boundObject.id,
              componentId: boundMesh.id,
              morph: null,
            },
          },
        ]
      : []),
    {
      command: 'animation.import.reimport',
      input: { ...args, ...preview.commitGuards },
    },
  ],
});
assert.equal(read(morphPath), original);
assert.equal(read(scenePath), sceneBefore);
callImportMcp(root, 'change.apply', proposal);
assert(!existsSync(join(root, morphPath)));
if (boundFixture) {
  const data = JSON.parse(read(scenePath))
    .objects.find((o: { id: string }) => o.id === boundObject.id)
    .components.find((c: { id: string }) => c.id === boundMesh.id).data;
  assert.equal(data.morph, undefined);
  assert.deepEqual(data.animation, boundMesh.data.animation);
  const asset = JSON.parse(read('assets/asset-manifest.json')).assets.find(
    (a: { id: string }) => a.id === base.args.resourceId,
  );
  const resource = buildAnimationResourcePreview({
    projectRoot: root,
    requestId: 'removed_morph',
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    resourceId: asset.id,
    expectedArtifactHash: asset.sha256,
    expectedSourceHash: hash(read(base.info.animationPath)),
    kind: 'animation-resource-preview',
    binding: data.animation,
  });
  assert(resource.parts.length > 0);
  assert(!resource.morph);
}
const descriptor = JSON.parse(read(base.info.descriptorPath));
const mapping = JSON.parse(read(descriptor.mapping.path));
assert(
  !mapping.entries.some((e: { kind: string }) => e.kind === 'morph-target'),
);
const repeated = callImportMcp<Preview>(
  root,
  'animation.import.preview_reimport',
  {
    ...args,
    expectedDescriptorHash: hash(read(base.info.descriptorPath)),
    resolutions: [],
  },
);
assert.equal(repeated.liveMerge.source?.schemaVersion, '1.2.0');
assert.deepEqual(repeated.morphMerge.conflicts, []);
assert.deepEqual(repeated.morphMerge.removedPaths, []);
const rollback = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: proposal.id,
  expectedProposalHash: proposal.proposalHash,
  summary: 'Restore morph import ownership',
});
callImportMcp(root, 'change.apply', rollback);
for (const [path, text] of before) assert.equal(read(path), text, path);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      root,
      passed: true,
      boundScene: !!boundFixture,
      proposal,
      rollback,
      removedIds: preview.identity.removedIds,
      checks: [
        'local-edit-conflict',
        'reference-conflict',
        'preview-no-write',
        'mcp-apply',
        'mapping-removal',
        'exact-inverse',
      ],
    },
    null,
    2,
  ),
);
console.log(`morph import removal passed: ${output}`);
