import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-input-delivery-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/ai-game-player.exe');
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Native input delivery',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
createNativeAccessFixture(project.root);
const scenePath = join(project.root, 'scenes/main.game.json');
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
const reference = JSON.parse(
  readFileSync('fixtures/r10/native-render-2d/scenes/main.game.json', 'utf8'),
);
scene.objects[0].components.push(...reference.objects[1].components);
scene.objects[0].components.find(
  (component: { type: string }) => component.type === 'render:shape2d',
).data.shape = 'rectangle';
scene.objects[511].components.push(...reference.objects[0].components);
const cameraTransform = structuredClone(reference.objects[1].components[0]);
cameraTransform.data.position.x = 256;
scene.objects[511].components.push(cameraTransform);
assert.equal(scene.objects.length, 512);
writeFileSync(scenePath, JSON.stringify(scene));
const manifestPath = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.builtin_components = [
  'core:transform2d',
  'render:camera2d',
  'render:shape2d',
];
manifest.input_actions = { 'input:move': 'number' };
manifest.modules.push({
  id: 'fixture:movement',
  source: 'scripts/movement.ts',
});
manifest.systems.push({
  id: 'fixture:movement',
  module: 'fixture:movement',
  export: 'movement',
  writable: [{ object: 'fixture:object-0', component: 'instance:transform' }],
  object_namespace: null,
});
writeFileSync(manifestPath, JSON.stringify(manifest));
writeFileSync(
  join(project.root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){ctx.writeField('fixture:object-0','instance:transform','/position/x',ctx.readInput('input:move')??0);}};`,
);
writeFileSync(
  join(project.root, 'input/actions.json'),
  JSON.stringify({
    schemaVersion: '1.0.0',
    actions: [{ id: 'input:move', bindings: ['ArrowRight'] }],
  }),
);
const built = await new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: binary,
  engineVersion: '0.4.0-preview.1',
}).build('development');
const runs = [];
for (let trial = 0; trial < 3; trial++) {
  const capture = join(output, `trial-${trial}.png`);
  const result = spawnSync(
    join(built.outputDirectory, built.executable),
    [
      '--package',
      join(built.outputDirectory, 'game/player-package.json'),
      '--smoke',
      '3',
      '--smoke-capture',
      capture,
      '--smoke-scheduling-probe',
      '--smoke-scheduling-inputs',
      'input:move',
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 45000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  writeFileSync(join(output, `trial-${trial}-stdout.txt`), result.stdout ?? '');
  writeFileSync(join(output, `trial-${trial}-stderr.txt`), result.stderr ?? '');
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  const run = JSON.parse(result.stdout.trim());
  const audit = run.nativeInputAudit;
  assert.equal(run.framesPresented, 3);
  assert.equal(run.schedulingProbe.holdStartedAtTick, 120);
  assert(run.schedulingProbe.heldMs >= 500);
  assert.equal(audit.accepted, 256);
  assert.equal(audit.submitted, 256);
  assert.equal(audit.applied, 256);
  assert.equal(audit.cancelled, 0);
  assert.equal(audit.rejected, 1);
  assert.equal(audit.queuePeak, 256);
  assert.equal(audit.truncatedEvents, 0);
  assert.equal(audit.captureEnabled, true);
  for (const stage of ['accepted', 'submitted', 'applied']) {
    const rows = audit.events.filter(
      (e: { stage: string }) => e.stage === stage,
    );
    assert.deepEqual(
      rows.map((e: { sequence: number }) => e.sequence),
      Array.from({ length: 256 }, (_, i) => i + 1),
    );
    if (stage === 'applied')
      assert(rows.every((e: { tick: number }) => e.tick === 122));
  }
  const receipts = run.schedulingProbe.inputReceipts;
  assert.equal(receipts.length, 257);
  assert(
    receipts.slice(0, 256).every((r: { accepted: boolean }) => r.accepted),
  );
  assert.equal(receipts[256].accepted, false);
  assert.equal(receipts[256].receipt.code, 'NATIVE_INPUT_QUEUE_LIMIT');
  for (const receipt of receipts)
    assert(receipt.receivedMs <= 100, JSON.stringify(receipt));
  const actor = run.nativeProbeRender.payload.drawables.find(
    (d: { objectId: string }) => d.objectId === 'fixture:object-0',
  );
  assert(actor);
  assert.equal(actor.transform2d.position[0], 256);
  assert(run.frameTimings.every((f: { tick: number }) => f.tick >= 122));
  const pixels = spawnSync(
    'python',
    ['scripts/r10/check-input-actor-pixels.py', capture],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 },
  );
  assert.equal(pixels.error, undefined);
  assert.equal(pixels.status, 0, pixels.stderr);
  run.pixelEvidence = JSON.parse(pixels.stdout);
  runs.push(run);
}
const sources = [
  binary,
  scenePath,
  manifestPath,
  join(project.root, 'scripts/work.ts'),
  join(project.root, 'scripts/movement.ts'),
  'scripts/check-r10-native-input-delivery.ts',
  'scripts/r10/native-access-fixture.ts',
  'scripts/r10/check-input-actor-pixels.py',
  'docs/testing/R10-NATIVE-INPUT-DELIVERY-v1.json',
  'crates/player/src/main.rs',
  'crates/player/src/native_input_audit.rs',
  'crates/player/src/scheduling_probe.rs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      objects: 512,
      active: 256,
      scope:
        'Three actual development Player windows with Winit-injected gameplay inputs, not OS keyboard or release qualification',
      runs,
      hashes: Object.fromEntries(
        sources.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(
  'PASS512-object native window input delivery:256 ordered applications, explicit rejection, rendered result across3 processes',
  output,
);
