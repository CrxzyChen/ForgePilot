import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { sampleAnimationSocketCommand } from '../studio/animation/animation-socket-command.ts';
import { rebaseAnimationLayerRootMotion } from '../studio/animation/animation-layer-root-motion.ts';
import { animationPoseMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const f = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p49-layer-root-socket-')),
  root = join(output, 'project');
cpSync(f.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
f.root = root;
const read = (path: string) => {
  const source = readFileSync(join(root, path), 'utf8');
  return {
    path,
    source,
    hash: createHash('sha256').update(source).digest('hex'),
  };
};
const source = JSON.parse(read(f.layerArgs.path).source),
  stack = JSON.parse(read(f.layerArgs.layerStack.path).source);
const target = {
  kind: 'bone' as const,
  id: source.skeletons[0].bones.find(
    (b: { parentId: string | null }) => b.parentId === null,
  ).id,
};
const args = {
  ...f.layerArgs,
  rootMotion: {
    schemaVersion: '1.0.0' as const,
    sourceHash: f.layerArgs.expectedSourceHash,
    target,
  },
};
const direct = sampleAnimationSocketCommand(args, read),
  remote = callImportMcp<typeof direct>(root, 'animation.sockets.sample', args);
assert.deepEqual(remote, direct);
const raw = sampleAnimationSocketCommand(f.layerArgs, read);
const actor = rebaseAnimationLayerRootMotion(
  source,
  stack,
  args.layerStack.state,
  target,
  { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
  true,
);
const matrix = animationPoseMatrix({ ...actor, scale: [1, 1, 1] });
direct.sockets.forEach((s, i) =>
  multiplyAnimationMatrices(matrix, s.matrix).forEach((v, j) =>
    assert(Math.abs(v - raw.sockets[i].matrix[j]) < 1e-8),
  ),
);
assert.throws(
  () => sampleAnimationSocketCommand({ ...args, simulationTick: 31 }, read),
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
const path = join(output, 'result.json');
writeFileSync(
  path,
  JSON.stringify(
    { ...f, rootLayerArgs: args, rootLayerRemote: remote, status: 'PASS' },
    null,
    2,
  ),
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
    env: { ...process.env, AIGAME_SOCKET_PROJECT_FIXTURE: path },
  },
);
writeFileSync(join(output, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS layered root socket MCP/native parity, world-pose invariance and checkpoint/revision guards: ' +
    output,
);
