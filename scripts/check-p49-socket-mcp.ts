import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { parseAnimationSocketSet } from '../studio/animation/animation-socket-parser.ts';
import { AnimationSourceError } from '../studio/contracts/animation-source.ts';
import { animationIdentity, transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { source } = fixture;
const evidence = mkdtempSync(resolve('artifacts/p49-socket-mcp-'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Socket test',
  preset: 'empty-3d',
  initializeGit: false,
});
mkdirSync(join(project.root, 'animations/sockets'), { recursive: true });
const offset = animationIdentity();
offset[12] = 1;
const definition = {
  schemaVersion: '1.0.0',
  id: 'socket-set:mechanical',
  sockets: [
    {
      id: 'socket:tool',
      skeletonId: 'skeleton:body',
      boneId: 'bone:arm',
      offset,
    },
  ],
};
const path = 'animations/test.animation.json',
  socketPath = 'animations/sockets/test.sockets.json';
const sourceText = JSON.stringify(source),
  socketText = JSON.stringify(definition);
writeFileSync(join(project.root, path), sourceText);
writeFileSync(join(project.root, socketPath), socketText);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const playback = structuredClone(
  fixture.cases[0].stack.trees[0].nodes.find(
    (n: { kind: string }) => n.kind === 'clip',
  ).playback,
);
playback.loop = false;
const args = {
  path,
  expectedSourceHash: hash(sourceText),
  socketPath,
  expectedSocketHash: hash(socketText),
  simulationTick: 30,
  playback,
};
const read = (p: string) => {
  const source = readFileSync(join(project.root, p), 'utf8');
  return { path: p, source, hash: hash(source) };
};
const direct = animationQueries.execute('animation.sockets.sample', args, {
  read: read,
});
const remote = callImportMcp<{
  sockets: { matrix: typeof offset }[];
  space: string;
}>(project.root, 'animation.sockets.sample', args);
assert.deepEqual(remote, direct);
assert.equal(remote.space, 'skeleton');
assert.deepEqual(
  transformAnimationPoint(remote.sockets[0].matrix, [0, 0, 0]),
  [4, 1, 0],
);
for (const changed of [
  { ...args, expectedSourceHash: '0'.repeat(64) },
  { ...args, expectedSocketHash: '0'.repeat(64) },
  { ...args, socketPath: '../test.sockets.json' },
  { ...args, simulationTick: -1 },
]) {
  assert.throws(() =>
    animationQueries.execute('animation.sockets.sample', changed, {
      read: read,
    }),
  );
  callImportMcp(project.root, 'animation.sockets.sample', changed, {
    expectError: true,
  });
}
const bad = structuredClone(definition);
bad.sockets[0].boneId = 'bone:missing';
assert.throws(
  () => parseAnimationSocketSet(JSON.stringify(bad), source),
  (e: unknown) =>
    e instanceof AnimationSourceError &&
    e.diagnostics[0].path === '/sockets/0/boneId',
);
for (const value of [
  { ...definition, extra: 1 },
  { ...definition, schemaVersion: '9.0.0' },
  { ...definition, sockets: [definition.sockets[0], definition.sockets[0]] },
])
  assert.throws(() => parseAnimationSocketSet(JSON.stringify(value), source));
assert.throws(() =>
  parseAnimationSocketSet(' '.repeat(256 * 1024 + 1), source),
);
assert.equal(readFileSync(join(project.root, path), 'utf8'), sourceText);
assert.equal(readFileSync(join(project.root, socketPath), 'utf8'), socketText);
const stack = fixture.cases.at(-1).stack;
mkdirSync(join(project.root, 'animations/layers'), { recursive: true });
const stackPath = 'animations/layers/socket-test.layers.json',
  stackText = JSON.stringify(stack);
writeFileSync(join(project.root, stackPath), stackText);
const { playback: _playback, ...common } = args;
const layerArgs = {
  ...common,
  layerStack: {
    path: stackPath,
    sourceHash: args.expectedSourceHash,
    stackHash: hash(stackText),
    state: createAnimationLayerInstance(
      source,
      stack,
      'animation-instance:socket-test',
      { aim: 0.5 },
      30,
    ),
  },
};
const layered = callImportMcp<{ sockets: { matrix: typeof offset }[] }>(
  project.root,
  'animation.sockets.sample',
  layerArgs,
);
assert.deepEqual(
  layered,
  animationQueries.execute('animation.sockets.sample', layerArgs, {
    read: read,
  }),
);
const layeredPoint = transformAnimationPoint(
  layered.sockets[0].matrix,
  [0, 0, 0],
);
assert.notDeepEqual(
  layeredPoint,
  [4, 1, 0],
  'Final mixed pose must affect socket',
);
for (const invalid of [
  { ...layerArgs, simulationTick: 31 },
  { ...layerArgs, playback },
  {
    ...layerArgs,
    layerStack: { ...layerArgs.layerStack, sourceHash: '0'.repeat(64) },
  },
  {
    ...layerArgs,
    layerStack: { ...layerArgs.layerStack, stackHash: '0'.repeat(64) },
  },
]) {
  assert.throws(() =>
    animationQueries.execute('animation.sockets.sample', invalid, {
      read: read,
    }),
  );
  callImportMcp(project.root, 'animation.sockets.sample', invalid, {
    expectError: true,
  });
}
assert.equal(readFileSync(join(project.root, stackPath), 'utf8'), stackText);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', remote, layered, layeredPoint }, null, 2),
);
console.log(
  'PASS socket MCP, immutable reads, revision guards, schema and semantic diagnostics: ' +
    evidence,
);

const edited = structuredClone(definition);
edited.sockets[0].offset[12] = 2;
type Proposal = { id: string; proposalHash: string };
type Preview = {
  operations: { command: string; input: Record<string, unknown> }[];
};
const previewArgs = {
  path,
  expectedSourceHash: args.expectedSourceHash,
  socketPath,
  expectedSocketHash: args.expectedSocketHash,
  sockets: edited,
};
const preview = callImportMcp<Preview>(
  project.root,
  'animation.sockets.preview',
  previewArgs,
);
assert.equal(readFileSync(join(project.root, socketPath), 'utf8'), socketText);
const propose = () =>
  callImportMcp<Proposal>(project.root, 'change.propose', {
    summary: 'Socket offset change',
    operations: preview.operations,
  });
const stale = propose();
writeFileSync(join(project.root, path), sourceText + '\n');
callImportMcp(
  project.root,
  'change.apply',
  { id: stale.id, proposalHash: stale.proposalHash },
  { expectError: true },
);
assert.equal(readFileSync(join(project.root, socketPath), 'utf8'), socketText);
writeFileSync(join(project.root, path), sourceText);
const staleSocket = propose();
writeFileSync(join(project.root, socketPath), socketText + '\n');
callImportMcp(
  project.root,
  'change.apply',
  { id: staleSocket.id, proposalHash: staleSocket.proposalHash },
  { expectError: true },
);
assert.equal(
  readFileSync(join(project.root, socketPath), 'utf8'),
  socketText + '\n',
);
writeFileSync(join(project.root, socketPath), socketText);
const fresh = propose();
callImportMcp(project.root, 'change.apply', fresh);
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, socketPath), 'utf8')),
  edited,
);
const inverse = callImportMcp<Proposal>(
  project.root,
  'change.propose_rollback',
  {
    id: fresh.id,
    expectedProposalHash: fresh.proposalHash,
    summary: 'Restore socket offset',
  },
);
callImportMcp(project.root, 'change.apply', inverse);
assert.equal(readFileSync(join(project.root, socketPath), 'utf8'), socketText);
const newPath = 'animations/sockets/created.sockets.json';
const createPreview = callImportMcp<Preview>(
  project.root,
  'animation.sockets.preview',
  { ...previewArgs, socketPath: newPath, expectedSocketHash: null },
);
const creation = callImportMcp<Proposal>(project.root, 'change.propose', {
  summary: 'Create socket set',
  operations: createPreview.operations,
});
callImportMcp(project.root, 'change.apply', creation);
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, newPath), 'utf8')),
  edited,
);
const creationInverse = callImportMcp<Proposal>(
  project.root,
  'change.propose_rollback',
  {
    id: creation.id,
    expectedProposalHash: creation.proposalHash,
    summary: 'Remove created socket fixture',
  },
);
callImportMcp(project.root, 'change.apply', creationInverse);
assert.throws(() => readFileSync(join(project.root, newPath)));
writeFileSync(
  join(evidence, 'transactions.json'),
  JSON.stringify({ status: 'PASS', stale, fresh, inverse, creation }, null, 2),
);
console.log(
  'PASS socket preview/native apply/stale rejection/exact rollback/create: ' +
    evidence,
);

const nativeFixture = join(evidence, 'native-project.json');
writeFileSync(
  nativeFixture,
  JSON.stringify({ root: project.root, args, remote, layerArgs, layered }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_socket_resource::tests::loads_saved_socket_project',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_SOCKET_PROJECT_FIXTURE: nativeFixture },
  },
);
writeFileSync(
  join(evidence, 'native-project.log'),
  native.stdout + native.stderr,
);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native socket project loading, clip/layer sampling, reload and guards: ' +
    evidence,
);
