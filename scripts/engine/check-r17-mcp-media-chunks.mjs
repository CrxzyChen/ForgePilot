import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparedPath = resolve(process.argv[2]), prepared = readJson(preparedPath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const profilePath = 'docs/design/R17-MCP-MEDIA-CHUNKS-v1.json';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson(fixturePath).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h, p);
const priorPath = 'artifacts/engine-functional/R17/P88-02-mcp-observation-progress/run-22fwZ0/result.json', prior = readJson(priorPath);
const pngWire = Object.keys(prior.artifactHashes).find(p => p.endsWith('one-selected-view-wire.jsonl'));
assert.equal(hashFile(pngWire), prior.artifactHashes[pngWire]);
const original = JSON.parse(readFileSync(pngWire, 'utf8').trim().split('\n').at(-1));
const png = Buffer.from(original.result.content.find(c => c.type === 'image').data, 'base64');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(sha(png), original.result.structuredContent.images[0].sha256);
assert.equal(png.subarray(-8, -4).toString(), 'IEND');
const table = Array.from({ length: 256 }, (_, i) => { let n = i; for (let j = 0; j < 8; j++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const paddedPng = size => {
  // Valid ancillary chunk before IEND; it changes file bytes, never rendered pixels.
  const chunk = Buffer.alloc(size - png.length), payload = chunk.length - 12;
  chunk.writeUInt32BE(payload, 0); chunk.write('npAd', 4, 'ascii'); let crc = 0xffffffff;
  for (const b of chunk.subarray(4, -4)) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4);
  return Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]);
};
const base = resolve('artifacts/engine-functional/r17-mcp-media-chunks'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const projects = ['exact32MiB', 'plus-one-byte'].map((id, i) => {
  const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true });
  const dir = '.aigame/local/package-verifications', framePath = `${dir}/run-abcdef/native-window.png`; mkdirSync(join(root, dir, 'run-abcdef'), { recursive: true });
  const frame = paddedPng(32 * 1024 * 1024 + i); writeFileSync(join(root, framePath), frame);
  // Synthetic archived receipt exercises the existing reader, not package execution.
  const body = { schemaVersion: '1.0.0', profile: 'development', zipSha256: '0'.repeat(64), projectRevision: '0'.repeat(64), packageName: 'synthetic-media-capacity', projectId: 'fixture:media', reportSha256: '0'.repeat(64), verifiedFiles: 0, trustedPlayerSha256: '0'.repeat(64), completedAt: '2026-10-12T00:00:00Z', ok: true, startup: { scriptStatus: 'completed', externalDependencies: [] }, nativeWindow: { renderer: 'wgpu-surface', framesPresented: 5, ticksExecuted: 0 }, frame: { path: framePath, sha256: sha(frame), mimeType: 'image/png' }, evidencePath: `${dir}/run-abcdef`, limitation: 'SYNTHETIC_RECEIPT_NOT_REAL_PACKAGE_EXECUTION: admission and wire fixture only; no game/package success is asserted.' };
  const hash = sha(JSON.stringify(body)), verificationId = `package-verification:${hash}`, receiptPath = join(root, dir, `${hash}.json`); writeFileSync(receiptPath, JSON.stringify({ ...body, verificationId }));
  return { id, i, root, verificationId, frameHash: sha(frame), frameBytes: frame.length, receiptPath, framePath: join(root, framePath) };
});
const artifacts = [];
const observer = resolve('scripts/engine/r17-media-chunk-observer.mjs');
const contract = readJson(profilePath);
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-media-chunks', 'ACTUAL_PRIVATE_MEDIA_SERIALIZATION_AND_CHUNKS', projects.map(({ id, i, root, verificationId, frameHash, frameBytes, receiptPath, framePath }) => ({ id, async run() {
  const before = workspaceFingerprint(root), receiptBefore = hashFile(receiptPath), launch = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null);
  const child = spawn(launch.command, launch.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...launch.env, NODE_OPTIONS: `--import=${pathToFileURL(observer).href}`, R17_MEDIA_CHUNK_LOG: join(out, `${id}-transport.jsonl`), NODE_PATH: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '' } });
  const wire = [], lines = createInterface({ input: child.stdout }); let stderr = '', killed = false;
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  const closed = new Promise(r => child.once('close', (code, signal) => r({ code, signal })));
  const finished = new Promise(r => lines.on('line', line => { wire.push(line); const reply = JSON.parse(line); if (reply.id === 1) r(reply); }));
  const watchdog = setTimeout(() => { killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); }, 20000);
  try {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'build.read_verification', arguments: { id: verificationId } } }) + '\n');
    const reply = await Promise.race([finished, closed.then(exit => { throw Error(`Early MCP exit ${JSON.stringify(exit)} ${stderr}`); })]); child.stdin.end(); const exit = await closed;
    const images = reply.result?.content?.filter(c => c.type === 'image') ?? [], image = images[0] ? Buffer.from(images[0].data, 'base64') : null;
    const transportPath = join(out, `${id}-transport.jsonl`);
    const transport = readFileSync(transportPath, 'utf8').trim().split('\n').map(s => JSON.parse(s));
    artifacts.push(transportPath);
    const writes = transport.filter(e => e.event === 'submit');
    const observation = { maxTransportChunkBytes: Math.max(...writes.map(e => e.bytes)), largeSerializationCount: transport.filter(e => e.event === 'large-json').length, transportWrites: writes.length, exitCode: exit.code, signal: exit.signal, killed, stderr, wireBytes: wire.reduce((n, line) => n + Buffer.byteLength(line) + 1, 0), imageCount: images.length, returnedBytes: image?.length ?? 0, returnedHash: image ? sha(image) : null, expectedBytes: frameBytes, expectedHash: frameHash, toolError: reply.result.isError, code: reply.result.structuredContent?.code ?? null, sourceUnchanged: workspaceFingerprint(root) === before, artifactUnchanged: hashFile(receiptPath) === receiptBefore && hashFile(framePath) === frameHash, packageExecution: 'NOT_RUN', qualification: 'NOT_RUN' };
    const path = join(out, `${id}.json`), raw = join(out, `${id}-wire.jsonl`); writeFileSync(path, JSON.stringify(observation, null, 2)); writeFileSync(raw, wire.join('\n') + '\n'); artifacts.push(path, raw);
    assert.equal(exit.code, 0); assert(!killed); assert(observation.sourceUnchanged && observation.artifactUnchanged);
    if (i === 0) { assert.equal(observation.toolError, false); assert.equal(images.length, 1); assert.equal(observation.returnedBytes, frameBytes); assert.equal(observation.returnedHash, frameHash); }
    else { assert.equal(observation.toolError, true); assert.equal(observation.code, 'PACKAGE_FILE_BUDGET'); assert.equal(images.length, 0); }
    assert(observation.maxTransportChunkBytes <= contract.maxTransportChunkBytes, 'Transport chunk exceeds64KiB');
    assert.equal(observation.largeSerializationCount, 0, 'Complete media frame was serialized into one string');
    return observation;
  } finally { clearTimeout(watchdog); if (child.exitCode === null) { child.kill(); await closed; } }
} })), [process.argv[1], observer, profilePath, fixturePath, priorPath, pngWire, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...projects.flatMap(p => [...Object.keys(seed.sourceHashes).map(f => join(p.root, f)), p.receiptPath, p.framePath])], () => artifacts);
