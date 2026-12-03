import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import type { queryAnimationEvents } from '../studio/animation/animation-events-command.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p49-events-mcp-'));
const { root } = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Events query',
  preset: 'empty-3d',
  initializeGit: false,
});
mkdirSync(join(root, 'animations/events'), { recursive: true });
const source = fixture.source;
const playback = structuredClone(
  fixture.cases[0].stack.trees[0].nodes.find(
    (n: { kind: string }) => n.kind === 'clip',
  ).playback,
);
playback.loop = true;
const duration = source.clips.find(
  (c: { id: string }) => c.id === playback.clipId,
).durationTicks;
const definition = {
  schemaVersion: '1.0.0',
  id: 'animation-event-set:steps',
  markers: [
    {
      id: 'animation-event:step',
      clipId: playback.clipId,
      tick: duration / 2,
      payload: { sound: 'step' },
    },
  ],
};
const path = 'animations/test.animation.json',
  eventPath = 'animations/events/test.events.json';
const sourceText = JSON.stringify(source),
  eventText = JSON.stringify(definition);
writeFileSync(join(root, path), sourceText);
writeFileSync(join(root, eventPath), eventText);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const args = {
  path,
  eventPath,
  expectedSourceHash: hash(sourceText),
  expectedEventHash: hash(eventText),
  playback,
  fromTick: 0,
  toTick: 180,
};
const read = (p: string) => {
  const source = readFileSync(join(root, p), 'utf8');
  return { path: p, source, hash: hash(source) };
};
const direct = animationQueries.execute('animation.events.query', args, {
  read: read,
});
const remote = callImportMcp<ReturnType<typeof queryAnimationEvents>>(
  root,
  'animation.events.query',
  args,
);
assert.deepEqual(remote, direct);
assert(remote.events.length > 1);
const first = callImportMcp<typeof remote>(root, 'animation.events.query', {
  ...args,
  toTick: 60,
});
const second = callImportMcp<typeof remote>(root, 'animation.events.query', {
  ...args,
  fromTick: 60,
});
assert.deepEqual(remote.events, [...first.events, ...second.events]);
for (const invalid of [
  { ...args, expectedSourceHash: '0'.repeat(64) },
  { ...args, expectedEventHash: '0'.repeat(64) },
  { ...args, eventPath: '../events.json' },
  { ...args, fromTick: 200 },
  { ...args, fromTick: 0.5 },
  { ...args, extra: true },
])
  callImportMcp(root, 'animation.events.query', invalid, { expectError: true });
writeFileSync(
  join(root, eventPath),
  JSON.stringify({
    ...definition,
    markers: [{ ...definition.markers[0], clipId: 'clip:missing' }],
  }),
);
const changed = readFileSync(join(root, eventPath), 'utf8');
callImportMcp(
  root,
  'animation.events.query',
  { ...args, expectedEventHash: hash(changed) },
  { expectError: true },
);
writeFileSync(join(root, eventPath), eventText);
assert.equal(readFileSync(join(root, path), 'utf8'), sourceText);
assert.equal(readFileSync(join(root, eventPath), 'utf8'), eventText);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', remote }, null, 2),
);
console.log(
  'PASS actual MCP event query parity, interval splitting, revision/path/schema/reference guards and read-only files: ' +
    evidence,
);

const edited = structuredClone(definition);
edited.markers[0].payload.sound = 'updated-step';
type Proposal = { id: string; proposalHash: string };
type Preview = {
  operations: { command: string; input: Record<string, unknown> }[];
};
const previewArgs = {
  path,
  expectedSourceHash: args.expectedSourceHash,
  eventPath,
  expectedEventHash: args.expectedEventHash,
  events: edited,
};
const preview = callImportMcp<Preview>(
  root,
  'animation.events.preview',
  previewArgs,
);
assert.equal(readFileSync(join(root, eventPath), 'utf8'), eventText);
const propose = () =>
  callImportMcp<Proposal>(root, 'change.propose', {
    summary: 'Edit animation event',
    operations: preview.operations,
  });
for (const target of [path, eventPath]) {
  const proposal = propose(),
    original = readFileSync(join(root, target), 'utf8');
  writeFileSync(join(root, target), original + '\n');
  callImportMcp(root, 'change.apply', proposal, { expectError: true });
  assert.equal(
    readFileSync(join(root, eventPath), 'utf8'),
    target === eventPath ? eventText + '\n' : eventText,
  );
  writeFileSync(join(root, target), original);
}
const fresh = propose();
callImportMcp(root, 'change.apply', fresh);
assert.deepEqual(
  JSON.parse(readFileSync(join(root, eventPath), 'utf8')),
  edited,
);
const undo = (p: Proposal) => {
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: p.id,
    expectedProposalHash: p.proposalHash,
    summary: 'Restore event resource',
  });
  callImportMcp(root, 'change.apply', inverse);
};
undo(fresh);
assert.equal(readFileSync(join(root, eventPath), 'utf8'), eventText);
const newPath = 'animations/events/created.events.json';
const creationPreview = callImportMcp<Preview>(
  root,
  'animation.events.preview',
  { ...previewArgs, eventPath: newPath, expectedEventHash: null },
);
const creation = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Create event resource',
  operations: creationPreview.operations,
});
callImportMcp(root, 'change.apply', creation);
assert.deepEqual(JSON.parse(readFileSync(join(root, newPath), 'utf8')), edited);
undo(creation);
assert.throws(() => readFileSync(join(root, newPath)));
writeFileSync(
  join(evidence, 'transactions.json'),
  JSON.stringify({ status: 'PASS', fresh, creation }, null, 2),
);
console.log(
  'PASS events preview, native apply, source/event stale rejection, exact rollback and create/remove: ' +
    evidence,
);

const nativePath = join(evidence, 'native-project.json');
writeFileSync(nativePath, JSON.stringify({ root, args, remote }));
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_event_resource::tests::saved_project_matches_mcp',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_EVENT_PROJECT_FIXTURE: nativePath },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native saved event resources vs MCP, reload, path/hash/byte guards: ' +
    evidence,
);
