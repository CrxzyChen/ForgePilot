import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { callImportMcp as callMcp } from './fixtures/check-import-mcp-preview.ts';
type Proposal = { id: string; proposalHash: string };
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const expression = process.argv.includes('--expression');
const callImportMcp = <T>(
  root: string,
  name: string,
  input: Record<string, unknown>,
  options: Parameters<typeof callMcp>[3] = {},
) =>
  callMcp<T>(root, name, input, {
    ...options,
    maxOutputBytes: expression ? 64 * 1024 * 1024 : 16 * 1024 * 1024,
  });
const evidence = mkdtempSync(resolve('artifacts/p51-morph-authoring-')),
  root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8'),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
const sourceText = read(base.info.animationPath),
  modelText = read(base.info.modelPath),
  original = read(base.info.morphResources[0].path);
const morph = JSON.parse(original);
morph.id = 'morph-set:authored-expression';
const args = {
  sourcePath: base.info.animationPath,
  modelPath: base.info.modelPath,
  morphPath: 'animations/morphs/authored.morph.json',
  ...(base.info.morphResources[0].meshBindingId
    ? { meshBindingId: base.info.morphResources[0].meshBindingId }
    : { skinId: base.info.morphResources[0].skinId }),
  expectedSourceHash: hash(sourceText),
  expectedModelHash: hash(modelText),
  expectedMorphHash: null as string | null,
  morph,
};
const describe = callImportMcp<{
  morphSchema: unknown;
  commands: Record<string, unknown>;
}>(root, 'animation.describe', {});
assert(
  describe.morphSchema &&
    describe.commands['animation.morph.preview'] &&
    describe.commands['animation.morph.sample'] &&
    describe.commands['animation.morph.write'],
);
const preview = callImportMcp<{ operations: unknown[]; content: string }>(
  root,
  'animation.morph.preview',
  args,
);
for (const invalid of [
  { ...args, skinId: 'skin:face', meshBindingId: 'mesh-binding:face' },
  { ...args, skinId: undefined, meshBindingId: undefined },
  { ...args, skinId: undefined, meshBindingId: 'mesh-binding:missing' },
]) {
  const error = callImportMcp(root, 'animation.morph.preview', invalid, {
    expectError: true,
  });
  assert.match(JSON.stringify(error), /oneOf|required|binding|schema/i);
}
assert(!existsSync(join(root, args.morphPath)));
const propose = () =>
  callImportMcp<Proposal>(root, 'change.propose', {
    summary: 'Create morph expression',
    operations: preview.operations,
  });
const stale = propose();
writeFileSync(join(root, args.modelPath), modelText + '\n');
const rejected = callImportMcp(root, 'change.apply', stale, {
  expectError: true,
});
assert.match(JSON.stringify(rejected), /changed|STALE|CONFLICT|BASELINE/i);
assert(!existsSync(join(root, args.morphPath)));
writeFileSync(join(root, args.modelPath), modelText);
const created = propose();
callImportMcp(root, 'change.apply', created);
assert.equal(read(args.morphPath), preview.content);
const { morph: _morph, ...references } = args;
const source = JSON.parse(sourceText);
const sampleArgs = {
  ...references,
  expectedMorphHash: hash(preview.content),
  simulationTick: 30,
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:face',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
};
type Sample = {
  weights: Record<string, number>;
  vertices: { id: string; position: number[] }[];
};
const before = callImportMcp<Sample>(
  root,
  'animation.morph.sample',
  sampleArgs,
);
const changed = structuredClone(morph);
changed.tracks[0].keys[1].value = expression ? 0.65 : 2;
changed.targets[0].deltas[0].position = expression
  ? changed.targets[0].deltas[0].position.map((n: number) => n * 0.9)
  : [0, 2, 0];
const editPreview = callImportMcp<{ operations: unknown[]; content: string }>(
  root,
  'animation.morph.preview',
  { ...args, expectedMorphHash: hash(preview.content), morph: changed },
);
assert.equal(read(args.morphPath), preview.content);
const edited = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Correct expression key and vertex delta',
  operations: editPreview.operations,
});
callImportMcp(root, 'change.apply', edited);
const after = callImportMcp<Sample>(root, 'animation.morph.sample', {
  ...sampleArgs,
  expectedMorphHash: hash(editPreview.content),
});
assert.equal(before.weights[morph.targets[0].id], expression ? 1 : 0.5);
assert.equal(after.weights[morph.targets[0].id], expression ? 0.65 : 1);
const vertex = morph.targets[0].deltas[0].vertexId;
if (expression) {
  const rest = callImportMcp<Sample>(root, 'animation.morph.sample', {
    ...sampleArgs,
    simulationTick: 0,
    expectedMorphHash: hash(editPreview.content),
  });
  const basePosition = rest.vertices.find((v) => v.id === vertex)!.position;
  for (const [sample, delta, weight] of [
    [before, morph.targets[0].deltas[0].position, 1],
    [after, changed.targets[0].deltas[0].position, 0.65],
  ] as [Sample, number[], number][]) {
    sample.vertices
      .find((v) => v.id === vertex)!
      .position.forEach((n, i) =>
        assert(Math.abs(n - basePosition[i] - delta[i] * weight) < 1e-8),
      );
  }
} else {
  assert.deepEqual(
    before.vertices.find((v) => v.id === vertex)!.position,
    [1.5, 0, 0],
  );
  assert.deepEqual(
    after.vertices.find((v) => v.id === vertex)!.position,
    [1, 2, 0],
  );
}
for (const key of [
  'expectedSourceHash',
  'expectedModelHash',
  'expectedMorphHash',
]) {
  const failure = callImportMcp(
    root,
    'animation.morph.sample',
    {
      ...sampleArgs,
      expectedMorphHash: hash(editPreview.content),
      [key]: '0'.repeat(64),
    },
    { expectError: true },
  );
  assert.match(JSON.stringify(failure), /changed|missing/i);
}
const rollback = (p: Proposal) => {
  const undo = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: p.id,
    expectedProposalHash: p.proposalHash,
    summary: 'Undo morph edit',
  });
  callImportMcp(root, 'change.apply', undo);
  return undo;
};
const editUndo = rollback(edited);
assert.equal(read(args.morphPath), preview.content);
assert.deepEqual(
  callImportMcp(root, 'animation.morph.sample', sampleArgs),
  before,
);
const createUndo = rollback(created);
assert(!existsSync(join(root, args.morphPath)));
assert.equal(read(args.sourcePath), sourceText);
assert.equal(read(args.modelPath), modelText);
assert.equal(read(base.info.morphResources[0].path), original);
const audit = read('.aigame/audit.jsonl')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
for (const p of [created, edited, editUndo, createUndo]) {
  const row = audit.find(
    (r) => r.action === 'changeset.apply' && r.changeId === p.id,
  );
  assert.equal(row?.status, 'ok');
  assert.equal(row.proposalHash, p.proposalHash);
  assert(row.approvalHash);
  assert.equal(row.approvalAuthority?.kind, 'codex');
  assert.equal(row.approvalAuthority.proposalHash, p.proposalHash);
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      stale,
      rejected,
      created,
      edited,
      editUndo,
      createUndo,
      before,
      after,
    },
    null,
    2,
  ),
);
console.log(
  `PASS morph MCP authoring/sample/native approval/audit/exact inverse: ${evidence}`,
);
