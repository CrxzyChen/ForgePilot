import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { r17SourceFiles } from './r17-authoring-fixture-v5.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const parityPath = process.argv[2]; assert(parityPath); const parity = readJson<any>(parityPath); assert.equal(parity.status, 'PASS'); assert.equal(parity.cases.find((c: any) => c.id === 'P88-01-C1')?.status, 'PASS');
const observationsPath = Object.keys(parity.artifactHashes).find(p => p.endsWith('observations.json'))!; const parityRows = readJson<any[]>(observationsPath); assert.equal(parityRows.filter(r => r.kind === 'semantic-parity' && r.status === 'PASS').length, 72);
const fixturePath = Object.keys(parity.artifactHashes).find(p => p.endsWith('fixture.json'))!; const fixture = readJson<any>(fixturePath); const parent = resolve(fixturePath, '..');
const base = resolve('artifacts/engine-functional/r17-completed-authoring-journey'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const seeds = ['2d', '3d', 'mixed'].map(preset => { const root = join(out, preset, 'completed-source'); mkdirSync(join(out, preset)); cpSync(join(parent, 'actors', preset, 'human'), root, { recursive: true }); return { preset, root, files: r17SourceFiles(root).filter(p => !p.includes(`${sep}out${sep}`)) }; });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const rows: any[] = [], outputs: string[] = [];
const frames = Array.from({ length: 24 }, (_, tick) => [{ action: 'input:neutral', phase: 'value' as const, value: tick % 5 }]);
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const put = (name: string, value: unknown) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); outputs.push(path); return path; };
const normalize = (entries: any[]) => entries.map(([key, component]) => [JSON.stringify(key), component]).sort(([a], [b]) => a.localeCompare(b));
const preactor = put('preactor.json', { parity: parityPath, paritySha256: hashFile(parityPath), originalFixture: fixturePath, completedSourceChanges: 72, seed: 1701, frames, actorsStarted: 0, buildBudgetMs: 60000, formalAdmission: false, scope: 'Completed source journey to ordinary native headless session and portable Player; no full solver state, UI window, physical audio or performance qualification' });

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-completed-authoring-journey', 'CURRENT_THREE_COMPLETED_SOURCE_JOURNEYS_HEADLESS_ONLY_NOT_R16_R17_FULL_ACCEPTANCE', seeds.map(seed => ({ id: `P88-02-C1/${seed.preset}/completed-source-native-and-portable-player`, async run() {
  const definition = prepareNativeProjectDefinition(seed.root, undefined, backend); const host = await NativeProjectSession.open(seed.root, resolve('target/debug/game-runtime.exe'), { observe: false, render: false, seed: 1701, compilerBackend: backend }); let native: any;
  try { for (let cycle = 0; cycle < 3; cycle++) { const receipt = await host.advance(frames.slice(cycle * 8, cycle * 8 + 8)); assert.equal(receipt.failure, null); } const observation = await host.observeNative(definition.command.components.map(([key]) => key)); native = normalize(observation.components.map(row => [row.key, row.component])); assert.equal(host.tick, 24); } finally { await host.close(); }
  const started = performance.now(), cpu = process.cpuUsage(), memoryBefore = process.memoryUsage();
  const built = await new StudioGameBuildService({ projectRoot: seed.root, runtimeExecutablePath: backend.imageInspectorExecutable, uiFontPath: backend.uiFontPath, engineVersion: '0.4.0-preview.1' }).execute('build.windows', { profile: 'development' }); const buildMs = performance.now() - started;
  assert(buildMs <= 60000); assert(!Object.keys(built.files).some(p => /\.(?:ts|js|mjs|cjs)$/iu.test(p) || /(?:AGENTS|\.aigame|\.ai[\/]|node_modules|electron)/iu.test(p)));
  const portable = join(out, seed.preset, 'portable'); cpSync(built.outputDirectory, portable, { recursive: true }); for (const [path, hash] of Object.entries(built.files)) assert.equal(hashFile(join(portable, path)), hash);
  const executable = join(portable, basename(built.executable)), cwd = join(out, seed.preset, 'empty-working-directory'); mkdirSync(cwd); const request = put(seed.preset + '-request.json', { ticks: 24, inputs: frames.map((frame, tick) => ({ tick, action: frame[0]!.action, value: frame[0]!.value })) }); const observedPath = join(out, seed.preset + '-player.json');
  const hidden = seed.root + '-temporarily-unavailable'; assert(hidden.startsWith(out + sep)); renameSync(seed.root, hidden);
  try { const child = spawnSync(executable, ['--observe-runtime', observedPath, '--request', request], { windowsHide: true, cwd, timeout: 60000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, PATH: join(process.env.SystemRoot!, 'System32'), TMP: cwd, TEMP: cwd } as unknown as NodeJS.ProcessEnv }); put(seed.preset + '-process.json', { exit: child.status, stdout: child.stdout, stderr: child.stderr, error: child.error?.message, executable, executableSha256: hashFile(executable), sourceUnavailable: true }); assert.equal(child.status, 0, child.stdout + child.stderr); } finally { renameSync(hidden, seed.root); }
  outputs.push(observedPath); const player = readJson<any>(observedPath); assert.equal(player.status, 'completed'); assert.equal(player.tick, 24); assert.deepEqual(normalize(player.components), native);
  rows.push({ preset: seed.preset, sourceChanges: 24, nativeComponents: native, player, build: built, buildMs, cpu: process.cpuUsage(cpu), memoryBefore, memoryAfter: process.memoryUsage(), sourceUnavailableDuringLaunch: true, wholeSolverStateComparison: 'NOT_RUN_UNSELECTED', windowAndDeviceQualification: 'NOT_RUN' });
  return { changes: 24, fixedTicksPerHost: 24, semanticComponentsMatched: native.length, buildMs, sourceUnavailableDuringPortableLaunch: true, wholeRuntimePerformanceQualification: 'NOT_RUN' };
} })), [...new Set([process.argv[1]!, parityPath, fixturePath, observationsPath, preactor, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), ...seeds.flatMap(s => s.files), 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf'])], () => [...outputs, put('observations.json', rows)]);
