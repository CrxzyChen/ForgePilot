import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { basename, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';

// Hold an actual Windows file without delete sharing. Node's native recursive
// removal and retries remain real; only the non-retryable error is injected.
assert.equal(process.platform, 'win32', 'This regression requires real Windows deletion semantics');
const snapshotArgument = process.argv.indexOf('--source-snapshot');
const snapshot = snapshotArgument === -1 ? null : resolve(process.argv[snapshotArgument + 1]);
const indexPath = resolve('studio/workspace/changesets/index.ts');
const hooks = snapshot ? registerHooks({ load(url, context, next) {
  return url === pathToFileURL(indexPath).href
    ? { format: 'module-typescript', source: fs.readFileSync(snapshot, 'utf8'), shortCircuit: true }
    : next(url, context);
} }) : null;
const { ProjectManager } = await import('../studio/project/project-manager.ts');
const { StudioCommandRegistry } = await import('../studio/workspace/studio-command-registry.ts');
const { StudioChangeSetService } = await import('../studio/workspace/changesets/index.ts');
const { workspaceFingerprint } = await import('../studio/workspace/workspace-fingerprint.ts');
const base = resolve('artifacts/engine-functional/r17-preview-cleanup-repair');
fs.mkdirSync(base, { recursive: true });
const out = fs.mkdtempSync(join(base, 'checks-'));
const temporary = join(out, 'temporary');
fs.mkdirSync(temporary);
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporary;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'private-service');
const hash = p => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const dependency = await build({ entryPoints: [process.argv[1]], bundle: true,
  platform: 'node', format: 'esm', packages: 'external', write: false,
  metafile: true, logLevel: 'silent' });
const inputs = Object.fromEntries(Object.keys(dependency.metafile.inputs).map(p => [p, hash(p)]));
const holderPath = 'scripts/engine/hold-preview-cleanup-file.py';
inputs[holderPath] = hash(holderPath);
const report = { identity: 'changeset-preview-cleanup-regression/1', status: 'RUNNING',
  mode: process.argv.includes('--baseline') ? 'BEFORE_REPAIR' : 'CURRENT',
  executedSourceOverride: snapshot ? { source: indexPath, snapshot, sha256: hash(snapshot) } : null,
  cases: [], hashes: inputs, qualification: 'NOT_RUN', formalAdmission: false };
const save = () => fs.writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n');
const remove = fs.rmSync;
const manager = new ProjectManager({ templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'), engineVersion: '0.4.0-preview.1' });
try {
  for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
    const project = manager.createProject({ parentDirectory: out, directoryName: preset,
      name: 'Cleanup regression', preset, initializeGit: false });
    manager.closeProject();
    const options = { projectRoot: project.root, kernelCliPath: resolve('target/debug/kernelctl.exe') };
    const registry = new StudioCommandRegistry(options);
    const scratch = join(out, preset + '-scratch');
    fs.mkdirSync(scratch);
    const service = new StudioChangeSetService({ ...options, registry, previewDirectory: scratch });
    const originalCreate = registry.createPreviewRegistry.bind(registry);
    const before = workspaceFingerprint(project.root);
    try {
      for (const probe of [
        { name: 'normal' },
        { name: 'transient-file-holder', holdSeconds: 0.12 },
        { name: 'persistent-file-holder', holdSeconds: 10, reject: true },
        { name: 'non-retryable', code: 'EIO', reject: true },
        { name: 'transient-not-empty', code: 'ENOTEMPTY', faults: 1 },
        { name: 'persistent-not-empty', code: 'ENOTEMPTY', faults: 4, reject: true },
      ]) {
        const row = { id: `${preset}/${probe.name}`, status: 'RUNNING', removalCalls: 0,
          disposedBeforeRemoval: false, previewRegistries: 0 };
        let target, disposed = false, proposal, failure, holder;
        /** @type {Promise<{code: number|null, signal: string|null, stderr: string}> | undefined} */
        let holderExit;
        const ready = join(out, `${preset}-${probe.name}-ready.json`);
        const release = join(out, `${preset}-${probe.name}-release`);
        registry.createPreviewRegistry = root => {
          row.previewRegistries++;
          const preview = originalCreate(root), dispose = preview.dispose.bind(preview);
          preview.dispose = () => { dispose(); disposed = true; };
          return preview;
        };
        fs.rmSync = (path, config) => {
          if (resolve(path, '..') === resolve(scratch)) {
            assert(basename(path).startsWith('aigame-changeset-'));
            assert(disposed, 'Registry must retire before scratch removal');
            target = resolve(path);
            row.disposedBeforeRemoval = true;
            row.removalCalls++;
            if (probe.code && row.removalCalls <= (probe.faults ?? 1))
              throw Object.assign(new Error('Injected cleanup failure'), { code: probe.code });
            if (probe.holdSeconds && !holder) {
              holder = spawn('python', ['-X', 'utf8', holderPath,
                join(target, 'project/scenes/main.game.json'), ready, release, String(probe.holdSeconds)],
              { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
              let stderr = '';
              holder.stderr.on('data', data => { stderr += data; });
              holderExit = new Promise((done, reject) => {
                holder.once('error', reject);
                holder.once('close', (code, signal) => done({ code, signal, stderr }));
              });
              const deadline = Date.now() + 10000;
              while (!fs.existsSync(ready) && Date.now() < deadline)
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
              assert(fs.existsSync(ready), 'Windows file holder must be ready');
              row.realFileHolder = JSON.parse(fs.readFileSync(ready, 'utf8'));
            }
          }
          return remove(path, config);
        };
        syncBuiltinESMExports();
        try {
          try {
            proposal = service.prepareProposal({ summary: 'Owned preview cleanup', operations: [{
              command: 'scene.object.create', input: { scene: 'scenes/main.game.json',
                id: 'cleanup:object', name: 'Cleanup object' },
            }] });
          } catch (error) { failure = error; }
          row.outcome = failure ? { code: failure.code, message: failure.message } : { status: proposal.status };
          row.remainingScratch = fs.readdirSync(scratch);
          assert.equal(row.previewRegistries, 1, 'The proposal must not be restarted');
          assert(row.removalCalls >= 1 && row.removalCalls <= 4, 'Cleanup retries must be bounded');
          if (probe.name.startsWith('persistent')) assert.equal(row.removalCalls, 4);
          if (probe.name === 'transient-not-empty') assert.equal(row.removalCalls, 2);
          if (probe.name === 'non-retryable' || probe.name === 'normal') assert.equal(row.removalCalls, 1);
          assert(row.disposedBeforeRemoval);
          if (probe.reject) {
            if (probe.code) assert.equal(failure?.code, probe.code);
            else assert(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'].includes(failure?.code), failure?.message);
            assert.equal(proposal, undefined, 'Failed retirement cannot publish a proposal');
          } else {
            assert.equal(failure, undefined);
            assert.equal(proposal.status, 'awaitingApproval');
            assert.equal(proposal.files.length, 1);
            assert.equal(proposal.files[0].path, 'scenes/main.game.json');
            assert.deepEqual(row.remainingScratch, []);
          }
          assert.equal(workspaceFingerprint(project.root), before);
          assert.deepEqual(fs.readdirSync(join(project.root, '.aigame/local/changes')), []);
          row.sourceUnchanged = true;
          row.persistedProposals = 0;
          row.status = 'PASS';
        } catch (error) {
          row.status = 'FAIL'; row.error = error.stack;
        } finally {
          fs.rmSync = remove; syncBuiltinESMExports();
          registry.createPreviewRegistry = originalCreate;
          if (holder) {
            fs.writeFileSync(release, 'release\n');
            assert(holderExit);
            row.holderExit = await holderExit;
            if (row.holderExit.code !== 0 || row.holderExit.signal) {
              row.status = 'FAIL'; row.holderError = 'File holder did not close normally';
            }
          }
          // Only this test's verified, generated scratch child can be retired.
          if (target && fs.existsSync(target)) {
            assert.equal(resolve(target, '..'), resolve(scratch));
            assert(relative(out, target) && !relative(out, target).startsWith('..'));
            remove(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
          }
          report.cases.push(row); save();
        }
      }
      const row = { id: `${preset}/shared-worker-and-cancellation`, status: 'RUNNING' };
      try {
        const proposal = { summary: 'Shared cleanup regression', operations: [{
          command: 'scene.object.create', input: { scene: 'scenes/main.game.json',
            id: 'cleanup:shared', name: 'Shared cleanup object' },
        }] };
        const expected = service.prepareProposal(proposal);
        const actual = await service.propose(proposal);
        assert.equal(actual.proposalHash, expected.proposalHash);
        assert.deepEqual(actual.files, expected.files);
        assert.equal(actual.status, 'awaitingApproval');
        assert.equal(actual.approval, null);
        const { startChangeSetPreview } = await import('../studio/workspace/changesets/preview-task.ts');
        const { previewScratchNames } = await import('./r9/scratch-inventory.mjs');
        const beforeScratch = previewScratchNames(temporary);
        const abort = new AbortController();
        let building = false;
        const task = startChangeSetPreview({ kind: 'changeset-preview',
          requestId: `cleanup-cancel-${preset}`, ...options,
          inspectorExecutable: resolve('target/debug/ai-game-player.exe'), proposal },
        { signal: abort.signal, onProgress() { building = true; abort.abort(); } });
        await assert.rejects(task.result, { code: 'CHANGESET_PREVIEW_CANCELLED' });
        await task.closed;
        assert(building, 'Cancel an actual worker after progress, not before dispatch');
        assert.deepEqual(previewScratchNames(temporary), beforeScratch);
        assert.equal(workspaceFingerprint(project.root), before);
        assert.equal(service.list().length, 1, 'Only the successful proposal may persist');
        Object.assign(row, { status: 'PASS', sameProposal: true, sourceUnchanged: true,
          cancelledAfterProgress: true, scratchRetired: true, persistedProposals: 1 });
      } catch (error) { row.status = 'FAIL'; row.error = error.stack; }
      report.cases.push(row); save();
    } finally { registry.dispose(); }
  }
  report.changedInputs = Object.entries(inputs).filter(([p, h]) => hash(p) !== h).map(([p]) => p);
  report.status = report.cases.every(c => c.status === 'PASS') && !report.changedInputs.length ? 'PASS' : 'FAIL';
} catch (error) {
  report.status = 'FAIL'; report.error = error.stack;
} finally {
  fs.rmSync = remove; syncBuiltinESMExports();
  manager.closeProject(); save();
  hooks?.deregister();
}
console.log(JSON.stringify({ result: join(out, 'result.json'), status: report.status,
  passed: report.cases.filter(c => c.status === 'PASS').length, total: report.cases.length }));
if (report.status !== 'PASS') process.exitCode = 1;
