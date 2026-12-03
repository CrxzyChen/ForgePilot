import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { editAnimationMachine, type AnimationMachineEdit } from '../studio/animation/animation-machine-edit.ts';
import { createAnimationMachineState, stepAnimationMachine, type AnimationMachine } from '../studio/animation/animation-state-machine.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p50-machine-edit-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: evidence,
  name: 'Fractional animation time',
});
manager.closeProject();
const source = JSON.parse(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
source.skins = [];
const parsed = parseAnimationSource(JSON.stringify(source));
const machine: AnimationMachine = {
  schemaVersion: '1.0.0',
  id: 'machine:edit-test',
  entryStateId: 'state:idle',
  parameters: [],
  states: [{ id: 'state:idle', clipId: parsed.clips[0].id, loop: true }],
  transitions: [],
};
const edits: AnimationMachineEdit[] = [
  { kind: 'parameter.upsert', parameter: { id: 'enabled', default: false } },
  {
    kind: 'state.upsert',
    state: { id: 'state:active', clipId: parsed.clips[0].id, loop: false },
  },
  {
    kind: 'transition.upsert',
    transition: {
      id: 'transition:activate',
      from: 'state:idle',
      to: 'state:active',
      priority: 1,
      durationTicks: 3,
      conditions: [{ parameterId: 'enabled', operator: 'eq', value: true }],
    },
  },
];
const edited = editAnimationMachine(machine, parsed, edits);
assert.equal(machine.states.length, 1);
assert.throws(() =>
  editAnimationMachine(edited, parsed, [
    { kind: 'state.remove', id: 'state:active' },
  ]),
);
assert.throws(() =>
  editAnimationMachine(edited, parsed, [
    { kind: 'parameter.remove', id: 'enabled' },
  ]),
);
assert.throws(() =>
  editAnimationMachine(edited, parsed, [
    { kind: 'transition.remove', id: 'transition:absent' },
  ]),
);
assert.throws(() =>
  editAnimationMachine(edited, parsed, [
    { kind: 'entry.set', stateId: 'state:missing' },
  ]),
);
const removed = editAnimationMachine(edited, parsed, [
  { kind: 'state.remove', id: 'state:idle' },
  { kind: 'transition.remove', id: 'transition:activate' },
  { kind: 'parameter.remove', id: 'enabled' },
  { kind: 'entry.set', stateId: 'state:active' },
]);
assert.equal(removed.states.length, 1);
assert.equal(removed.transitions.length, 0);
let state = createAnimationMachineState(
  edited,
  parsed,
  'animation-instance:edit',
  60,
);
state = stepAnimationMachine(edited, state, 1, { enabled: true });
assert(state.transition);
for (let tick = 2; tick <= 4; tick++)
  state = stepAnimationMachine(edited, state, tick);
assert.equal(state.stateId, 'state:active');
assert.equal(state.transition, null);
const path = 'animations/machine-source.animation.json',
  machinePath = 'animations/machines/edit.machine.json';
mkdirSync(join(project.root, 'animations/machines'), { recursive: true });
const content = JSON.stringify(parsed),
  prior = JSON.stringify(machine),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
writeFileSync(join(project.root, path), content);
writeFileSync(join(project.root, machinePath), prior);
const args = {
  path,
  expectedSourceHash: hash(content),
  machinePath,
  expectedMachineHash: hash(prior),
  edits,
};
const preview = callImportMcp<{ operations: unknown[] }>(
  project.root,
  'animation.machine.edit_preview',
  args,
);
assert.equal(readFileSync(join(project.root, machinePath), 'utf8'), prior);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose',
  { summary: 'Edit states and transitions', operations: preview.operations },
);
callImportMcp(project.root, 'change.apply', proposal);
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, machinePath), 'utf8')),
  edited,
);
const inverse = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo graph edit',
  },
);
callImportMcp(project.root, 'change.apply', inverse);
assert.equal(readFileSync(join(project.root, machinePath), 'utf8'), prior);
const redo = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose_rollback',
  {
    id: inverse.id,
    expectedProposalHash: inverse.proposalHash,
    summary: 'Redo graph edit with conflict guard',
  },
);
assert.equal(readFileSync(join(project.root, machinePath), 'utf8'), prior);
const externalText = prior + '\n';
const external = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose',
  {
    summary: 'Independent edit after redo preview',
    operations: [
      {
        command: 'project.file.write',
        input: {
          path: machinePath,
          baseHash: hash(prior),
          content: externalText,
        },
      },
    ],
  },
);
callImportMcp(project.root, 'change.apply', external);
assert.throws(() => callImportMcp(project.root, 'change.apply', redo));
assert.equal(
  readFileSync(join(project.root, machinePath), 'utf8'),
  externalText,
  'Stale redo must preserve intervening edit',
);
assert.throws(() =>
  callImportMcp(project.root, 'change.propose_rollback', {
    id: inverse.id,
    expectedProposalHash: inverse.proposalHash,
    summary: 'Reject stale inverse before approval',
  }),
);
const restoreExternal = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose_rollback',
  {
    id: external.id,
    expectedProposalHash: external.proposalHash,
    summary: 'Restore independent edit',
  },
);
callImportMcp(project.root, 'change.apply', restoreExternal);
assert.equal(readFileSync(join(project.root, machinePath), 'utf8'), prior);
const read = (p: string) =>
  p === path
    ? { path, source: content, hash: hash(content) }
    : { path: machinePath, source: prior, hash: hash(prior) };
assert.throws(() =>
  animationQueries.execute(
    'animation.machine.edit_preview',
    { ...args, expectedMachineHash: '0'.repeat(64) },
    { read: read },
  ),
);
assert.throws(() =>
  animationQueries.execute(
    'animation.machine.edit_preview',
    { ...args, edits: [{ kind: 'state.remove', index: 0 }] },
    { read: read },
  ),
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      edited,
      state,
      preview,
      applyRollback: true,
      redoConflictPreserved: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS semantic machine edit, dangling reference rejection, runtime transition, MCP apply/rollback: ' +
    evidence,
);
