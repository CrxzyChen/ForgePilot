import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { createAnimationMachineState, stepAnimationMachine, sampleAnimationMachineSkin } from '../studio/animation/animation-state-machine.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const ui = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.equal(ui.status, 'PASS');
const evidence = mkdtempSync(resolve('artifacts/p50-machine-edited-native-'));
const root = join(evidence, 'project');
cpSync(resolve(process.argv[4]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const source = parseAnimationSource(read(base.sourcePath));
const sourceHash = hash(read(base.sourcePath));
const machinePath = 'animations/machines/editor.machine.json';
const before = read(machinePath);
const preview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.machine.preview',
  {
    path: base.sourcePath,
    expectedSourceHash: sourceHash,
    machinePath,
    expectedMachineHash: hash(before),
    machine: ui.edited,
  },
);
assert.equal(read(machinePath), before);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Verify Studio edited machine on native runtime',
    operations: preview.operations,
  },
);
callImportMcp(root, 'change.apply', proposal);
const machine = JSON.parse(read(machinePath));
assert.deepEqual(machine, ui.edited);
const machineHash = hash(read(machinePath));
const skin = source.skins.find((s) => s.id === base.binding.skinId)!;
const mesh = JSON.parse(read('assets/asset-manifest.json')).assets.find(
  (a: { id: string }) => a.id === skin.meshResourceId,
);
let state = createAnimationMachineState(
  machine,
  source,
  'animation-instance:edited-machine',
  60,
);
state = stepAnimationMachine(machine, state, 1, { active: 0.5 });
assert.equal(state.stateId, 'state:idle');
assert.equal(state.transition, null);
const cases = [];
for (let tick = 2; tick <= 12; tick++) {
  const previous = structuredClone(state);
  state = stepAnimationMachine(
    machine,
    state,
    tick,
    tick === 2 ? { active: 0.75 } : {},
  );
  if (tick === 2 || tick === 6 || tick === 10) assert(state.transition);
  if (tick === 11) assert.equal(state.transition, null);
  if ([2, 6, 10, 11, 12].includes(tick))
    cases.push({
      previousCheckpoint: { sourceHash, machineHash, state: previous },
      parameters: tick === 2 ? { active: 0.75 } : {},
      checkpoint: { sourceHash, machineHash, state: structuredClone(state) },
      palette: Object.fromEntries(
        sampleAnimationMachineSkin(source, state, skin.id),
      ),
    });
}
assert.equal(state.stateId, 'state:active');
assert.notDeepEqual(cases[0].palette, cases[2].palette);
const fixture = join(evidence, 'fixture.json');
writeFileSync(
  fixture,
  JSON.stringify({
    root,
    sourcePath: base.sourcePath,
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
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      uiEvidence: resolve(process.argv[3]),
      proposal,
      cases: cases.length,
      threshold: 0.5,
      durationTicks: 9,
    },
    null,
    2,
  ),
);
console.log(
  'PASS Studio edited machine condition, transition and native mesh palettes: ' +
    evidence,
);
