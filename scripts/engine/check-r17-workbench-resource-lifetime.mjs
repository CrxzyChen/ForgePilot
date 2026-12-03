import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { previewScratchNames } from '../r9/scratch-inventory.mjs';
import { readJson, runEngineGate } from './evidence.ts';

const fixturePath = process.argv[2];
assert(fixturePath, 'Pass an owned resource-review fixture config');
const fixture = readJson(fixturePath);
const model = process.argv.includes('--model');
const parent = resolve('artifacts/engine-functional/r17-workbench-resource-lifetime');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
const temporary = join(out, 'temporary');
mkdirSync(temporary);
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporary;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute');
const source = join(out, 'paused-inspector.rs');
const executable = join(out, 'paused-inspector.exe');
// Synthetic process timing only. Real native decoding is covered separately.
writeFileSync(source, String.raw`
use std::{fs,io::Read,thread,time::Duration};
fn main() {
 let dir=std::env::current_exe().unwrap().parent().unwrap().to_path_buf();
 let mut bytes=Vec::new();std::io::stdin().read_to_end(&mut bytes).unwrap();
 if std::env::args().any(|arg|arg=="--inspect-static-glb-stdin") { println!("{}",r#"{"kind":"static-glb","parts":2,"triangles":4,"images":5,"gpuRendered":false}"#); return; }
 fs::write(dir.join("input"),bytes).unwrap();
 fs::write(dir.join("pid"),std::process::id().to_string()).unwrap();
 fs::write(dir.join("started"),"ready").unwrap();
 while !dir.join("release").exists() { thread::sleep(Duration::from_millis(10)); }
 println!("{}",fs::read_to_string(dir.join("report")).unwrap());
}
`);
const compiled = spawnSync('rustc', [source, '--crate-name', 'resource_lifetime', '-o', executable], { windowsHide: true, encoding: 'utf8' });
assert.equal(compiled.status, 0, compiled.stderr);
const artifacts = [source, executable];
const kernelCliPath = join(fixture.appRoot, 'target/debug/kernelctl.exe');
const deps = await build({ entryPoints: [process.argv[1], 'studio/workspace/changesets/preview-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', model ? 'P88-01-workbench-glb-lifetime' : 'P88-01-workbench-resource-lifetime', 'ACTUAL_REGISTRY_NATIVE_PROCESS_CANCELLATION_AND_STALE_COMPLETION', ['request-abort', 'owner-dispose', 'proposal-changes-during-inspection'].map(mode => ({
  id: mode,
  async run() {
    const dir = join(out, mode), root = join(dir, 'project');
    mkdirSync(dir);
    cpSync(fixture.root, root, { recursive: true });
    const inspector = join(dir, 'inspector.exe');
    cpSync(executable, inspector);
    const report = join(dir, 'report');
    const width=model?32:128,height=model?32:96;
    writeFileSync(report, JSON.stringify({ kind: 'model-image', mimeType: 'image/png', width, height, decodedBytes: width * height * 4, hasTransparency: false }));
    artifacts.push(inspector, report);
    const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath, playerExecutablePath: inspector });
    const selection = model ? fixture.prepared[0] : fixture.prepared[3];
    const proposalPath = join(root, '.aigame/local/changes', `${selection.id.replace(':', '_')}.json`);
    const original = readFileSync(proposalPath);
    const before = workspaceFingerprint(root), scratch = previewScratchNames(tmpdir());
    const abort = new AbortController();
    const opening = registry[model?'readChangeSetResourceModelReview':'readChangeSetResourceReview']({ id: selection.id, proposalHash: selection.proposalHash, path: selection.path }, { signal: abort.signal });
    // Observe rejection immediately; later awaits must never leave it unhandled.
    const settled = opening.then(value => ({ value }), error => ({ error }));
    try {
      const deadline = performance.now() + 10000;
      while (!existsSync(join(dir, 'started'))) {
        assert(performance.now() < deadline, 'Native process did not start');
        await delay(10);
      }
      assert.deepEqual(previewScratchNames(tmpdir()), scratch, 'Byte worker must close before native inspection');
      if(model)assert.equal(createHash('sha256').update(readFileSync(join(dir,'input'))).digest('hex'),fixture.expected.beforeImageHashes[0]);
      else assert.equal(readFileSync(join(dir, 'input')).byteLength, selection.size);
      if (mode === 'request-abort') abort.abort();
      else if (mode === 'owner-dispose') registry.dispose();
      else {
        const proposal = JSON.parse(original.toString('utf8'));
        proposal.proposalHash = '9'.repeat(64);
        writeFileSync(proposalPath, JSON.stringify(proposal));
        writeFileSync(join(dir, 'release'), 'release');
      }
      const result = await settled;
      assert(result.error, 'Invalidated review must never return evidence');
      assert.equal(result.error.code, mode === 'proposal-changes-during-inspection' ? 'CHANGESET_REVIEW_STALE' : 'CHANGESET_REVIEW_DECODE_FAILED');
      const pid = Number(readFileSync(join(dir, 'pid'), 'utf8'));
      assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
      assert.deepEqual(previewScratchNames(tmpdir()), scratch);
      writeFileSync(proposalPath, original);
      assert.equal(workspaceFingerprint(root), before);
      artifacts.push(join(dir, 'pid'), join(dir, 'started'), join(dir, 'input'));
      return { syntheticTimingFixture: true, byteWorkerClosedBeforeNativeStart: true, nativeClosedBeforeRejection: true, errorCode: result.error.code, sourceUnchanged: true };
    } finally {
      abort.abort();
      registry.dispose();
      await settled;
      writeFileSync(proposalPath, original);
    }
  },
})), [process.argv[1], fixturePath, kernelCliPath, process.execPath, 'package-lock.json', 'docs/design/R17-WORKBENCH-RESOURCE-REVIEW-CONTRACT-v2.json', 'docs/design/R17-WORKBENCH-GLB-REVIEW-CONTRACT-v1.json', ...Object.keys(deps.metafile.inputs)], () => artifacts);
