import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { sampleAnimationSocketCommand } from '../studio/animation/animation-socket-command.ts';
import { stepAnimationMachine } from '../studio/animation/animation-state-machine.ts';
import { rebaseAnimationMachineRootMotion } from '../studio/animation/animation-root-motion.ts';
import { animationPoseMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
const output = mkdtempSync(resolve('artifacts/p49-machine-root-socket-')),
  root = join(output, 'project');
cpSync(resolve(process.argv[2]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const project = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const scene = JSON.parse(readFileSync(join(root, project.entry.scene), 'utf8'));
const attach = scene.objects
  .flatMap(
    (o: { components: { data: Record<string, unknown> }[] }) => o.components,
  )
  .find((c: { data: Record<string, unknown> }) => c.data.socketBinding)
  .data.socketBinding;
const owner = scene.objects.find(
  (o: { id: string }) => o.id === attach.ownerObjectId,
);
const binding = owner.components.find(
  (c: { id: string }) => c.id === attach.ownerComponentId,
).data.animation;
const read = (path: string) => {
  const source = readFileSync(join(root, path), 'utf8');
  return {
    path,
    source,
    hash: createHash('sha256').update(source).digest('hex'),
  };
};
const source = JSON.parse(read(binding.sourcePath).source);
const definition = JSON.parse(read(binding.machine.path).source);
definition.transitions[0].durationTicks = 120;
writeFileSync(join(root, binding.machine.path), JSON.stringify(definition));
let state = structuredClone(binding.machine.checkpoint.state);
for (let tick = 1; tick <= 20; tick++)
  state = stepAnimationMachine(
    definition,
    state,
    tick,
    tick === 1 ? { switch: true } : {},
  );
const target = {
  kind: 'bone' as const,
  id: source.skeletons[0].bones.find(
    (b: { parentId: string | null }) => b.parentId === null,
  ).id,
};
const args = {
  path: binding.sourcePath,
  expectedSourceHash: read(binding.sourcePath).hash,
  socketPath: attach.socketPath,
  expectedSocketHash: attach.socketHash,
  simulationTick: 20,
  machine: {
    path: binding.machine.path,
    checkpoint: {
      sourceHash: read(binding.sourcePath).hash,
      machineHash: read(binding.machine.path).hash,
      state,
    },
  },
  rootMotion: {
    schemaVersion: '1.0.0' as const,
    sourceHash: read(binding.sourcePath).hash,
    target,
  },
};
const direct = sampleAnimationSocketCommand(args, read);
const remote = callImportMcp<typeof direct>(
  root,
  'animation.sockets.sample',
  args,
);
assert.deepEqual(remote, direct);
const raw = sampleAnimationSocketCommand(
  { ...args, rootMotion: undefined },
  read,
);
const rebased = rebaseAnimationMachineRootMotion(
  source,
  state,
  target,
  { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
  true,
);
const actor = animationPoseMatrix({ ...rebased, scale: [1, 1, 1] });
direct.sockets.forEach((s, i) =>
  multiplyAnimationMatrices(actor, s.matrix).forEach((v, j) =>
    assert(Math.abs(v - raw.sockets[i].matrix[j]) < 1e-8),
  ),
);
assert.throws(
  () => sampleAnimationSocketCommand({ ...args, simulationTick: 21 }, read),
  /tick/i,
);
assert.throws(
  () =>
    sampleAnimationSocketCommand(
      {
        ...args,
        rootMotion: { ...args.rootMotion, sourceHash: '0'.repeat(64) },
      },
      read,
    ),
  /mismatch/,
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ status: 'PASS', root, args, remote }, null, 2),
);
console.log(
  'PASS MCP machine root socket, fade world invariance, stale source and checkpoint rejection: ' +
    output,
);
