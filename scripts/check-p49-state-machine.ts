import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { createHash } from 'node:crypto';
import { parseAnimationMachineState } from '../studio/animation/animation-machine-state-parser.ts';
import { parseAnimationMachine } from '../studio/animation/animation-machine-parser.ts';
import { AnimationSourceError } from '../studio/contracts/animation-source.ts';
import assert from 'node:assert/strict';
import { createAnimationMachineState, stepAnimationMachine, sampleAnimationMachine, validateAnimationMachine, type AnimationMachine } from '../studio/animation/animation-state-machine.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
const source: AnimationSource = {
  schemaVersion: '1.0.0',
  animationId: 'animation:machine',
  ticksPerSecond: 60,
  nodes: [
    {
      id: 'node:root',
      parentId: null,
      pose: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
  skeletons: [],
  skins: [],
  clips: [0, 10, 20].map((x, i) => ({
    id: 'clip:' + i,
    durationTicks: 60,
    tracks: [
      {
        id: 'track:' + i,
        target: { kind: 'node', id: 'node:root' },
        path: 'translation',
        interpolation: 'STEP',
        keys: [{ id: 'key:' + i, tick: 0, value: [x, 0, 0] }],
      },
    ],
  })),
};
const machine: AnimationMachine = {
  schemaVersion: '1.0.0',
  id: 'machine:motion',
  entryStateId: 'state:idle',
  parameters: [
    { id: 'speed', default: 0 },
    { id: 'enabled', default: true },
  ],
  states: [
    { id: 'state:idle', clipId: 'clip:0', loop: true },
    { id: 'state:walk', clipId: 'clip:1', loop: true },
    { id: 'state:run', clipId: 'clip:2', loop: true },
  ],
  transitions: [
    {
      id: 'transition:b',
      from: 'state:idle',
      to: 'state:run',
      priority: 1,
      durationTicks: 4,
      conditions: [{ parameterId: 'speed', operator: 'gt', value: 0 }],
    },
    {
      id: 'transition:a',
      from: 'state:idle',
      to: 'state:walk',
      priority: 1,
      durationTicks: 4,
      conditions: [
        { parameterId: 'speed', operator: 'gt', value: 0 },
        { parameterId: 'enabled', operator: 'eq', value: true },
      ],
    },
    {
      id: 'transition:stop',
      from: 'state:walk',
      to: 'state:idle',
      priority: 0,
      durationTicks: 4,
      conditions: [{ parameterId: 'speed', operator: 'eq', value: 0 }],
    },
  ],
};
const original = JSON.stringify({ source, machine });
let state = createAnimationMachineState(
  machine,
  source,
  'animation-instance:machine',
  60,
);
const initial = structuredClone(state);
const history: (typeof state)[] = [];
for (let tick = 1; tick <= 10; tick++) {
  state = stepAnimationMachine(
    machine,
    state,
    tick,
    tick === 1 ? { speed: 1 } : tick === 6 ? { speed: 0 } : {},
  );
  history.push(structuredClone(state));
  const x = sampleAnimationMachine(source, state)[0].pose.translation[0];
  const expected =
    tick <= 5 ? (tick - 1) * 2.5 : Math.max(0, 10 - (tick - 6) * 2.5);
  assert.equal(x, expected);
}
assert.equal(
  history[0].stateId,
  'state:walk',
  'Equal priority must use semantic ID',
);
assert.equal(history[2].transition!.blend.startTick, 1);
assert.equal(history[4].transition, null);
let restored = JSON.parse(JSON.stringify(history[2]));
for (let tick = 4; tick <= 10; tick++)
  restored = stepAnimationMachine(
    machine,
    restored,
    tick,
    tick === 6 ? { speed: 0 } : {},
  );
assert.deepEqual(restored, state);
assert.deepEqual(
  initial,
  createAnimationMachineState(
    machine,
    source,
    'animation-instance:machine',
    60,
  ),
);
const reverse = { ...machine, transitions: [...machine.transitions].reverse() };
assert.deepEqual(
  stepAnimationMachine(reverse, initial, 1, { speed: 1 }),
  history[0],
);
const priority = structuredClone(machine);
priority.transitions[0].priority = 2;
assert.equal(
  stepAnimationMachine(priority, initial, 1, { speed: 1 }).stateId,
  'state:run',
);
const instant = structuredClone(machine);
instant.transitions[1].durationTicks = 0;
const cut = stepAnimationMachine(instant, initial, 1, { speed: 1 });
assert.equal(cut.transition, null);
assert.equal(sampleAnimationMachine(source, cut)[0].pose.translation[0], 10);
const invalidParameters: Record<string, number | boolean>[] = [
  { missing: 1 },
  { speed: true },
  { speed: NaN },
];
for (const parameters of invalidParameters)
  assert.throws(() => stepAnimationMachine(machine, initial, 1, parameters));
assert.throws(() => stepAnimationMachine(machine, initial, 2));
const invalid = structuredClone(machine);
invalid.transitions[0].to = 'state:missing';
assert.throws(() => validateAnimationMachine(invalid, source));
assert.equal(JSON.stringify({ source, machine }), original);
console.log(
  'PASS P49 fixed-tick machine: analytic two-way fades, typed parameters, semantic priority, zero duration, in-flight save restore, ordering invariance and invalid input',
);

assert.deepEqual(
  parseAnimationMachine(JSON.stringify(machine), source),
  machine,
);
const invalidMachine = (
  mutate: (v: AnimationMachine & { unexpected?: boolean }) => void,
  path: string,
) => {
  const value = structuredClone(machine);
  mutate(value);
  assert.throws(
    () => parseAnimationMachine(JSON.stringify(value), source),
    (error: unknown) =>
      error instanceof AnimationSourceError &&
      error.diagnostics.some((d) => d.path === path),
  );
};
invalidMachine((v) => {
  v.unexpected = true;
}, '/unexpected');
invalidMachine((v) => {
  v.states[0].clipId = 'clip:missing';
}, '/states/0/clipId');
invalidMachine((v) => {
  v.transitions[0].to = 'state:missing';
}, '/transitions/0/to');
invalidMachine((v) => {
  v.parameters.push(v.parameters[0]);
}, '/parameters/2/id');
invalidMachine((v) => {
  v.transitions[0].conditions[0].value = true;
}, '/transitions/0/conditions/0/value');
invalidMachine((v) => {
  v.transitions[0].conditions[0].parameterId = 'missing';
}, '/transitions/0/conditions/0/parameterId');
invalidMachine((v) => {
  v.transitions[0].durationTicks = -1;
}, '/transitions/0/durationTicks');
invalidMachine((v) => {
  v.transitions[1].conditions[1].operator = 'gt';
}, '/transitions/1/conditions/1/operator');
assert.throws(() => parseAnimationMachine('{', source), AnimationSourceError);
assert.throws(
  () => parseAnimationMachine(' '.repeat(2 * 1024 * 1024 + 1), source),
  AnimationSourceError,
);
console.log(
  'PASS P49 external machine schema, semantic references, typed conditions, field diagnostics and document budget',
);

for (const saved of [initial, ...history])
  assert.deepEqual(
    parseAnimationMachineState(JSON.stringify(saved), machine, source),
    saved,
  );
const invalidState = (mutate: (v: typeof state) => void, path: string) => {
  const value: typeof state = JSON.parse(JSON.stringify(history[2]));
  mutate(value);
  assert.throws(
    () => parseAnimationMachineState(JSON.stringify(value), machine, source),
    (e: unknown) =>
      e instanceof AnimationSourceError &&
      e.diagnostics.some((d) => d.path === path),
  );
};
invalidState((v) => {
  v.machineId = 'machine:missing';
}, '/machineId');
invalidState((v) => {
  v.stateId = 'state:missing';
}, '/stateId');
invalidState((v) => {
  delete v.parameters.speed;
}, '/parameters/speed');
invalidState((v) => {
  v.parameters.speed = true;
}, '/parameters/speed');
invalidState((v) => {
  v.playback.instanceId = 'animation-instance:other';
}, '/playback/instanceId');
invalidState((v) => {
  v.transition!.blend.durationTicks = 9;
}, '/transition');
invalidState((v) => {
  v.transition!.blend.startTick = 9;
}, '/transition/blend');
invalidState((v) => {
  v.transition!.blend.from.clipId = 'clip:2';
}, '/transition/blend/from');
invalidState((v) => {
  v.transition!.blend.to.positionTick = 1;
}, '/transition/blend');
invalidState((v) => {
  v.transition!.blend.to.speed.numerator = 2;
}, '/transition/blend/to');
invalidState((v) => {
  v.transition!.blend.from.simulationTicksPerSecond = 30;
}, '/transition/blend/from/simulationTicksPerSecond');
invalidState((v) => {
  v.tick = 5;
}, '/transition/blend');
const checkpoint = parseAnimationMachineState(
  JSON.stringify(history[2]),
  machine,
  source,
);
assert.deepEqual(stepAnimationMachine(machine, checkpoint, 4), history[3]);
console.log(
  'PASS P49 restore validation: complete history, active-fade continuation and twelve corrupted-state diagnostics',
);

const textSource = JSON.stringify(source),
  textMachine = JSON.stringify(machine);
const digest = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const files = [
  {
    path: 'animations/motion.animation.json',
    source: textSource,
    hash: digest(textSource),
  },
  {
    path: 'animations/machines/motion.machine.json',
    source: textMachine,
    hash: digest(textMachine),
  },
];
const read = (path: string) => files.find((f) => f.path === path) ?? null;
const commandArgs = {
  path: files[0].path,
  expectedSourceHash: files[0].hash,
  machinePath: files[1].path,
  expectedMachineHash: files[1].hash,
  simulationTick: 0,
  simulationTicksPerSecond: 60,
  instanceId: initial.instanceId,
  checkpoint: null,
};
const first = animationQueries.execute(
  'animation.machine.sample',
  commandArgs,
  { read: read },
) as {
  checkpoint: { sourceHash: string; machineHash: string; state: typeof state };
};
assert.deepEqual(first.checkpoint.state, initial);
const second = animationQueries.execute(
  'animation.machine.sample',
  {
    ...commandArgs,
    simulationTick: 1,
    checkpoint: first.checkpoint,
    parameters: { speed: 1 },
  },
  { read: read },
) as typeof first;
assert.deepEqual(second.checkpoint.state, history[0]);
assert.throws(() =>
  animationQueries.execute(
    'animation.machine.sample',
    { ...commandArgs, expectedMachineHash: '0'.repeat(64) },
    { read: read },
  ),
);
assert.throws(() =>
  animationQueries.execute(
    'animation.machine.sample',
    {
      ...commandArgs,
      machinePath: 'animations/machines/../motion.machine.json',
    },
    { read: read },
  ),
);
const changed = {
  ...machine,
  transitions: machine.transitions.map((t) => ({
    ...t,
    priority: t.priority + 1,
  })),
};
files[1].source = JSON.stringify(changed);
files[1].hash = digest(files[1].source);
assert.throws(() =>
  animationQueries.execute(
    'animation.machine.sample',
    {
      ...commandArgs,
      expectedMachineHash: files[1].hash,
      checkpoint: second.checkpoint,
      simulationTick: 2,
    },
    { read: read },
  ),
);
console.log(
  'PASS shared machine command: initialize, parameter step, revision-bound checkpoint and traversal rejection',
);

const evidence = mkdtempSync(resolve('artifacts/p49-machine-mcp-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Machine MCP',
  preset: 'empty-3d',
  initializeGit: false,
});
manager.closeProject();
mkdirSync(join(project.root, 'animations/machines'), { recursive: true });
writeFileSync(join(project.root, files[0].path), textSource);
writeFileSync(join(project.root, files[1].path), textMachine);
const mcpFirst = callImportMcp<typeof first>(
  project.root,
  'animation.machine.sample',
  commandArgs,
);
assert.deepEqual(mcpFirst, first);
const mcpSecond = callImportMcp<typeof first>(
  project.root,
  'animation.machine.sample',
  {
    ...commandArgs,
    simulationTick: 1,
    checkpoint: mcpFirst.checkpoint,
    parameters: { speed: 1 },
  },
);
assert.deepEqual(mcpSecond, second);
callImportMcp(
  project.root,
  'animation.machine.sample',
  { ...commandArgs, expectedSourceHash: '0'.repeat(64) },
  { expectError: true },
);
assert.equal(
  readFileSync(join(project.root, files[0].path), 'utf8'),
  textSource,
);
assert.equal(
  readFileSync(join(project.root, files[1].path), 'utf8'),
  textMachine,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      first: mcpFirst,
      second: mcpSecond,
      noSourceWrites: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS real machine MCP sampling and stale-source rejection: ' + evidence,
);

const previewArgs = {
  path: commandArgs.path,
  expectedSourceHash: commandArgs.expectedSourceHash,
  machinePath: commandArgs.machinePath,
  expectedMachineHash: commandArgs.expectedMachineHash,
  machine: changed,
};
const preview = callImportMcp<{
  operations: { command: string; input: Record<string, unknown> }[];
}>(project.root, 'animation.machine.preview', previewArgs);
assert.equal(
  readFileSync(join(project.root, files[1].path), 'utf8'),
  textMachine,
);
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath,
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath,
  registry,
});
const proposal = await changes.propose({
  summary: 'Update machine transition priority',
  operations: preview.operations,
});
assert.equal(
  readFileSync(join(project.root, files[1].path), 'utf8'),
  textMachine,
);
assert.throws(() => changes.apply(proposal.id));
writeFileSync(join(project.root, files[0].path), textSource + '\n');
assert.throws(() =>
  changes.applyFromCodexToolCall(proposal.id, proposal.proposalHash),
);
assert.equal(
  readFileSync(join(project.root, files[1].path), 'utf8'),
  textMachine,
);
writeFileSync(join(project.root, files[0].path), textSource);
const fresh = await changes.propose({
  summary: 'Apply verified machine update',
  operations: preview.operations,
});
changes.applyFromCodexToolCall(fresh.id, fresh.proposalHash);
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, files[1].path), 'utf8')),
  changed,
);
changes.rollback(fresh.id);
assert.equal(
  readFileSync(join(project.root, files[1].path), 'utf8'),
  textMachine,
);
const newPath = 'animations/machines/new.machine.json';
const createPreview = callImportMcp<{
  operations: { command: string; input: Record<string, unknown> }[];
}>(project.root, 'animation.machine.preview', {
  ...previewArgs,
  machinePath: newPath,
  expectedMachineHash: null,
});
assert(!existsSync(join(project.root, newPath)));
const createProposal = await changes.propose({
  summary: 'Create machine definition',
  operations: createPreview.operations,
});
changes.applyFromCodexToolCall(createProposal.id, createProposal.proposalHash);
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, newPath), 'utf8')),
  changed,
);
changes.rollback(createProposal.id);
assert(!existsSync(join(project.root, newPath)));
registry.dispose();
console.log(
  'PASS machine preview/native approval/source conflict/apply/rollback: ' +
    evidence,
);

const nativeHistory = join(evidence, 'native-history.json');
writeFileSync(
  nativeHistory,
  JSON.stringify({
    machine,
    source,
    initial,
    steps: history.map((expected, i) => ({
      tick: i + 1,
      updates: i === 0 ? { speed: 1 } : i === 5 ? { speed: 0 } : {},
      expected,
    })),
  }),
);
const nativeRun = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_machine::tests::matches_typescript_machine_history',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_MACHINE_HISTORY: nativeHistory },
  },
);
writeFileSync(
  join(evidence, 'native-history.log'),
  nativeRun.stdout + nativeRun.stderr,
);
assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
console.log(
  'PASS native machine history, per-tick restore and invalid updates: ' +
    evidence,
);
