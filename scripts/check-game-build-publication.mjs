import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

assert.equal(process.platform, 'win32', 'The original archive failure occurs in Compress-Archive.');
const evidenceRoot = resolve('artifacts/architecture-review');
fs.mkdirSync(evidenceRoot, { recursive: true });
const evidence = fs.mkdtempSync(join(evidenceRoot, 'build-retry-'));
const engineVersion = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const runtime = resolve('target/debug/ai-game-player.exe');
const { root } = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion,
}).createProject({
  parentDirectory: evidence,
  directoryName: 'game',
  name: 'Build retry',
  preset: 'empty-2d',
  initializeGit: false,
});
const service = new StudioGameBuildService({
  projectRoot: root,
  runtimeExecutablePath: runtime,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
  engineVersion,
});
const build = () => service.execute('build.windows', { profile: 'release' });
const reportPath = join(root, '.aigame/local/builds/release.json');
const profileRoot = join(root, 'out/windows-release');
const sha = (path) => createHash('sha256').update(fs.readFileSync(path)).digest('hex');

function inventory(folder, prefix = '') {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const key = prefix + entry.name;
    const path = join(folder, entry.name);
    return entry.isDirectory() ? inventory(path, key + '/') : [[key, sha(path)]];
  });
}

function snapshot(report) {
  return {
    buildId: service.readReport('release').buildId,
    reportSha256: sha(reportPath),
    outputDirectory: report.outputDirectory,
    files: fs.existsSync(report.outputDirectory) ? Object.fromEntries(inventory(report.outputDirectory)) : null,
    zipPath: report.zipPath,
    zipSha256: fs.existsSync(report.zipPath) ? sha(report.zipPath) : null,
  };
}

async function verify(report) {
  const state = snapshot(report);
  assert.deepEqual(await service.execute('build.read_report', { profile: 'release' }), report);
  assert.equal(state.zipSha256, report.zipSha256);
  const { ['BUILD-MANIFEST.json']: manifestHash, ...payload } = state.files;
  assert(manifestHash);
  assert.deepEqual(payload, report.files);
  // Studio unpacks the ZIP, verifies the full inventory and then runs the
  // extracted Player with --verify and a five-frame native-window smoke.
  const receipt = await service.verifyPackage('release', report.zipSha256);
  assert.equal(receipt.verifiedFiles, Object.keys(state.files).length);
  assert.equal(receipt.nativeWindow.framesPresented, 5);
  return { state, verification: receipt.evidencePath, frames: receipt.nativeWindow.framesPresented };
}

async function failRebuild(fault) {
  const originalCopy = fs.copyFileSync;
  const originalRename = fs.renameSync;
  const originalSpawn = childProcess.spawnSync;
  const attempt = {};
  let hits = 0;
  const withinOutput = (path) => {
    const parts = relative(join(root, 'out'), resolve(path)).split(/[\\/]/u);
    assert.equal(parts[0], 'windows-release');
  };
  fs.copyFileSync = function (source, destination, ...options) {
    if (resolve(source) === runtime) {
      withinOutput(destination);
      attempt.bundle = dirname(resolve(destination));
      if (fault === 'payload-copy') {
        hits++;
        throw Object.assign(new Error('simulated disk full at executable copy'), { code: 'ENOSPC' });
      }
    }
    return originalCopy(source, destination, ...options);
  };
  childProcess.spawnSync = function (file, args, options) {
    if (fault === 'archive' && options?.env?.AIGAME_BUILD_ZIP) {
      withinOutput(options.env.AIGAME_BUILD_ZIP);
      assert(args.some((arg) => arg.includes('Compress-Archive')));
      hits++;
      return { status: 1, stdout: '', stderr: 'simulated archive failure' };
    }
    return originalSpawn(file, args, options);
  };
  fs.renameSync = function (from, to) {
    if (fault === 'report-rename' && resolve(to) === reportPath) {
      const pending = JSON.parse(fs.readFileSync(from, 'utf8'));
      assert.equal(pending.outputDirectory, attempt.bundle);
      assert.equal(pending.zipPath, attempt.bundle + '.zip');
      attempt.completedZipSha256 = sha(pending.zipPath);
      assert.equal(attempt.completedZipSha256, pending.zipSha256);
      attempt.pendingReport = from;
      hits++;
      throw Object.assign(new Error('simulated I/O error publishing release.json'), { code: 'EIO' });
    }
    return originalRename(from, to);
  };
  syncBuiltinESMExports();
  try {
    await build();
    return { hits, code: null, attempt };
  } catch (err) {
    return { hits, code: err.code, message: err.message, attempt };
  } finally {
    fs.copyFileSync = originalCopy;
    fs.renameSync = originalRename;
    childProcess.spawnSync = originalSpawn;
    syncBuiltinESMExports();
  }
}

function retiredAttempt(attempt) {
  if (!attempt.bundle) return false;
  const parent = dirname(attempt.bundle);
  return !fs.existsSync(attempt.bundle) && !fs.existsSync(attempt.bundle + '.zip')
    && (parent === profileRoot || !fs.existsSync(parent))
    && (!attempt.pendingReport || !fs.existsSync(attempt.pendingReport));
}

function onlyPublishedPackage(report) {
  const parent = dirname(report.outputDirectory);
  if (parent !== profileRoot) {
    assert.equal(dirname(parent), profileRoot);
    assert.deepEqual(fs.readdirSync(profileRoot), [basename(parent)]);
  }
  assert.deepEqual(new Set(fs.readdirSync(parent)), new Set([basename(report.outputDirectory), basename(report.zipPath)]));
}

const resultPath = join(evidence, 'result.json');
const inputs = [
  'scripts/check-game-build-publication.mjs',
  'studio/workspace/studio-game-build-service.ts',
  'studio/workspace/game-build-output.ts',
  'studio/workspace/game-package-verification.ts',
  'studio/workspace/transactions/read-guard.ts',
  'studio/workspace/workspace-write-lock.ts',
];
const result = { status: 'RUNNING', platform: process.platform, node: process.version,
  sourceSha256: Object.fromEntries(inputs.map((path) => [path, sha(path)])),
  runtimeSha256: sha(runtime), initial: null, rows: [] };
const record = () => fs.writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n');
console.log(resultPath);
try {
  let prior = await build();
  result.initial = await verify(prior);
  record();
  for (const [fault, code] of [['payload-copy', 'ENOSPC'], ['archive', 'BUILD_ZIP_FAILED'], ['report-rename', 'EIO']]) {
    const row = { fault, before: snapshot(prior), checks: {} };
    result.rows.push(row);
    row.failure = await failRebuild(fault);
    row.after = snapshot(prior);
    row.checks.failureAtRequestedStage = row.failure.code === code && row.failure.hits === 1;
    row.checks.failedAttemptRetired = retiredAttempt(row.failure.attempt);
    try {
      assert.deepEqual(row.after, row.before);
      row.oldVerification = (await verify(prior)).verification;
      row.checks.previousBuildPreserved = true;
    } catch (err) {
      row.checks.previousBuildPreserved = false;
      row.preservationError = err.message;
    }
    record(); // Keep the failure evidence even if the retry also fails.
    const next = await build();
    row.retry = await verify(next);
    row.checks.sameConfigurationRetried = next.gameVersion === prior.gameVersion
      && next.profile === prior.profile && next.projectRevision === prior.projectRevision
      && next.buildId !== prior.buildId;
    try {
      onlyPublishedPackage(next);
      row.checks.onlyCurrentBuildRemains = true;
    } catch (err) {
      row.checks.onlyCurrentBuildRemains = false;
      row.cleanupError = err.message;
    }
    prior = next;
    record();
  }
  assert(result.rows.every((row) => Object.values(row.checks).every(Boolean)), 'Build failure/retry checks failed');
  result.status = 'PASS';
} catch (err) {
  result.status = 'FAIL';
  result.error = err.stack;
  process.exitCode = 1;
} finally {
  record();
  console.log(result.status, resultPath);
}
