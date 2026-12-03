import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparedPath = resolve(process.argv[2]), prepared = readJson(preparedPath);
const profilePath = 'docs/design/R17-MCP-OBSERVATION-PROGRESS-v1.json', profile = readJson(profilePath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const seed = readJson(profile.fixture).presets.find(p => p.preset === '3d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h, p);
const base = resolve('artifacts/engine-functional/r17-mcp-observation-progress'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const modelPath = 'models/progress.model.json';
const recipe = { schemaVersion: '1.0.0', generatorVersion: 'forgepilot-static-1', modelId: 'model:progress', name: 'Neutral progress box', units: 'meters', coordinateSystem: 'right-handed-y-up', parameters: [], materials: [{ id: 'material:red', name: 'Red', baseColor: [1, 0, 0, 1] }], parts: [{ id: 'part:body', name: 'Body', parentId: null, materialId: 'material:red', geometry: { kind: 'box', size: [3, 2, 1] }, transform: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } }] };
const settings = { schemaVersion: '1.0.0', displayTransform: 'srgb', view: 'back', focus: { center: [0, 0, 0], radius: 3 }, lighting: { direction: [-0.4, -1, -0.6], color: [1, 1, 1], intensity: 1 } };
const allViews = ['front', 'side', 'perspective', 'back', 'left-perspective'];
const projects = profile.cases.map((id, i) => {
  const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'models'), { recursive: true }); mkdirSync(join(root, 'settings'), { recursive: true });
  writeFileSync(join(root, modelPath), JSON.stringify(recipe)); writeFileSync(join(root, 'settings/model-preview.json'), JSON.stringify(settings));
  const args = { path: modelPath, expectedSourceHash: hashFile(join(root, modelPath)), ...(i === 1 ? { views: ['front'] } : i === 2 ? { views: allViews } : i === 3 ? { previewSettingsHash: hashFile(join(root, 'settings/model-preview.json')) } : {}) };
  return { id, i, root, args, views: i === 0 ? allViews.slice(0, 3) : i === 1 ? ['front'] : i === 2 ? allViews : ['back'] };
});
const artifacts = [];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-observation-progress', 'ACTUAL_PRIVATE_MODEL_OBSERVATION_PROGRESS', projects.map(({ id, i, root, args, views }) => ({ id, async run() {
  const before = workspaceFingerprint(root), launch = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null);
  const child = spawn(launch.command, launch.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...launch.env, NODE_OPTIONS: '', NODE_PATH: '', AIGAME_STUDIO_THREAD_BINDING: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, `service-${i}`) } });
  const events = [], wire = [], lines = createInterface({ input: child.stdout }); let stderr = '', killed = false;
  const closed = new Promise(r => child.once('close', (code, signal) => r({ code, signal })));
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  const finished = new Promise(resolveReply => lines.on('line', line => { wire.push(line); const event = JSON.parse(line); events.push(event); if (event.id === 1) resolveReply(event); }));
  const watchdog = setTimeout(() => { killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); }, 45000);
  try {
    const token = i === 1 ? 0 : `progress-${id}`;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'model.observe', arguments: args, _meta: { progressToken: token } } }) + '\n');
    const reply = await Promise.race([finished, closed.then(exit => { throw Error(`Early MCP exit ${JSON.stringify(exit)} ${stderr}`); })]);
    child.stdin.end(); const exit = await closed;
    const progress = events.filter(e => e.method === 'notifications/progress').map(e => e.params);
    const images = reply.result?.content?.filter(c => c.type === 'image') ?? [];
    const metadata = reply.result?.structuredContent?.images ?? [];
    const observations = { ...exit, killed, stderr, sourceUnchanged: workspaceFingerprint(root) === before, expectedViews: views, expectedTotal: views.length + 3, token, progress, finalReplyLast: events.at(-1) === reply, replyError: reply.result?.isError ?? reply.error, images: images.map((c, j) => ({ bytes: Buffer.from(c.data, 'base64').length, actualHash: sha(Buffer.from(c.data, 'base64')), ...metadata[j] })), sourceHash: args.expectedSourceHash, qualification: 'NOT_RUN' };
    const path = join(out, `${id}.json`), raw = join(out, `${id}-wire.jsonl`); writeFileSync(path, JSON.stringify(observations, null, 2)); writeFileSync(raw, wire.join('\n') + '\n'); artifacts.push(path, raw);
    assert.equal(exit.code, 0); assert(!killed); assert(observations.sourceUnchanged); assert.equal(reply.result.isError, false, JSON.stringify(reply.result.structuredContent));
    assert.equal(images.length, views.length); assert.deepEqual(metadata.map(m => m.view), views);
    for (const image of observations.images) { assert.equal(image.sourceHash, args.expectedSourceHash); assert.equal(image.actualHash, image.sha256); assert(image.bytes > 0); }
    assert(observations.finalReplyLast); assert.equal(progress.length, views.length + 3);
    assert.deepEqual(progress.map(p => p.progress), Array.from({ length: views.length + 3 }, (_, n) => n + 1));
    assert(progress.every(p => p.total === views.length + 3), 'Progress total does not match selected views');
    assert(progress.every(p => p.progressToken === token && p.progress <= p.total && Buffer.byteLength(p.message) <= 128));
    return { views: views.length, progressCount: progress.length, total: views.length + 3, imagesHashVerified: true, sourceUnchanged: true, qualification: 'NOT_RUN' };
  } finally { clearTimeout(watchdog); if (child.exitCode === null) { child.kill(); await closed; } }
} })), [process.argv[1], profilePath, profile.fixture, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...projects.flatMap(p => [...Object.keys(seed.sourceHashes).map(f => join(p.root, f)), join(p.root, modelPath), join(p.root, 'settings/model-preview.json')])], () => artifacts);
