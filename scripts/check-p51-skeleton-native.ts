import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
import { animationSkinPalette } from '../studio/animation/animation-skinning.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const ui = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.equal(ui.status, 'PASS');
const output = mkdtempSync(resolve('artifacts/p51-skeleton-native-'));
const scenarios = ['edited', 'mapped'].map((kind) => {
  const root = join(output, kind);
  cpSync(base.root, root, {
    recursive: true,
    filter: (p) =>
      !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
  });
  const source = parseAnimationSource(JSON.stringify(ui[kind]));
  const prior = readFileSync(join(root, base.sourcePath));
  const preview = callImportMcp<{ operations: unknown[] }>(
    root,
    'animation.preview',
    {
      path: base.sourcePath,
      expectedSourceHash: createHash('sha256').update(prior).digest('hex'),
      source,
    },
  );
  const proposal = callImportMcp<{ id: string; proposalHash: string }>(
    root,
    'change.propose',
    {
      summary: 'Validate Studio skeleton edit in native Player',
      operations: preview.operations,
    },
  );
  callImportMcp(root, 'change.apply', proposal);
  assert.deepEqual(
    JSON.parse(readFileSync(join(root, base.sourcePath), 'utf8')),
    source,
  );
  const skin = source.skins[0];
  const mesh = JSON.parse(
    readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
  ).assets.find((a: { id: string }) => a.id === skin.meshResourceId);
  const snapshot = structuredClone(base.full.renderSnapshot);
  snapshot.payload.drawables = [
    snapshot.payload.drawables.find(
      (d: { animation?: unknown }) => d.animation,
    ),
  ];
  snapshot.payload.drawables[0].animation = {
    schemaVersion: '1.3.0',
    descriptorPath: null,
    sourcePath: base.sourcePath,
    skinId: skin.id,
    state: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:skeleton-native',
      animationId: source.animationId,
      clipId: source.clips[0].id,
      simulationTicksPerSecond: 60,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: true,
    },
  };
  snapshot.payload.cameras = [
    {
      id: 'camera:skeleton',
      space: '3d',
      primary: true,
      transform3d: {
        position: [0, 1, 4],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      near: 0.01,
      far: 100,
      verticalFovRadians: Math.PI / 3,
      clearColor: [0.031, 0.051, 0.075, 1],
    },
  ];
  const cases = [0, 16, 30].map((tick) => {
    const sampled = sampleAnimationSourceTick(
      source,
      source.clips[0].id,
      tick,
      true,
    );
    return {
      tick,
      palette: Object.fromEntries(
        animationSkinPalette(
          source,
          skin.id,
          new Map(sampled.poses.map((p) => [p.id, p.pose])),
        ),
      ),
    };
  });
  return {
    kind,
    root,
    sourcePath: base.sourcePath,
    skinId: skin.id,
    meshPath: mesh.path,
    meshId: mesh.id,
    partId: skin.meshPartId,
    snapshot,
    cases,
    proposal,
  };
});
const fixture = join(output, 'fixture.json');
writeFileSync(fixture, JSON.stringify({ output, scenarios }));
console.log('Fixture saved; checking native palettes and rendered frames.');
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_draw::tests::renders_edited_skeletons',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_SKELETON_DRAW: fixture },
  },
);
writeFileSync(join(output, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      uiEvidence: resolve(process.argv[3]),
      fixture,
      scenarios: scenarios.map((s) => ({
        kind: s.kind,
        root: s.root,
        proposal: s.proposal,
      })),
    },
    null,
    2,
  ),
);
console.log(
  'PASS Studio skeleton edits, MCP save, native palettes and GPU rendering: ' +
    output,
);
