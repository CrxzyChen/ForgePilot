import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { verifyGamePackage, readPackageVerification } from '../studio/workspace/game-package-verification.ts';

const evidence = mkdtempSync(resolve('artifacts/package-save-env-'));
mkdirSync(join(evidence, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'save-probe',
  name: 'Save probe',
  preset: 'empty-3d',
  initializeGit: false,
});
const path = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(path, 'utf8'));
manifest.modules = [
  { id: 'probe:save', kind: 'system', source: 'scripts/save.ts' },
];
manifest.systems = [
  {
    id: 'probe:save',
    module: 'probe:save',
    export: 'save',
    phase: 'game:update',
    order: 0,
    query: [],
  },
];
if (!manifest.schedule.includes('game:update'))
  manifest.schedule.splice(3, 0, 'game:update');
writeFileSync(path, JSON.stringify(manifest));
writeFileSync(
  join(project.root, 'scripts/save.ts'),
  "export const save={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestSave('probe:one','campaign',2,{medicine:17,dead:['friend:one']});}};",
);
const player = resolve('target/debug/ai-game-player.exe');
const builder = new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: player,
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  engineVersion: '0.4.0-preview.1',
});
const build = await builder.execute('build.windows');
const report = await verifyGamePackage({
  projectRoot: project.root,
  runtimeExecutablePath: player,
  profile: 'development',
  expectedZipSha256: build.zipSha256!,
});
assert.deepEqual(
  readPackageVerification(project.root, report.verificationId),
  report,
);
const slot = join(
  project.root,
  report.evidencePath,
  'player-data',
  'AI Game Player',
  'saves',
  createHash('sha256').update(build.projectId).digest('hex'),
  'campaign.json',
);
assert(existsSync(slot));
const envelope = JSON.parse(readFileSync(slot, 'utf8'));
assert.equal(envelope.dataVersion, 2);
assert.equal(envelope.gameId, build.projectId);
assert.deepEqual(JSON.parse(envelope.payload), {
  medicine: 17,
  dead: ['friend:one'],
});
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      report,
      slot,
      scope:
        'Packaged native Player must save through the verification environment; versioned payload preserved in run-owned data root.',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ evidence, verificationId: report.verificationId, slot }),
);
