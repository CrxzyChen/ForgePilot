import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createScratch, disposableRoot, removeScratch } from '../studio/workspace/workspace-storage.mjs';
import { archiveFrames, restoreFrames } from './engine/frame-archive.mjs';

await test('cleanup respects live tasks and preserves linked targets and durable files', async () => {
  const fixture = createScratch('storage-test');
  try {
    mkdirSync(join(fixture, 'scripts'));
    writeFileSync(join(fixture, 'package.json'), '{"name":"ai-game-kernel-workspace"}');
    writeFileSync(join(fixture, 'Cargo.toml'), '');
    writeFileSync(join(fixture, 'scripts/build-kernel.mjs'), '');
    const modulePath = join(fixture, 'storage.mjs');
    copyFileSync(new URL('../studio/workspace/workspace-storage.mjs', import.meta.url), modulePath);
    const storage = await import(pathToFileURL(modulePath).href);
    assert.equal(storage.sourceWorkspace, fixture);
    const archive = join(fixture, 'evidence');
    mkdirSync(archive);
    writeFileSync(join(archive, 'receipt'), 'retain');
    assert.deepEqual(await storage.clearWorkspaceScratch(), {cleared: false});
    const live = storage.createScratch('preview');
    await assert.rejects(storage.clearWorkspaceScratch(), /正在使用|还在使用/u);
    assert(existsSync(live));
    storage.removeScratch(live, 'preview');
    const leave = storage.holdWorkspaceScratch();
    try { await assert.rejects(storage.clearWorkspaceScratch(), /任务使用/u); }
    finally { leave(); }
    symlinkSync(archive, join(storage.disposableRoot,'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.deepEqual(await storage.clearWorkspaceScratch(), {cleared: true});
    assert(!existsSync(storage.disposableRoot));
    symlinkSync(archive, storage.disposableRoot, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(storage.clearWorkspaceScratch(), /Unexpected storage directory/u);
    assert.equal(readFileSync(join(archive, 'receipt'), 'utf8'), 'retain');
  } finally { removeScratch(fixture, 'storage-test'); }
});

await test('concurrent runs have independent ownership under the same disposable root', () => {
  assert.equal(dirname(realpathSync.native(tmpdir())), disposableRoot);
  const first = createScratch('storage-test'), second = createScratch('storage-test');
  try {
    assert.notEqual(first, second);
    assert.throws(() => createScratch('../evidence'));
    assert.throws(() => removeScratch(dirname(first), 'storage-test'));
    assert.throws(() => removeScratch(first, 'other'));
    removeScratch(first, 'storage-test');
    assert(!existsSync(first));
    assert(existsSync(second));
  } finally {
    removeScratch(first, 'storage-test');
    removeScratch(second, 'storage-test');
  }
});

await test('separate baseline runs can replay the same frozen input after the source changes', () => {
  const project = createScratch('storage-test');
  try {
    const evidenceModule = new URL('./engine/evidence.ts', import.meta.url).href;
    const script = join(project, 'baseline-test.mjs');
    writeFileSync(script, `
      import assert from 'node:assert/strict';
      import { readFileSync, writeFileSync, statSync } from 'node:fs';
      import { join } from 'node:path';
      import { runEngineGate } from ${JSON.stringify(evidenceModule)};
      writeFileSync('input.txt','original');
      const run = () => runEngineGate('test','storage','baseline','BASELINE',[],['input.txt']);
      const [a,b] = await Promise.all([run(),run()]);
      const path = r => join(r.output,r.report.sourceSnapshots['input.txt']);
      assert.notEqual(path(a),path(b));
      assert.equal(statSync(path(a),{bigint:true}).ino,statSync(path(b),{bigint:true}).ino);
      writeFileSync('input.txt','updated');
      assert.equal(readFileSync(path(a),'utf8'),'original');
      assert.equal(readFileSync(path(b),'utf8'),'original');
    `);
    execFileSync(process.execPath, [script], { cwd:project, stdio:'pipe' });
  } finally { removeScratch(project,'storage-test'); }
});

await test('new reports publish only inside the evidence category', () => {
  const project = createScratch('storage-test');
  try {
    const support = new URL('./test-support/run-storage.mjs', import.meta.url).href;
    const script = join(project, 'report-test.mjs');
    writeFileSync(script, `import {evidenceRun} from ${JSON.stringify(support)};
      console.log(evidenceRun('catalog-test'));`);
    const report = execFileSync(process.execPath, [script], {cwd: project, encoding: 'utf8'}).trim();
    assert.equal(dirname(report), join(project,'artifacts','evidence','runs','catalog-test'));
    assert.deepEqual(readdirSync(join(project,'artifacts')), ['evidence']);
  } finally { removeScratch(project, 'storage-test'); }
});

await test('frame archive reproduces the original bytes in playback order after retiring scratch', async () => {
  const source = createScratch('frame-capture'), output = createScratch('storage-test');
  try {
    const originals = ['{"tick":1}\n', '{\n  "tick": 2, "season": "夏"\n}\n'];
    const paths = originals.map((bytes, i) => {
      const path = join(source, 'sdk-' + (i+1) + '.json');
      writeFileSync(path, bytes);
      return path;
    });
    const archive = join(output,'sdk-frames.jsonl.gz');
    await archiveFrames(paths,archive);
    removeScratch(source,'frame-capture');
    const frames = gunzipSync(readFileSync(archive)).toString().trimEnd().split('\n').map(s=>JSON.parse(s));
    assert.deepEqual(frames, originals.map((json,i)=>({
      name:basename(paths[i]), sha256:createHash('sha256').update(json).digest('hex'), json,
    })));
    const restored = join(output, 'restored');
    assert.equal(await restoreFrames(archive, restored), originals.length);
    assert.deepEqual(paths.map(p => readFileSync(join(restored, basename(p)), 'utf8')), originals);
    await assert.rejects(restoreFrames(archive, restored), {code: 'EEXIST'});
  } finally {
    removeScratch(source,'frame-capture');
    removeScratch(output,'storage-test');
  }
});
