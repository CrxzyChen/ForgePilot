import { loadProjectAnimationBinding } from '../studio/animation/animation-project-runtime.ts';
import { parseAnimationSceneBinding, controlAnimationSceneBinding } from '../studio/resource-validation/animation-scene-binding-parser.js';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { createAnimationMachineState, stepAnimationMachine, sampleAnimationMachineSkin, type AnimationMachine } from '../studio/animation/animation-state-machine.ts';
const base = resolve(process.argv[2]);
const evidence = mkdtempSync(resolve('artifacts/p49-native-machine-mesh-')),
  root = join(evidence, 'project');
cpSync(base, root, {
  recursive: true,
  filter: (p) => !p.includes('.aigame') && !p.includes('.git'),
});
const sourcePath =
  'animations/' +
  readdirSync(join(root, 'animations')).find((p) =>
    p.endsWith('.animation.json'),
  );
const sourceText = readFileSync(join(root, sourcePath), 'utf8'),
  source = parseAnimationSource(sourceText);
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const sourceHash = hash(sourceText),
  skin = source.skins[0];
const manifest = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
);
const mesh = manifest.assets.find(
  (a: { id: string }) => a.id === skin.meshResourceId,
);
assert(mesh);
const machine: AnimationMachine = {
  schemaVersion: '1.0.0',
  id: 'machine:mesh-test',
  entryStateId: 'state:offset',
  parameters: [{ id: 'switch', default: false }],
  states: [
    { id: 'state:offset', clipId: source.clips[0].id, loop: true },
    { id: 'state:target', clipId: source.clips[0].id, loop: true },
  ],
  transitions: [
    {
      id: 'transition:switch',
      from: 'state:offset',
      to: 'state:target',
      priority: 0,
      durationTicks: 30,
      conditions: [{ parameterId: 'switch', operator: 'eq', value: true }],
    },
  ],
};
const machinePath = 'animations/machines/mesh-test.machine.json',
  machineText = JSON.stringify(machine),
  machineHash = hash(machineText);
mkdirSync(join(root, 'animations/machines'), { recursive: true });
writeFileSync(join(root, machinePath), machineText);
let state = createAnimationMachineState(
  machine,
  source,
  'animation-instance:mesh-test',
  60,
);
state.playback.positionTick = 30;
const cases = [];
for (let tick = 1; tick <= 31; tick++) {
  state = stepAnimationMachine(
    machine,
    state,
    tick,
    tick === 1 ? { switch: true } : {},
  );
  if ([1, 8, 16, 24, 31].includes(tick))
    cases.push({
      checkpoint: { sourceHash, machineHash, state },
      palette: Object.fromEntries(
        sampleAnimationMachineSkin(source, state, skin.id),
      ),
    });
}
const fixture = join(evidence, 'fixture.json');
writeFileSync(
  fixture,
  JSON.stringify({
    root,
    sourcePath,
    sourceHash,
    machinePath,
    machineHash,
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
    'animation_machine_resource::tests::binds_published_machine_mesh',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_MACHINE_MESH_FIXTURE: fixture },
  },
);
writeFileSync(join(evidence, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  'PASS native published machine mesh binding and five cross-language palettes: ' +
    evidence,
);

const descriptorPath =
  'models/imports/' +
  String(
    readdirSync(join(root, 'models/imports'), { recursive: true }).find((p) =>
      String(p).endsWith('animation.import.json'),
    ),
  ).replaceAll('\\', '/');
const checkpoint = cases[2].checkpoint;
const binding = {
  schemaVersion: '1.1.0' as const,
  sourcePath,
  descriptorPath,
  skinId: skin.id,
  state: checkpoint.state.playback,
  machine: { path: machinePath, checkpoint },
};
assert.deepEqual(parseAnimationSceneBinding(binding), binding);
const loaded = loadProjectAnimationBinding(
  root,
  binding,
  mesh.id,
  resolve('target/debug/ai-game-player.exe'),
);
const mixed = loaded.sample(checkpoint.state.tick);
const plain = loadProjectAnimationBinding(
  root,
  {
    schemaVersion: '1.0.0',
    sourcePath,
    descriptorPath,
    skinId: skin.id,
    state: checkpoint.state.playback,
  },
  mesh.id,
  resolve('target/debug/ai-game-player.exe'),
).sample(checkpoint.state.tick);
assert.notDeepEqual(
  mixed.skin.paletteBytes,
  plain.skin.paletteBytes,
  'Machine must not silently sample the target clip alone',
);
assert(
  loaded.guards.some((g) => g.path === machinePath && g.sha256 === machineHash),
);
assert.throws(() => loaded.sample(checkpoint.state.tick + 1));
assert.throws(() =>
  controlAnimationSceneBinding(
    binding,
    {
      animationId: source.animationId,
      ticksPerSecond: 60,
      clipIds: source.clips.map((c) => c.id),
    },
    checkpoint.state.tick,
    { kind: 'pause' },
  ),
);
const mismatched = structuredClone(binding);
mismatched.state = { ...mismatched.state, positionTick: 123 };
assert.throws(() => parseAnimationSceneBinding(mismatched));
writeFileSync(join(root, machinePath), machineText + '\n');
assert.throws(() => loaded.assertCurrent());
assert.throws(() => loadProjectAnimationBinding(root, binding, mesh.id));
writeFileSync(join(root, machinePath), machineText);
loaded.assertCurrent();
console.log(
  'PASS 1.1 host machine binding, distinct mixed palette, control rejection and stale resource receipt',
);
