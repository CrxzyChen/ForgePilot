import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import { mikktspaceBundlePlugin } from '../mikktspace-bundle-plugin.mjs';
import { hashFile, readJson, runEngineGate } from '../engine/evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';

const contract = 'docs/development/contracts/N08-MCP-ISOLATE-CAPACITY.md';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson(fixturePath).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
mkdirSync('artifacts/engine-product/N08', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N08/mcp-isolate-'));
const source = resolve('studio/server/engine-mcp-server.ts');
const single = join(out, 'single.mjs'), bundled = join(out, 'vite/server.js');
const dependencies = await esbuild({ entryPoints: [source], outfile: single, bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true, logLevel: 'silent' });
await viteBuild({ configFile: false, logLevel: 'error', plugins: [mikktspaceBundlePlugin()], build: {
  outDir: join(out, 'vite'), emptyOutDir: false, target: 'node22', sourcemap: true,
  lib: { entry: source, formats: ['es'], fileName: () => 'server.js' },
  rolldownOptions: { external: id => id === 'electron' || id === 'typescript' || id.startsWith('node:') },
} });
const files = directory => readdirSync(directory, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(directory, e.name)) : [join(directory, e.name)]);
const observer = join(out, 'observer.mjs');
writeFileSync(observer, `import { appendFileSync } from 'node:fs';
import { isMainThread, threadId, workerData, resourceLimits } from 'node:worker_threads';
if (isMainThread || workerData === 'engine-mcp-isolate/1') {
 appendFileSync(process.env.N08_ISOLATE_OBSERVER, JSON.stringify({ pid:process.pid, threadId, isMainThread, workerData, resourceLimits, argv:process.argv, node:process.version })+'\\n');
 if (!isMainThread && process.env.N08_ISOLATE_FAULT === '1') throw Error('N08_OWNED_WORKER_FAULT');
}
`);
const maxFrameBytes = readJson('docs/design/R17-MCP-INPUT-FRAMING-v1.json').maxFrameBytes;
const artifacts = [], cases = [];
const electron = resolve('node_modules/electron/dist/electron.exe');
const entries = process.argv.includes('--electron-only') ? [['electron-vite', bundled]] : [['source', source], ['single', single], ['vite', bundled]];
for (const [mode, entry] of entries) {
  for (const scenario of ['protocol-boundaries', 'empty-eof', 'worker-fault']) cases.push({ id: `${mode}-${scenario}`, async run() {
    const directory = join(out, `${mode}-${scenario}`), root = join(directory, 'project');
    cpSync(seed.root, root, { recursive: true });
    const before = workspaceFingerprint(root), observed = join(directory, 'workers.jsonl');
    const child = spawn(mode === 'electron-vite' ? electron : process.execPath, ['--import', pathToFileURL(observer).href, entry, '--project', root], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env,
        NODE_OPTIONS: '', NODE_PATH: '', ELECTRON_RUN_AS_NODE: '1', N08_ISOLATE_OBSERVER: observed, N08_ISOLATE_FAULT: scenario === 'worker-fault' ? '1' : '',
        AIGAME_STUDIO_ROOT: resolve('.'), AIGAME_STUDIO_THREAD_BINDING: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
      },
    });
    let stderr = '', forced = false, inputBytes = 0, backpressureCount = 0;
    const replies = [], lines = createInterface({ input: child.stdout });
    lines.on('line', line => replies.push(JSON.parse(line)));
    child.stderr.on('data', chunk => { stderr += chunk.toString(); }); child.stdin.on('error', () => {});
    const closed = new Promise(done => child.once('close', (code, signal) => done({ code, signal })));
    const timer = setTimeout(() => { forced = true; child.kill(); }, 30000);
    const send = async bytes => { inputBytes += Buffer.byteLength(bytes); if (!child.stdin.write(bytes)) { backpressureCount++; await once(child.stdin, 'drain'); } };
    const ping = id => JSON.stringify({ jsonrpc: '2.0', id, method: 'ping' });
    const until = async predicate => { const deadline = Date.now() + 10000; while (!predicate()) { assert(child.exitCode === null, stderr); assert(Date.now() < deadline, JSON.stringify(replies)); await delay(5); } };
    const padded = async (bytes, id) => {
      const tail = Buffer.from(ping(id)), space = Buffer.alloc(65536, 32); let left = bytes - tail.length;
      while (left > 0) { const n = Math.min(left, space.length); await send(space.subarray(0, n)); left -= n; }
      await send(tail);
    };
    try {
      if (scenario === 'protocol-boundaries') {
        await send('{invalid}\n'); await until(() => replies.length === 1); assert.equal(replies[0].error.code, -32700);
        const utf8 = Buffer.from(ping('中文🙂') + '\r\n');
        for (const byte of utf8) await send(Buffer.from([byte]));
        await send(ping(2) + '\n' + ping(3) + '\n');
        await until(() => replies.length === 4); assert.deepEqual(replies.slice(1).map(r => r.id), ['中文🙂', 2, 3]);
        await padded(maxFrameBytes, 4); await send('\n'); await until(() => replies.some(r => r.id === 4));
        await padded(maxFrameBytes + 1, 5);
        await until(() => replies.some(r => r.error?.data?.code === 'MCP_INPUT_FRAME_LIMIT'));
        assert(!replies.some(r => r.id === 5));
        await send('\n' + JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'tools/list' }) + '\n');
        await until(() => replies.some(r => r.id === 6)); assert(replies.find(r => r.id === 6).result.tools.length > 0);
        // EOF flushes the last admitted unterminated frame, without losing it in
        // the new main-to-worker stream or leaving a live input owner behind.
        child.stdin.end(ping(7));
      } else if (scenario === 'empty-eof') child.stdin.end();
      // Fault case deliberately leaves the parent's stdin open. Worker failure
      // must retire it without asking the caller to close or replay anything.
      const exit = await closed;
      const workers = readFileSync(observed, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
      const result = { mode, scenario, ...exit, forced, stderr, replies, workers, inputBytes, backpressureCount, sourceUnchanged: before === workspaceFingerprint(root), performanceQualification: 'NOT_RUN' };
      const receipt = join(directory, 'observation.json'); writeFileSync(receipt, JSON.stringify(result, null, 2)); artifacts.push(receipt, observed);
      assert.equal(forced, false); assert.equal(exit.signal, null); assert(result.sourceUnchanged);
      assert.equal(workers.length, 2); assert.equal(workers[0].isMainThread, true); assert.equal(workers[1].isMainThread, false);
      assert.equal(workers[0].pid, child.pid); assert.equal(workers[1].pid, child.pid);
      assert.equal(workers[1].workerData, 'engine-mcp-isolate/1'); assert.deepEqual(workers[1].argv.slice(1), [entry, '--project', root]);
      assert.deepEqual(Object.fromEntries(['maxYoungGenerationSizeMb','maxOldGenerationSizeMb','stackSizeMb'].map(k => [k, workers[1].resourceLimits[k]])), { maxYoungGenerationSizeMb: 8, maxOldGenerationSizeMb: 512, stackSizeMb: 4 });
      if (scenario === 'worker-fault') {
        assert.equal(exit.code, 1); assert.equal(replies.length, 0);
        assert.deepEqual(stderr.trim().split(/\r?\n/).map(line => JSON.parse(line)), [{ code: 'MCP_CONTROL_ISOLATE_FAILED', operationStatus: 'MAY_HAVE_COMPLETED', retry: 'RECONCILE_FIRST', message: 'N08_OWNED_WORKER_FAULT' }]);
      } else {
        assert.equal(exit.code, 0); assert.equal(stderr, '');
        if (scenario === 'empty-eof') assert.deepEqual(replies, []);
        else {
          assert.deepEqual(replies.filter(r => r.id !== null && r.id !== 6).map(r => r.id), ['中文🙂', 2, 3, 4, 7]);
          assert.equal(replies.filter(r => r.error?.data?.code === 'MCP_INPUT_FRAME_LIMIT').length, 1);
          assert.deepEqual(replies.find(r => r.id === 7).result, {}); assert(backpressureCount > 0);
        }
      }
      return { mode, scenario, exit: exit.code, node: workers[1].node, resourceLimits: workers[1].resourceLimits, sameProcess: true, forced, inputBytes, backpressureCount, sourceUnchanged: true };
    } finally { clearTimeout(timer); lines.close(); if (child.exitCode === null) { child.kill(); await closed; } }
  } });
}
await runEngineGate('N08', 'engine-mcp-isolate-capacity/1', 'mcp-isolate-capacity', 'SOURCE_AND_BUNDLED_ORDINARY_ENTRY', cases,
  [process.argv[1], contract, fixturePath, observer, source, process.execPath, ...(process.argv.includes('--electron-only') ? files(resolve('node_modules/electron/dist')) : []), 'package-lock.json',
    'scripts/build-electron.mjs', 'scripts/mikktspace-bundle-plugin.mjs', ...Object.keys(dependencies.metafile.inputs), single, ...files(join(out, 'vite')),
    ...Object.keys(seed.sourceHashes).map(p => join(seed.root, p))], () => artifacts);
