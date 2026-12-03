import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { migrateAnimationSourceTo11 } from '../studio/animation/animation-migrate.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { animationDeliveryClosure } from '../studio/animation/animation-delivery-closure.ts';

const output = mkdtempSync(resolve('artifacts/p52-delivery-migration-'));
const root = join(output, 'project');
cpSync(JSON.parse(readFileSync(process.argv[2], 'utf8')).root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const options = {
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
};
const registry = new StudioCommandRegistry(options);
const changes = new StudioChangeSetService({ ...options, registry });
try {
  const scene = JSON.parse(registry.readText('scenes/main.game.json').source);
  const host = scene.objects
    .flatMap(
      (o: { components: { data: { animation?: unknown } }[] }) => o.components,
    )
    .find((c: { data: { animation?: unknown } }) => c.data.animation);
  const file = registry.readText(host.data.animation.sourcePath);
  const old = parseAnimationSource(file.source);
  assert.equal(old.schemaVersion, '1.0.0');
  const migrated = migrateAnimationSourceTo11(file.source);
  const preview = registry.execute('animation.preview', {
    path: file.path,
    expectedSourceHash: file.hash,
    source: migrated,
  }).data as {
    operations: { command: string; input: Record<string, unknown> }[];
  };
  assert.equal(registry.readText(file.path).source, file.source);
  const proposal = await changes.propose({
    summary: 'Migrate rest-pose source to 1.1',
    operations: preview.operations,
  });
  const applied = changes.applyFromCodexToolCall(
    proposal.id,
    proposal.proposalHash,
  );
  assert.equal(applied.approval?.authority?.kind, 'codex');
  const inspector = resolve('target/debug/ai-game-player.exe');
  const closure = animationDeliveryClosure(root, [scene], inspector);
  const clean = join(output, 'clean');
  for (const dependency of closure.files) {
    const destination = join(clean, dependency.path);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(root, dependency.path), destination);
  }
  assert.deepEqual(
    animationDeliveryClosure(clean, [scene], inspector),
    closure,
  );
  const reopened = parseAnimationSource(
    readFileSync(join(clean, file.path), 'utf8'),
  );
  assert.equal(reopened.schemaVersion, '1.1.0');
  for (let tick = 0; tick <= 120; tick++)
    assert.deepEqual(
      sampleAnimationClip(reopened, reopened.clips[0].id, tick, 60),
      sampleAnimationClip(old, old.clips[0].id, tick, 60),
    );
  changes.rollback(proposal.id);
  assert.equal(registry.readText(file.path).source, file.source);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        root,
        clean,
        previewNoWrite: true,
        nativeAuthority: true,
        samplesEqual: 121,
        migratedCleanRebuildExact: true,
        rollbackBytesExact: true,
        proposalId: proposal.id,
        closure,
      },
      null,
      2,
    ),
  );
  console.log(
    `PASS explicit 1.0-to-1.1 transaction, clean rebuild, 121 sample parity and rollback: ${output}`,
  );
} finally {
  registry.dispose();
}
