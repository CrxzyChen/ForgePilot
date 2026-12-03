import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  cpSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
const output = mkdtempSync(resolve('artifacts/p52-animation-responsiveness-'));
const base = JSON.parse(readFileSync(process.argv[2], 'utf8')).root,
  root = join(output, 'project');
cpSync(base, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((x) => x === '.git' || x === '.aigame'),
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const originalScene = registry.readText('scenes/main.game.json').source,
  scene = JSON.parse(originalScene),
  object = scene.objects[0],
  mesh = object.components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  );
const recipe = JSON.parse(
  registry.readText('animations/lod/strip.bone-lod.json').source,
);
const resourcePath = 'animations/lod/worker.bone-lod.json';
const preview = registry.execute('animation.bone_lod.preview', {
  resourcePath,
  expectedResourceHash: null,
  id: 'bone-lod:worker',
  inspection: recipe.inspection,
}).data as {
  content: string;
  operations: { command: string; input: Record<string, unknown> }[];
};
const proposal = {
  summary: 'Background recipe and scene',
  operations: [
    ...preview.operations,
    {
      command: 'scene.mesh.bone_lod',
      input: {
        scene: 'scenes/main.game.json',
        objectId: object.id,
        componentId: mesh.id,
        boneLod: {
          schemaVersion: '1.0.0',
          resourcePath,
          resourceHash: createHash('sha256')
            .update(preview.content)
            .digest('hex'),
          minimumDistance: 10,
        },
      },
    },
  ],
};

// Representative authored dependency set; no excluded cache directories.
mkdirSync(join(root, 'fixtures'));
const filler = Buffer.alloc(64 * 1024, 71);
for (let i = 0; i < 256; i++)
  writeFileSync(join(root, 'fixtures', `resource-${i}.bin`), filler);
const measurements: {
  stage: string;
  durationMs: number;
  maxEventLoopDelayMs: number;
}[] = [];
async function measure<T>(
  stage: string,
  work: () => T | Promise<T>,
): Promise<T> {
  let last = performance.now(),
    maxDelay = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    maxDelay = Math.max(maxDelay, now - last - 5);
    last = now;
  }, 5);
  const start = performance.now();
  try {
    const result = await work();
    const durationMs = performance.now() - start;
    await new Promise((r) => setTimeout(r, 15));
    measurements.push({ stage, durationMs, maxEventLoopDelayMs: maxDelay });
    return result;
  } finally {
    clearInterval(timer);
  }
}
try {
  const proposed = await measure(
    'propose',
    async () => await changes.propose(proposal),
  );
  // Compatibility oracle is the previous whole-file fingerprint algorithm.
  const legacyEntries: [string, string][] = [];
  const legacyWalk = (directory: string, prefix = '') => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (
        entry.isDirectory() &&
        ['.git', '.aigame', 'node_modules', 'dist', 'out'].includes(entry.name)
      )
        continue;
      const relative = prefix + entry.name,
        path = join(directory, entry.name);
      if (entry.isDirectory()) legacyWalk(path, relative + '/');
      else
        legacyEntries.push([
          relative,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]);
    }
  };
  legacyWalk(root);
  assert.equal(
    proposed.baseFingerprint,
    createHash('sha256').update(JSON.stringify(legacyEntries)).digest('hex'),
  );
  await measure('approve', () => changes.approveAsync(proposed.id));
  await measure('apply', () => changes.apply(proposed.id));
  await measure('rollback', () => changes.rollback(proposed.id));
  assert.equal(
    registry.readText('scenes/main.game.json').source,
    originalScene,
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        additionalFiles: 256,
        additionalBytes: 256 * filler.length,
        measurements,
        exactInverse: true,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ output, measurements }, null, 2));
} finally {
  registry.dispose();
}
