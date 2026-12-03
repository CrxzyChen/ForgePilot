import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import { linkAnimationMesh, linkAnimationNodeMesh } from '../studio/animation/animation-mesh-link.ts';
const unskinned = process.argv.includes('--unskinned');
type Proposal = { id: string; proposalHash: string };
const evidence = mkdtempSync(resolve('artifacts/p51-morph-transaction-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
    parentDirectory: evidence,
    name: 'Morph Transaction',
  }),
  root = project.root;
const bytes = readFileSync(process.argv[2]);
writeFileSync(join(root, 'source.glb'), bytes);
const hash = (v: string | Uint8Array) =>
  createHash('sha256').update(v).digest('hex');
const args = {
  sourcePath: 'source.glb',
  expectedSourceHash: hash(bytes),
  importId: 'import:face',
  animationId: 'animation:face',
  modelId: 'model:face',
  resourceId: 'mesh:face',
  name: 'Original expression triangle',
  ticksPerSecond: 60,
  missingNormals: 'reject',
};
const before = readFileSync(join(root, 'assets/asset-manifest.json'));
const preview = callImportMcp<{
  modelPath: string;
  animationPath: string;
  descriptorPath: string;
  descriptorHash: string;
  morphResources: {
    id: string;
    path: string;
    sha256: string;
    skinId?: string;
    meshBindingId?: string;
    meshPartId: string;
  }[];
}>(root, 'animation.import.inspect', args);
assert.equal(preview.morphResources.length, 1);
const info = preview,
  morphInfo = info.morphResources[0];
assert(!existsSync(join(root, morphInfo.path)));
assert.deepEqual(
  readFileSync(join(root, 'assets/asset-manifest.json')),
  before,
);
const propose = () =>
  callImportMcp<Proposal>(root, 'change.propose', {
    summary: 'Import original morph expression',
    operations: [{ command: 'animation.import.create', input: args }],
  });
const stale = propose();
writeFileSync(
  join(root, 'source.glb'),
  Buffer.concat([bytes, Buffer.from([0])]),
);
const rejected = callImportMcp(root, 'change.apply', stale, {
  expectError: true,
});
assert.match(
  JSON.stringify(rejected),
  /changed|STALE|BASELINE|CONFLICT|missing/i,
);
assert(!existsSync(join(root, morphInfo.path)));
writeFileSync(join(root, 'source.glb'), bytes);
const created = propose();
callImportMcp(root, 'change.apply', created);
const sourceText = readFileSync(join(root, info.animationPath), 'utf8'),
  source = parseAnimationSource(sourceText);
const modelText = readFileSync(join(root, info.modelPath), 'utf8');
assert.equal(Boolean(morphInfo.meshBindingId), unskinned);
assert.equal(Boolean(morphInfo.skinId), !unskinned);
const vertices = (unskinned ? linkAnimationNodeMesh : linkAnimationMesh)(
  source,
  (morphInfo.meshBindingId ?? morphInfo.skinId)!,
  {
    id: args.resourceId,
    source: modelText,
  },
);
const morphText = readFileSync(join(root, morphInfo.path), 'utf8');
const morph = parseAnimationMorph(morphText, source, {
  resourceId: args.resourceId,
  partId: morphInfo.meshPartId,
  sourceHash: hash(modelText),
  vertexIds: [...vertices.keys()],
});
assert.equal(hash(morphText), morphInfo.sha256);
assert.equal(morph.id, morphInfo.id);
assert.equal(source.schemaVersion, unskinned ? '1.3.0' : '1.2.0');
assert(!morphText.includes('import-temporary'));
assert(!sourceText.includes('import-temporary'));
// A fresh MCP process reconstructs the owned snapshot from persisted GLB/identities.
callImportMcp(root, 'animation.import.query', {
  descriptorPath: info.descriptorPath,
  expectedDescriptorHash: info.descriptorHash,
});
assert.equal(readFileSync(join(root, morphInfo.path), 'utf8'), morphText);
const undo = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: created.id,
  expectedProposalHash: created.proposalHash,
  summary: 'Undo original morph import',
});
callImportMcp(root, 'change.apply', undo);
assert(!existsSync(join(root, morphInfo.path)));
assert(!existsSync(join(root, info.animationPath)));
assert(!existsSync(join(root, info.modelPath)));
assert.deepEqual(
  readFileSync(join(root, 'assets/asset-manifest.json')),
  before,
);
const reapplied = propose();
callImportMcp(root, 'change.apply', reapplied);
assert.equal(readFileSync(join(root, morphInfo.path), 'utf8'), morphText);
const result = {
  passed: true,
  unskinned,
  root,
  args,
  info,
  stale,
  rejected,
  created,
  undo,
  reapplied,
  checks: [
    'real MCP preview/propose/apply',
    'stale source rejection',
    'stable admitted morph/vertex identity',
    'base model revision',
    'snapshot reconstruction in fresh process',
    'inverse rollback restores files and manifest',
    'reapply exact bytes',
  ],
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
console.log(`PASS morph import transaction: ${evidence}`);
