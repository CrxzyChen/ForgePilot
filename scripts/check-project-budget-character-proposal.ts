/** Diagnose the ordinary ChangeSet proposal without repeating full parent-side inspection. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
const root = resolve(process.argv[2] ?? ''), out = resolve(process.argv[3] ?? '');
assert(process.argv[2] && process.argv[3]);
for (const directory of [root, out]) {
  const scope = relative(resolve('artifacts'), directory);
  assert(scope && !scope.startsWith('..') && !isAbsolute(scope));
}
assert(!existsSync(out)); mkdirSync(out, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute');
const sourcePath = 'incoming/character.glb', bytes = readFileSync(join(root, sourcePath));
const args = { sourcePath, expectedSourceHash: createHash('sha256').update(bytes).digest('hex'),
  importId: 'import:complete-character-budget', animationId: 'animation:complete-character-budget',
  resourceId: 'mesh:complete-character-budget', modelId: 'model:complete-character-budget',
  name: 'Full MPFB character', ticksPerSecond: 60, missingNormals: 'reject', materialMode: 'standard-pbr' };
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe') });
const changes = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry,
  defaultReviewProtocol: 'changeset-review/2' });
const report: any = { status: 'RUNNING', root, args, operations: [{ command: 'animation.import.create', input: args }] };
const started = performance.now();
try {
  const proposal = await changes.propose({ summary: 'Complete-character ordinary proposal diagnostic', operations: report.operations });
  assert.equal(proposal.status, 'awaitingApproval');
  report.status = 'PROPOSED_NOT_APPLIED'; report.proposalId = proposal.id;
} catch (error) {
  report.status = 'FAIL'; report.code = (error as any).code;
  report.message = error instanceof Error ? error.message : String(error); report.details = (error as any).details;
  process.exitCode = 1;
} finally {
  registry.dispose(); report.elapsedMs = performance.now() - started;
  writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
}
