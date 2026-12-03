import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { loadProjectAnimationBinding } from '../studio/animation/animation-project-runtime.ts';
type Proposal = { id: string; proposalHash: string };
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-retarget-scene-')),
  root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const manifest = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const scenePath = manifest.entry.scene,
  before = readFileSync(join(root, scenePath), 'utf8'),
  scene = JSON.parse(before);
const owner = scene.objects.find(
  (o: { components: { data: { animation?: unknown } }[] }) =>
    o.components.some((c) => c.data.animation),
);
const component = owner.components.find(
  (c: { data: { animation?: unknown } }) => c.data.animation,
);
const address = {
  scene: scenePath,
  objectId: owner.id,
  componentId: component.id,
};
const propose = (command: string, input: object) =>
  callImportMcp<Proposal>(root, 'change.propose', {
    summary: 'Retarget scene binding test',
    operations: [{ command, input }],
  });
const bind = propose('scene.mesh.animation', {
  ...address,
  animation: base.binding,
});
assert.equal(readFileSync(join(root, scenePath), 'utf8'), before);
callImportMcp(root, 'change.apply', bind);
const afterBind = readFileSync(join(root, scenePath), 'utf8');
const readBinding = () =>
  JSON.parse(readFileSync(join(root, scenePath), 'utf8'))
    .objects.find((o: { id: string }) => o.id === owner.id)
    .components.find((c: { id: string }) => c.id === component.id).data
    .animation;
assert.deepEqual(readBinding(), base.binding);
const control = propose('scene.animation.control', {
  ...address,
  tick: 15,
  control: { kind: 'pause' },
});
assert.equal(readFileSync(join(root, scenePath), 'utf8'), afterBind);
callImportMcp(root, 'change.apply', control);
const paused = readBinding();
assert.equal(paused.state.playing, false);
assert.equal(paused.state.anchorTick, 15);
assert(paused.state.positionTick > 0);
const loaded = loadProjectAnimationBinding(root, paused, base.mesh);
assert.deepEqual(loaded.sample(15), loaded.sample(30));
assert.deepEqual(
  loadProjectAnimationBinding(
    root,
    JSON.parse(JSON.stringify(readBinding())),
    base.mesh,
  ).sample(30),
  loaded.sample(30),
);
const failure = callImportMcp(
  root,
  'change.propose',
  {
    summary: 'Reject outdated retarget mapping',
    operations: [
      {
        command: 'scene.mesh.animation',
        input: {
          ...address,
          animation: {
            ...base.binding,
            retarget: { ...base.binding.retarget, profileHash: '0'.repeat(64) },
          },
        },
      },
    ],
  },
  { expectError: true },
);
assert.match(JSON.stringify(failure), /STALE/);
const rollback = (proposal: Proposal) => {
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo retarget scene change',
  });
  callImportMcp(root, 'change.apply', inverse);
  return inverse;
};
const undoControl = rollback(control);
assert.equal(readFileSync(join(root, scenePath), 'utf8'), afterBind);
const undoBind = rollback(bind);
assert.equal(readFileSync(join(root, scenePath), 'utf8'), before);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'passed',
      root,
      scenePath,
      bind,
      control,
      paused,
      undoControl,
      undoBind,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  'PASS real MCP retarget scene bind/control/reload, stale rejection and exact rollback: ' +
    evidence,
);
