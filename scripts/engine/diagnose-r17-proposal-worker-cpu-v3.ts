import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { r17Operations } from './r17-authoring-fixture-v5.ts';
import { hashFile, readJson } from './evidence.ts';
import type { R17Fixture, R17BundledLaunch } from './r17-evidence-inputs.ts';
const [fixturePath, launchPath] = process.argv.slice(2); assert(fixturePath && launchPath);
const fixture = readJson<R17Fixture>(fixturePath), launch = readJson<R17BundledLaunch>(launchPath);
for (const [path, hash] of Object.entries(launch.hashes)) assert.equal(hashFile(path), hash);
const base = resolve('artifacts/engine-functional/r17-proposal-worker-cpu'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const root = join(out, 'project'), scratch = join(out, 'scratch'), profileDir = join(out, 'profile'); cpSync(fixture.presets[0].root, root, { recursive: true }); mkdirSync(scratch); mkdirSync(profileDir);
const worker = join(launch.root, 'dist/electron/changeset-preview-worker/worker.js');
const start = performance.now(), timeline: Array<{phase: string; ms: number}> = [], messages: Array<{type: string; phase?: string}> = [];
const child = spawn(process.execPath, ['--max-old-space-size=512', '--cpu-prof', `--cpu-prof-dir=${profileDir}`, worker], { windowsHide: true, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, NODE_ENV: 'production', ELECTRON_RUN_AS_NODE: '1' } });
let stderr = ''; child.stderr!.on('data', bytes => { stderr += bytes; assert(stderr.length <= 16384); });
child.on('message', message => { assert(typeof message === 'object' && message !== null && 'type' in message && typeof message.type === 'string'); const reply = message as {type: string; phase?: string}; messages.push(reply); timeline.push({ phase: reply.type === 'progress' ? reply.phase! : reply.type, ms: performance.now() - start }); });
const done = new Promise<void>((resolveDone, reject) => { child.once('error', reject); child.once('close', code => { timeline.push({ phase: 'closed', ms: performance.now() - start }); if (code === 0) resolveDone(); else reject(Error(`${code}: ${stderr}`)); }); });
child.send({ kind: 'changeset-preview', projectRoot: root, kernelCliPath: join(launch.root, 'bin/kernelctl.exe'), inspectorExecutable: join(launch.root, 'bin/ai-game-player.exe'), requestId: 'r17-cpu-diagnostic', previewDirectory: scratch, proposal: { summary: 'R17 cold worker CPU diagnosis', operations: [r17Operations(root, '2d', 0)[0]] } });
const timer = setTimeout(() => child.kill(), 30000); try { await done; } finally { clearTimeout(timer); }
assert(messages.some(m => m.type === 'result'));
type ProfileNode = {id: number; callFrame: {functionName: string; scriptId: string; url: string; lineNumber: number; columnNumber: number}};
const profilePath = join(profileDir, readdirSync(profileDir).find(p => p.endsWith('.cpuprofile'))!); const profile = readJson<{nodes: ProfileNode[]; samples: number[]; timeDeltas: number[]}>(profilePath);
const nodes = new Map<number, ProfileNode>(profile.nodes.map(n => [n.id, n])); const self = new Map<number, number>();
for (let i = 0; i < profile.samples.length; i++) { const id = profile.samples[i]; self.set(id, (self.get(id) ?? 0) + profile.timeDeltas[i]); }
const topSelf = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([id, us]) => ({ ...nodes.get(id)!.callFrame, selfMs: us / 1000 }));
const report = { identity: 'r17-private-proposal-worker-cpu-diagnostic/1', worker, workerSha256: hashFile(worker), launch: launchPath, launchSha256: hashFile(launchPath), fixture: fixturePath, fixtureSha256: hashFile(fixturePath), sourceCurrency: 'Exact prior frozen authoring bundle; subsequent input-recording selection fix is a separate source epoch. No whole current closure readmission.', profile: profilePath, profileSha256: hashFile(profilePath), timeline, topSelf, observer: 'Node CPU sampling enabled only in owned diagnostic worker; timing is diagnostic, not qualification.', sourceWrites: 0, qualification: 'NOT_RUN', formalAdmission: false };
const path = join(out, 'report.json'); writeFileSync(path, JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify({ report: path, timeline, topSelf: topSelf.slice(0, 8), qualification: 'NOT_RUN' }));
