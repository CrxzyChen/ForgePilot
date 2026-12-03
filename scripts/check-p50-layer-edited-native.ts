import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationLayerStack } from '../studio/animation/animation-layer-stack-parser.ts';
import { sampleAnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import { createAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const ui = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.equal(ui.status, 'PASS');
const evidence = mkdtempSync(resolve('artifacts/p50-layer-edited-native-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const source = parseAnimationSource(read(base.sourcePath));
const before = read(base.stackPath);
const original = parseAnimationLayerStack(before, source);
const edited = parseAnimationLayerStack(JSON.stringify(ui.edited), source);
const preview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.layer_stack.preview',
  {
    path: base.sourcePath,
    expectedSourceHash: hash(read(base.sourcePath)),
    stackPath: base.stackPath,
    expectedStackHash: hash(before),
    stack: edited,
  },
);
assert.equal(read(base.stackPath), before);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Verify Studio edited layer definition on native GPU',
    operations: preview.operations,
  },
);
callImportMcp(root, 'change.apply', proposal);
const saved = parseAnimationLayerStack(read(base.stackPath), source);
assert.deepEqual(saved, edited);
assert.notDeepEqual(
  sampleAnimationLayerStack(source, saved, 15, { blend: 1 }),
  sampleAnimationLayerStack(source, original, 15, { aim: 1 }),
);
const skin = source.skins.find((s) => s.id === base.binding.skinId)!;
const mesh = JSON.parse(read('assets/asset-manifest.json')).assets.find(
  (a: { id: string }) => a.id === skin.meshResourceId,
);
const cases = [0, 15, 31].flatMap((tick) =>
  [0, 1, 2].map((blend) => {
    const parameters = { blend };
    const sampled = sampleAnimationLayerStack(source, saved, tick, parameters);
    return {
      tick,
      parameters,
      stackPath: base.stackPath,
      stackHash: hash(read(base.stackPath)),
      state: createAnimationLayerInstance(
        source,
        saved,
        'animation-instance:edited-native',
        parameters,
        tick,
      ),
      palette: Object.fromEntries(
        sampled.palettes
          .find((p) => p.skinId === skin.id)!
          .bones.map((b) => [b.boneId, b.matrix]),
      ),
    };
  }),
);
const fixture = join(evidence, 'fixture.json');
writeFileSync(
  fixture,
  JSON.stringify({
    root,
    sourcePath: base.sourcePath,
    sourceHash: hash(read(base.sourcePath)),
    skin,
    skinId: skin.id,
    meshId: mesh.id,
    meshPath: mesh.path,
    partId: skin.meshPartId,
    cases,
  }),
);
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_layer_resource::tests::binds_published_layer_mesh',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_LAYER_MESH_FIXTURE: fixture },
  },
);
writeFileSync(join(evidence, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      uiEvidence: resolve(process.argv[3]),
      proposal,
      cases: cases.length,
      changedPalette: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS Studio edited layer definition, MCP save, native palettes and GPU vertices: ' +
    evidence,
);
