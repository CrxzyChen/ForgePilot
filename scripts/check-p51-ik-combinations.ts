import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { sampleAnimationSocketCommand } from '../studio/animation/animation-socket-command.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const output = mkdtempSync(resolve('artifacts/p51-ik-combinations-'));
const cases = [];
for (const [kind, file] of [
  ['machine', 'artifacts/p49-machine-root-socket-MtMBLM/result.json'],
  ['layer', 'artifacts/p49-layer-root-socket-f0Fgqx/result.json'],
]) {
  const fixture = JSON.parse(readFileSync(file, 'utf8')),
    root = join(output, kind);
  assert.equal(fixture.status, 'PASS');
  cpSync(fixture.root, root, {
    recursive: true,
    filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
  });
  const args = structuredClone(
    fixture.args && kind === 'machine' ? fixture.args : fixture.rootLayerArgs,
  );
  const read = (p: string) => {
    const source = readFileSync(join(root, p), 'utf8');
    return { source, hash: createHash('sha256').update(source).digest('hex') };
  };
  const source = JSON.parse(read(args.path).source),
    skeleton = source.skeletons[0];
  const first = skeleton.bones.find(
      (b: { parentId: string | null }) => b.parentId === null,
    ),
    joint = skeleton.bones.find(
      (b: { parentId: string }) => b.parentId === first.id,
    );
  const tip = {
    id: 'bone:ik-acceptance-tip',
    parentId: joint.id,
    pose: { translation: [0, 1, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
  };
  skeleton.bones.push(tip);
  // These earlier socket fixtures deliberately animate anisotropic scale. IK's
  // admitted chain uses uniform scale; retain their motion/fades and replace only scale.
  for (const bone of skeleton.bones) bone.pose.scale = [1, 1, 1];
  for (const clip of source.clips)
    for (const track of clip.tracks)
      if (track.path === 'scale')
        for (const key of track.keys) key.value = [1, 1, 1];
  writeFileSync(join(root, args.path), JSON.stringify(source));
  args.expectedSourceHash = read(args.path).hash;
  args.rootMotion.sourceHash = args.expectedSourceHash;
  if (kind === 'machine')
    args.machine.checkpoint.sourceHash = args.expectedSourceHash;
  else args.layerStack.sourceHash = args.expectedSourceHash;
  const sockets = JSON.parse(read(args.socketPath).source);
  sockets.sockets = [
    {
      id: 'socket:ik-tip',
      skeletonId: skeleton.id,
      boneId: tip.id,
      offset: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    },
  ];
  writeFileSync(join(root, args.socketPath), JSON.stringify(sockets));
  args.expectedSocketHash = read(args.socketPath).hash;
  const constraintPath = 'animations/constraints/combination.constraints.json';
  const definition = {
    schemaVersion: '1.0.0',
    id: 'constraint-set:combination',
    animationId: source.animationId,
    constraints: [
      {
        id: 'constraint:tip',
        kind: 'two-bone-ik',
        skeletonId: skeleton.id,
        enabled: true,
        rootBoneId: first.id,
        jointBoneId: joint.id,
        tipBoneId: tip.id,
        target: [0.8, 1.1, 0.2],
        pole: [0, 1, 1],
        weight: 1,
        minBend: 0,
        maxBend: Math.PI,
      },
    ],
  };
  const preview = callImportMcp<{ operations: unknown[] }>(
    root,
    'animation.constraints.preview',
    {
      path: args.path,
      expectedSourceHash: args.expectedSourceHash,
      constraintPath,
      expectedConstraintHash: null,
      constraints: definition,
    },
  );
  const proposal = callImportMcp<{ id: string; proposalHash: string }>(
    root,
    'change.propose',
    { summary: 'IK combination fixture', operations: preview.operations },
  );
  callImportMcp(root, 'change.apply', proposal);
  const constraints = {
    schemaVersion: '1.0.0',
    sourceHash: args.expectedSourceHash,
    constraintPath,
    constraintHash: read(constraintPath).hash,
    overrides: [],
  };
  for (const withRoot of [false, true]) {
    const input = { ...args, constraints };
    if (!withRoot) delete input.rootMotion;
    const direct = sampleAnimationSocketCommand(input, read),
      remote = callImportMcp<typeof direct>(
        root,
        'animation.sockets.sample',
        input,
      );
    assert.deepEqual(remote, direct);
    const raw = sampleAnimationSocketCommand(
      { ...input, constraints: undefined },
      read,
    );
    assert(
      direct.sockets[0].matrix.some(
        (v, i) => Math.abs(v - raw.sockets[0].matrix[i]) > 1e-6,
      ),
    );
    if (withRoot)
      assert(
        Math.hypot(
          ...direct.sockets[0].matrix
            .slice(12, 15)
            .map((v, i) => v - definition.constraints[0].target[i]),
        ) < 1e-8,
        'IK must execute after root extraction',
      );
    assert.deepEqual(
      sampleAnimationSocketCommand(JSON.parse(JSON.stringify(input)), read),
      direct,
    );
    cases.push({ kind, root, args: input, expected: direct.sockets });
  }
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ status: 'PASS', cases }, null, 2),
);
console.log(
  'PASS real MCP machine fade/layer IK sockets with/without root extraction, target reach and replay: ' +
    output,
);
