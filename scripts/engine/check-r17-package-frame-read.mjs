import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparedPath = resolve(process.argv[2]), prepared = readJson(preparedPath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const profilePath = 'docs/design/R17-PACKAGE-FRAME-READ-v1.json', profile = readJson(profilePath), fixture = readJson(profile.sourceFixture);
const originalFrame = Object.keys(fixture.hashes).find(p => p.includes('project-0') && p.endsWith('native-window.png'));
const originalReceipt = Object.keys(fixture.hashes).find(p => p.includes('project-0') && /package-verifications[\\/][a-f0-9]{64}\.json$/.test(p));
for (const p of [originalFrame, originalReceipt]) assert.equal(hashFile(p), fixture.hashes[p], p);
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json', seed = readJson(fixturePath).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h, p);
const base = resolve('artifacts/engine-functional/r17-package-frame-read'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
const receipt = readJson(originalReceipt), framePath = join(root, receipt.frame.path), receiptPath = join(root, '.aigame/local/package-verifications', receipt.verificationId.slice(21) + '.json');
mkdirSync(join(root, '.aigame/local/package-verifications/run-abcdef'), { recursive: true }); cpSync(originalFrame, framePath); cpSync(originalReceipt, receiptPath);
const observer = resolve('scripts/engine/r17-package-read-observer.mjs'), log = join(out, 'reads.jsonl');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const observations = [];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-package-frame-read', 'ACTUAL_PRIVATE_PACKAGE_FRAME_READ_WORK', [{ id: 'repeated-request-integrity-and-single-read', async run() {
  const before = workspaceFingerprint(root), launch = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null);
  const child = spawn(launch.command, launch.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...launch.env, NODE_OPTIONS: `--import=${pathToFileURL(observer).href}`, NODE_PATH: '', R17_PACKAGE_READ_LOG: log, R17_PACKAGE_FRAME: framePath, R17_PACKAGE_RECEIPT: receiptPath, AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '' } });
  const pending = new Map(), lines = createInterface({ input: child.stdout }); let stderr = '', killed = false;
  const closed = new Promise(r => child.once('close', (code, signal) => { const exit = { code, signal }; for (const p of pending.values()) p.reject(Error(JSON.stringify(exit))); r(exit); }));
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  lines.on('line', line => { const reply = JSON.parse(line); if (pending.has(reply.id)) { pending.get(reply.id).resolve({ reply, line }); pending.delete(reply.id); } });
  const watchdog = setTimeout(() => { killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); }, 30000);
  const events = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s)) : [];
  try {
    for (let i = 0; i < 5; i++) {
      if (i === 1) { const damaged = readFileSync(framePath); damaged[40] ^= 1; writeFileSync(framePath, damaged); }
      if (i === 2) cpSync(originalFrame, framePath);
      if (i === 3) writeFileSync(receiptPath, JSON.stringify({ ...receipt, verifiedFiles: 999 }));
      if (i === 4) { cpSync(originalReceipt, receiptPath); appendFileSync(framePath, Buffer.from([0])); }
      const offset = events().length;
      const response = new Promise((resolveReply, reject) => pending.set(i + 1, { resolve: resolveReply, reject }));
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name: 'build.read_verification', arguments: { id: receipt.verificationId } } }) + '\n');
      const { reply, line } = await response, reads = events().slice(offset), images = reply.result.content.filter(c => c.type === 'image');
      const bytes = images[0] ? Buffer.from(images[0].data, 'base64') : null;
      const row = { phase: ['normal', 'tampered-frame', 'restored-frame', 'tampered-receipt', 'over-budget-frame'][i], isError: reply.result.isError, code: reply.result.structuredContent?.code ?? null, imageBytes: bytes?.length ?? 0, imageHash: bytes ? sha(bytes) : null, metadata: bytes ? reply.result.structuredContent : null, reads, frameReads: reads.filter(r => r.kind === 'frame').length, receiptReads: reads.filter(r => r.kind === 'receipt').length, wireBytes: Buffer.byteLength(line) + 1 };
      observations.push(row); writeFileSync(join(out, `${i}-wire.jsonl`), line + '\n');
    }
    child.stdin.end(); const exit = await closed;
    cpSync(originalFrame, framePath); cpSync(originalReceipt, receiptPath);
    const result = { ...exit, killed, stderr, observations, sourceUnchanged: workspaceFingerprint(root) === before, archivedBytesRestored: hashFile(framePath) === hashFile(originalFrame) && hashFile(receiptPath) === hashFile(originalReceipt), qualification: 'NOT_RUN', packageExecution: 'NOT_RUN' };
    writeFileSync(join(out, 'observations.json'), JSON.stringify(result, null, 2));
    assert.equal(exit.code, 0); assert(!killed && result.sourceUnchanged && result.archivedBytesRestored);
    for (const [i, row] of observations.entries()) {
      assert.equal(row.isError, ![0, 2].includes(i)); assert.equal(row.receiptReads, 1);
      if ([0, 2].includes(i)) { assert.equal(row.imageBytes, 33554432); assert.equal(row.imageHash, receipt.frame.sha256); assert.deepEqual(row.metadata, receipt); }
      else { assert.equal(row.imageBytes, 0); assert.equal(row.code, i === 4 ? 'PACKAGE_FILE_BUDGET' : 'PACKAGE_VERIFICATION_TAMPERED'); }
    }
    assert.deepEqual(observations.map(r => r.frameReads), [1, 1, 1, 0, 0], 'Each reply must read the image once, after receipt validation and size admission');
    return { requests: 5, frameReads: observations.map(r => r.frameReads), receiptReads: observations.map(r => r.receiptReads), sourceUnchanged: true, archiveRestored: true, qualification: 'NOT_RUN' };
  } finally { clearTimeout(watchdog); if (child.exitCode === null) { child.kill(); await closed; } }
} }], [process.argv[1], observer, 'scripts/engine/package-read-observation.mjs', profilePath, profile.sourceFixture, fixturePath, originalFrame, originalReceipt, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...Object.keys(seed.sourceHashes).map(p => join(root, p))], () => [log, join(out, 'observations.json'), ...observations.map((_, i) => join(out, `${i}-wire.jsonl`))].filter(p => existsSync(p)));
