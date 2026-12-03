import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DevelopmentPolicyService } from '../studio/settings/development-policy-service.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';

// Explicit user authorization in the R7 control task; never invoked by project MCP.
assert(process.argv.includes('--user-authorized-project-auto'));
const root = resolve('work/r7-toolchain/signal-lantern');
const revision = process.argv.includes('--revision-1');
const id = revision
  ? 'changeset:d0d14197-8e32-45df-8130-7a7261ae5ec8'
  : 'changeset:cf814d30-155c-42a2-8895-9e08908564ba';
const expected = revision
  ? '7ad4ca2324e667ea7a6010ab286780dec7d3e66a6c093f799bf1e831a0ffa093'
  : '51555b2b39e2164aca0545616638288f25e9b6ac1ee910b301b93ebb77afd0db';
const policyDirectory =
  process.env.AIGAME_STUDIO_USER_DATA ||
  (process.env.APPDATA && join(process.env.APPDATA, 'Electron'));
assert(policyDirectory, 'Set AIGAME_STUDIO_USER_DATA to the Studio policy directory.');
const policy = new DevelopmentPolicyService(policyDirectory);
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
try {
  const service = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
    authorizeProjectChange: (change) => policy.authorizeChange(root, change),
  });
  const proposal = service.read(id);
  assert.equal(proposal.proposalHash, expected);
  const current = policy.read(root);
  if (current.mode !== 'project-auto')
    policy.update(root, 'project-auto', current.revision);
  if (proposal.status !== 'applied') {
    service.approveByProjectPolicy(id, expected);
    assert.equal(service.apply(id).status, 'applied');
  }
  assert.equal(service.read(id).approval?.authority?.kind, 'project-policy');
  const path = 'models/signal-lantern.model.json';
  const source = readFileSync(join(root, path), 'utf8');
  const result = await registry.executeAsync('model.observe', {
    path,
    expectedSourceHash: modelSourceHash(source),
    views: ['front', 'side', 'perspective', 'back', 'left-perspective'],
  });
  const data = result.data as { images: Array<{ data: string; view: string }> };
  assert.equal(data.images.length, 5);
  const evidence = join(
    root,
    revision
      ? '.aigame/local/r7-prop-observation-r1'
      : '.aigame/local/r7-prop-observation',
  );
  mkdirSync(evidence, { recursive: true });
  for (const image of data.images)
    writeFileSync(
      join(evidence, `${image.view}.png`),
      Buffer.from(image.data, 'base64'),
    );
  assert.equal(readFileSync(join(root, path), 'utf8'), source);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        changeset: id,
        proposalHash: expected,
        policy: policy.read(root),
        sourceHash: modelSourceHash(source),
        sourceUnchanged: true,
        observation: {
          ...data,
          images: data.images.map(({ data: _bytes, ...image }) => image),
        },
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ status: 'applied-and-observed', evidence }));
} finally {
  registry.dispose();
}
