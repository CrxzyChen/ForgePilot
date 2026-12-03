/** Retire fixture authoring changes only after ordinary window acceptance. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
const path = resolve(process.argv[2] ?? ''), out = resolve(process.argv[3] ?? '');
assert(process.argv[2] && process.argv[3], 'Pass fixture.json and fresh output directory.');
const fixture = JSON.parse(readFileSync(path, 'utf8'));
for (const directory of [out, fixture.root]) {
  const scope = relative(resolve('artifacts'), directory);
  assert(scope && !scope.startsWith('..') && !isAbsolute(scope));
}
assert(!existsSync(out)); mkdirSync(out, { recursive: true });
const registry = new StudioCommandRegistry({ projectRoot: fixture.root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
const changes = new StudioChangeSetService({ projectRoot: fixture.root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry });
const report: any = { status: 'RUNNING', root: fixture.root,
  scope: 'Authoring inverse only. Does not claim solver or external-I/O rollback.' };
try {
  assert.equal(changes.rollback(fixture.bindChangeSet).status, 'rolledBack');
  assert.equal(changes.rollback(fixture.importChangeSet).status, 'rolledBack');
  assert.equal(createHash('sha256').update(readFileSync(join(fixture.root, 'assets/asset-manifest.json'))).digest('hex'), fixture.originalManifestHash);
  for (const file of [fixture.modelPath, fixture.animationPath, fixture.descriptorPath, fixture.resource.path]) {
    assert.equal(existsSync(join(fixture.root, file)), false, file);
  }
  const runtime = JSON.parse(readFileSync(join(fixture.root, 'scripts/runtime.json'), 'utf8'));
  assert.equal(runtime.version, 'game-project/7'); assert.equal(runtime.animation, undefined);
  report.status = 'PASS_AUTHORING_INVERSE'; report.originalManifestRestored = true; report.importedFilesRemoved = true;
} catch (error) { report.status = 'FAIL'; report.error = String(error instanceof Error ? error.stack : error); process.exitCode = 1; }
finally { registry.dispose(); writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report)); }
