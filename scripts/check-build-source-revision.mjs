import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { captureRuntimeProjectRevision, runtimeProjectRevision } from '../studio/runtime-host/runtime-input-log.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { WorkspaceCommandCostObserver } from '../studio/workspace/workspace-command-cost.ts';

const base = resolve('artifacts/architecture-review');
fs.mkdirSync(base, { recursive: true });
const evidence = fs.mkdtempSync(join(base, 'build-revision-conflicts-'));
const log = { cases: [], builds: [], platform: process.platform, node: process.version };
const sha = (path) => createHash('sha256').update(fs.readFileSync(path)).digest('hex');
const oldTime = 1_600_000_000;
const probe = join(evidence, 'probe');
fs.mkdirSync(probe);
const original = join(probe, 'unused.bin');
fs.writeFileSync(original, 'aaaa');
await delay(30);
fs.utimesSync(original, oldTime, oldTime);
await delay(2100);

function checkEdit(label, change) {
  const cached = captureRuntimeProjectRevision(probe);
  assert.equal(cached.revision, runtimeProjectRevision(probe));
  change();
  const current = runtimeProjectRevision(probe);
  assert.notEqual(current, cached.revision, label);
  assert.equal(cached.recheck(), current, label);
  log.cases.push(label);
}

function overwrite(fd, text) {
  const before = fs.fstatSync(fd, { bigint: true });
  assert.equal(fs.writeSync(fd, Buffer.from(text), 0, text.length, 0), text.length);
  fs.futimesSync(fd, oldTime, oldTime);
  const after = fs.fstatSync(fd, { bigint: true });
  assert.equal(after.size, before.size);
  assert.equal(after.mtimeNs, before.mtimeNs);
}

const held = fs.openSync(original, 'r+');
try {
  checkEdit('same open file, size and mtime', () => overwrite(held, 'bbbb'));
} finally {
  fs.closeSync(held);
}
const renamed = join(probe, 'renamed.bin');
checkEdit('rename with identical bytes', () => fs.renameSync(original, renamed));
checkEdit('atomic same-name replacement', () => {
  const next = join(probe, 'candidate');
  fs.writeFileSync(next, 'cccc');
  fs.utimesSync(next, oldTime, oldTime);
  fs.renameSync(next, renamed);
});
const sameContent = captureRuntimeProjectRevision(probe);
const equivalent = join(probe, 'equivalent.bin');
fs.copyFileSync(renamed, equivalent);
fs.renameSync(equivalent, renamed);
assert.equal(sameContent.recheck(), sameContent.revision);
assert.equal(runtimeProjectRevision(probe), sameContent.revision);
log.cases.push('replacement with identical bytes keeps original content revision');
checkEdit('new nonreachable input', () => fs.writeFileSync(original, 'orphan'));
checkEdit('removed nonreachable input', () => fs.unlinkSync(original));
const linkSnapshot = captureRuntimeProjectRevision(probe);
const target = join(evidence, 'outside');
fs.mkdirSync(target);
fs.symlinkSync(target, join(probe, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
assert.throws(linkSnapshot.recheck, { code: 'RUNTIME_INPUT_LOG_LINK_UNSUPPORTED' });
fs.unlinkSync(join(probe, 'link'));
log.cases.push('new symbolic link rejected during recheck');

const fstat = fs.fstatSync, read = fs.readFileSync;
let reads = 0;
try {
  fs.fstatSync = function (...args) {
    const stat = fstat(...args);
    if (args[1]?.bigint) stat.ino = 0n;
    return stat;
  };
  fs.readFileSync = function (...args) { reads++; return read(...args); };
  syncBuiltinESMExports();
  const unknown = captureRuntimeProjectRevision(probe);
  const captureReads = reads;
  assert.equal(unknown.recheck(), unknown.revision);
  assert.equal(reads - captureReads, 1, 'unavailable identity forces an actual byte read');
  log.cases.push('missing file identity falls back to bytes');

  fs.fstatSync = (...args) => {
    if (args[1]?.bigint) throw Object.assign(new Error('version unsupported'), { code: 'ENOTSUP' });
    return fstat(...args);
  };
  syncBuiltinESMExports();
  const unsupported = captureRuntimeProjectRevision(probe);
  const beforeRecheck = reads;
  assert.equal(unsupported.recheck(), unsupported.revision);
  assert.equal(reads - beforeRecheck, 1);
  log.cases.push('unavailable stat still allows byte-based checks');
} finally {
  fs.fstatSync = fstat;
  fs.readFileSync = read;
  syncBuiltinESMExports();
}

const engineVersion = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const { root } = new ProjectManager({
  templateRoot: resolve('templates'), storageDirectory: join(evidence, 'settings'), engineVersion,
}).createProject({
  parentDirectory: evidence, directoryName: 'game', name: 'Revision conflicts',
  preset: 'empty-2d', initializeGit: false,
});
const options = {
  projectRoot: root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player' + (process.platform === 'win32' ? '.exe' : '')),
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'), engineVersion,
};
const command = process.platform === 'win32' ? 'build.windows' : 'build.native';
const left = new StudioGameBuildService(options), right = new StudioGameBuildService(options);
const unused = join(root, 'unused.bin');
const stable = join(root, 'stable.bin');
fs.writeFileSync(stable, 'unchanged');
await delay(30);
fs.utimesSync(stable, oldTime, oldTime);
fs.writeFileSync(unused, 'aaaa');
fs.utimesSync(unused, oldTime, oldTime);

function observed(service, name, beforePhase) {
  const observer = new WorkspaceCommandCostObserver('workspace-command-cost/2');
  const measure = observer.measure.bind(observer), phases = [];
  observer.measure = (phase, context, action) => measure(phase, context, () => {
    if (phase !== 'build-source-revision') return action();
    beforePhase?.(phases.length + 1);
    const start = performance.now();
    let bytes = 0, calls = 0;
    fs.readFileSync = function (...args) {
      const value = read(...args);
      bytes += Buffer.byteLength(value);
      calls++;
      return value;
    };
    syncBuiltinESMExports();
    try { return action(); } finally {
      fs.readFileSync = read;
      syncBuiltinESMExports();
      phases.push({ bytes, calls, ms: performance.now() - start });
    }
  });
  const promise = observer.run(command, () => service.execute(command, { profile: 'release' }));
  log.builds.push({ name, phases });
  return { promise, phases };
}

function verifyPublication(report) {
  assert.deepEqual(left.readReport('release'), report);
  assert.equal(sha(report.zipPath), report.zipSha256);
  for (const [path, digest] of Object.entries(report.files)) assert.equal(sha(join(report.outputDirectory, path)), digest);
  return {
    receipt: sha(join(root, '.aigame/local/builds/release.json')),
    archive: report.zipSha256, packageManifest: sha(join(report.outputDirectory, 'BUILD-MANIFEST.json')),
    profileInventory: fs.readdirSync(join(root, 'out'), { recursive: true }).sort(),
  };
}

try {
  const initial = await observed(left, 'initial').promise;
  verifyPublication(initial);
  const fd = fs.openSync(unused, 'r+');
  try {
    const stale = observed(left, 'older concurrent build');
    assert.equal(stale.phases.length, 1);
    overwrite(fd, 'bbbb');
    const current = observed(right, 'newer concurrent build');
    const [loser, winner] = await Promise.allSettled([stale.promise, current.promise]);
    assert.equal(loser.status, 'rejected');
    assert.equal(loser.reason.code, 'BUILD_REVISION_CONFLICT');
    assert.equal(stale.phases.length, 2, 'reject before output reservation');
    assert.equal(winner.status, 'fulfilled');
    assert.equal(current.phases.length, 3);
    for (const phases of [stale.phases, current.phases]) {
      if (process.platform === 'win32' && /^[a-z]:/iu.test(fs.realpathSync.native(root))) {
        const stat = fs.statSync(stable, { bigint: true });
        if (stat.dev > 0n && stat.ino > 0n && stat.ctimeNs !== stat.birthtimeNs &&
            stat.ctimeNs < BigInt(Date.now() - 2000) * 1_000_000n && stat.ctimeNs % 1_000_000n !== 0n) {
          assert(phases[1].bytes < phases[0].bytes, 'stable source inputs reused');
        }
      }
    }
    assert.equal(winner.value.projectRevision, runtimeProjectRevision(root));
    assert.notEqual(winner.value.projectRevision, initial.projectRevision);
    const previous = verifyPublication(winner.value);
    log.cases.push('competing builds isolate older and newer source revisions');

    const conflict = observed(left, 'changed during final publication', (phase) => {
      if (phase === 3) overwrite(fd, 'cccc');
    });
    await assert.rejects(conflict.promise, { code: 'BUILD_REVISION_CONFLICT' });
    assert.equal(conflict.phases.length, 3);
    assert.equal(conflict.phases[0].bytes, conflict.phases[2].bytes);
    assert.deepEqual(verifyPublication(winner.value), previous);
    assert.deepEqual(fs.readdirSync(join(root, '.aigame/local/builds')), ['release.json']);
    log.cases.push('final locked byte check rejects late change and preserves previous package and ZIP');

    const retry = await observed(left, 'retry').promise;
    verifyPublication(retry);
    assert.equal(retry.projectRevision, runtimeProjectRevision(root));
    assert.notEqual(retry.projectRevision, winner.value.projectRevision);
    log.cases.push('retry publishes changed revision');
  } finally {
    fs.closeSync(fd);
  }
  log.status = 'PASS';
} catch (error) {
  log.status = 'FAIL';
  log.error = error.stack;
  throw error;
} finally {
  const result = join(evidence, 'result.json');
  fs.writeFileSync(result, JSON.stringify(log, null, 2) + '\n');
  console.log(result);
}
