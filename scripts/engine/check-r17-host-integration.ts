import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import type { NativeComponentObservation, NativeObservationKey } from '../../studio/resource-validation/native-component-observation.ts';
import { envelopeClient } from './r17-launcher-envelope-client.mjs';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

type Profile = { sourceJourney: string; preparedDelivery: string; playerBuild: string; presets: string[]; paths: string[]; dimensions: Record<string, string> };
type Prepared = { applicationRoot: string; runtimeExecutable: string; sources: Record<string, string>; copied: Record<string, string>; hashes: Record<string, string> };
type Summary = { sessionId: string; generation: number; tick: number; nativeInputRecording?: unknown };
type Trace = Summary & { observation: NativeComponentObservation };
type Component = NativeComponentObservation['components'][number]['component'];
type Player = { status: string; tick: number; components: Array<[NativeObservationKey, Component]> };
type Raw = Record<string, unknown> & Partial<{ sdk: NativeComponentObservation; studio: Trace; mcp: Trace; player: Player }>;

const profilePath = process.argv[3] ?? 'docs/testing/R17-HOST-INTEGRATION-v1.json', profile = readJson<Profile>(profilePath);
const preparedPath = process.argv[2] ?? profile.preparedDelivery;
const prior = readJson<{ hashes: Record<string, string> }>(profile.sourceJourney), prepared = readJson<Prepared>(preparedPath), playerBuild = readJson<{ executableSha256: string; sourceHashes: Record<string, string> }>(profile.playerBuild);
const base = resolve('artifacts/engine-functional/r17-host-integration'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];
const put = (name: string, value: unknown) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
for (const [p, hash] of Object.entries<string>({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(p), hash, p);
const player = join(prepared.applicationRoot, 'bin/ai-game-player.exe'), world = join(prepared.applicationRoot, 'bin/game-runtime.exe');
assert.equal(hashFile(player), playerBuild.executableSha256);
const allowedDrift = new Map([
  [resolve('crates/player/src/animation_revision_test.rs'), 'Verified cfg(test)-only module; excluded from this Release binary, original tests unqualified.'],
  [resolve('studio/capabilities/game-sdk-description.ts'), 'Current host TypeScript descriptor, not a Rust executable source.'],
]);
assert(/#\[cfg\(test\)\]\r?\nmod animation_revision_test;/.test(readFileSync('crates/player/src/main.rs', 'utf8')));
const drift = [];
for (const [p, hash] of Object.entries<string>(playerBuild.sourceHashes)) {
  if (hashFile(p) !== hash) { assert(allowedDrift.has(resolve(p)), p); drift.push({ path: p, recorded: hash, current: hashFile(p), applicability: allowedDrift.get(resolve(p)) }); }
}
const backend = { imageInspectorExecutable: player, uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const seeds = profile.presets.map((preset: string) => {
  const script = Object.keys(prior.hashes).find(p => p.replaceAll('\\', '/').endsWith(`/${preset}/completed-source/scripts/neutral.ts`)); assert(script);
  const source = resolve(script, '../..');
  const files = Object.entries<string>(prior.hashes).filter(([p]) => resolve(p).startsWith(source + sep));
  assert(files.length > 10);
  for (const [p, hash] of files) assert.equal(hashFile(p), hash, p);
  const roots = Object.fromEntries(['sdk', 'studio', 'mcp'].map(role => {
    const root = join(out, preset, role); mkdirSync(root, { recursive: true });
    for (const [p] of files) { const target = join(root, relative(source, p)); mkdirSync(dirname(target), { recursive: true }); copyFileSync(p, target); }
    return [role, root];
  }));
  return { preset, source, files, roots };
});
const sourceRows = seeds.flatMap((s) => Object.values<string>(s.roots).flatMap(root => s.files.map(([p, hash]: [string, string]) => [join(root, relative(s.source, p)), hash] as [string, string])));
const frames = Array.from({ length: 24 }, (_, tick) => tick === 0 ? [] : [{ action: 'input:neutral', phase: 'value' as const, value: tick % 5 }]);
const normalize = (entries: Array<[NativeObservationKey, Component]>) => entries.map(([key, component]): [string, Component] => [JSON.stringify(key), component]).sort(([a], [b]) => a.localeCompare(b));
const guard = (s: Summary) => ({ sessionId: s.sessionId, generation: s.generation, expectedTick: s.tick });
const preactor = put('preactor.json', { profile: profilePath, prepared: preparedPath, sourceJourney: profile.sourceJourney, playerBuild: profile.playerBuild, drift, worldSha256: hashFile(world), playerSha256: hashFile(player), frames, actorsStarted: 0, sourceRows, dimensions: profile.dimensions, formalAdmission: false });
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, outdir: join(out, 'unused'), logLevel: 'silent' });

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-01-host-integration', 'CURRENT_HOST_SEMANTIC_BASELINE_NOT_GUI_OR_FULL_P89', seeds.map((seed) => ({
  id: `P89-01-C1/${seed.preset}/sdk-studio-mcp-portable`, async run() {
    const raw: Raw = { preset: seed.preset, paths: profile.paths, frames, sourceChanges: 24, qualification: 'NOT_RUN', formalAdmission: false };
    try {
    const definition = prepareNativeProjectDefinition(seed.roots.sdk, undefined, backend);
    const keys = definition.command.components.map(([key]) => key);
    const host = await NativeProjectSession.open(seed.roots.sdk, world, { observe: false, render: false, seed: 1701, compilerBackend: backend });
    try {
      for (let i = 0; i < 24; i += 8) { const r = await host.advance(frames.slice(i, i + 8)); assert.equal(r.failure, null); }
      raw.sdk = await host.observeNative(keys); assert.equal(raw.sdk.tick, 24); assert.equal(raw.sdk.failed, false);
    } finally { await host.close(); raw.sdkClosed = true; }
    const expected = normalize(raw.sdk.components.map((r) => [r.key, r.component]));
    const registry = new StudioCommandRegistry({ projectRoot: seed.roots.studio, kernelCliPath: join(prepared.applicationRoot, 'bin/kernelctl.exe'), worldRuntimePath: world, playerExecutablePath: player, uiFontPath: backend.uiFontPath });
    const call = async <T = Summary>(name: string, args: Record<string, unknown> = {}): Promise<T> => (await registry.executeAsync(name, args)).data as T;
    try {
      let s = await call('runtime.start', { ticks: 1, continuous: false, seed: 1701 }); const initial = guard(s);
      assert.equal(s.nativeInputRecording, undefined);
      for (let tick = 1; tick < 24; tick++) {
        registry.execute('runtime.input', { action: 'input:neutral', value: tick % 5, source: 'automation' });
        s = await call('runtime.advance_ticks', { ...guard(s), ticks: 1 });
      }
      await assert.rejects(call('runtime.advance_ticks', { ...initial, ticks: 1 }), { code: 'RUNTIME_CHECKPOINT_CONFLICT' });
      raw.studio = await call<Trace>('runtime.read_trace', { components: keys }); raw.studioStaleRejected = true;
      assert.equal(raw.studio.tick, 24); assert.equal(raw.studio.observation.failed, false);
      assert.deepEqual(normalize(raw.studio.observation.components.map((r) => [r.key, r.component])), expected);
    } finally { try { raw.studioStopped = await call('runtime.stop'); } finally { registry.dispose(); } }
    const transcript = join(out, seed.preset + '-mcp.jsonl'), client = envelopeClient(seed.roots.mcp, transcript, prepared); let id = 0;
    const mcp = async <T = Summary>(name: string, args: Record<string, unknown> = {}) => { const reply = await client.call(name, args, ++id) as { result: { isError: boolean; structuredContent: T } }; return reply.result; };
    try {
      const started = await mcp('runtime.run', { ticks: 1, continuous: false, seed: 1701 }); assert.equal(started.isError, false);
      let s = started.structuredContent; const initial = guard(s); assert.equal(s.nativeInputRecording, undefined);
      for (let tick = 1; tick < 24; tick++) {
        assert.equal((await mcp('runtime.input', { action: 'input:neutral', value: tick % 5, source: 'automation' })).isError, false);
        const advanced = await mcp('runtime.advance_ticks', { ...guard(s), ticks: 1 }); assert.equal(advanced.isError, false); s = advanced.structuredContent;
      }
      const stale = await mcp<{ code: string }>('runtime.advance_ticks', { ...initial, ticks: 1 }); assert.equal(stale.isError, true); assert.equal(stale.structuredContent.code, 'RUNTIME_CHECKPOINT_CONFLICT');
      for (const components of [Array.from({ length: 257 }, () => keys[0]), [{ object: 'pointer', component: 'fixture:x' }], [{ ...keys[0], index: 0 }]]) {
        const rejected = await mcp<{ code: string }>('runtime.read_trace', { components });
        assert.equal(rejected.isError, true); assert.equal(rejected.structuredContent.code, 'NATIVE_OBSERVATION_INPUT');
      }
      const status = await mcp<Trace>('runtime.read_trace'); assert.equal(status.isError, false); assert.equal(status.structuredContent.observation.components.length, 0);
      const summary = await mcp('runtime.read_trace', { components: keys, section: 'summary' }); assert.equal(summary.isError, false);
      raw.mcpSelectionNegatives = 3; raw.statusOnlyPreserved = true; raw.projectionQuerySeparated = true;
      const trace = await mcp<Trace>('runtime.read_trace', { components: keys }); assert.equal(trace.isError, false); raw.mcp = trace.structuredContent; raw.mcpStaleRejected = true;
      assert.equal(raw.mcp.tick, 24); assert.equal(raw.mcp.observation.failed, false);
      assert.deepEqual(normalize(raw.mcp.observation.components.map((r) => [r.key, r.component])), expected);
    } finally {
      try { raw.mcpStopped = await mcp('runtime.stop'); } finally { await client.close(); raw.mcpClosed = true; }
      for (const p of [transcript, transcript + '-launch.json']) if (existsSync(p)) artifacts.push(p);
    }
    const built = await new StudioGameBuildService({ projectRoot: seed.roots.sdk, runtimeExecutablePath: player, uiFontPath: backend.uiFontPath, engineVersion: '0.4.0-preview.1' }).execute('build.windows', { profile: 'development' });
    assert(!Object.keys(built.files).some(p => /\.(?:ts|js|mjs|cjs)$/iu.test(p) || /(?:AGENTS|\.aigame|node_modules|electron)/iu.test(p)));
    const portable = join(out, seed.preset, 'portable'); cpSync(built.outputDirectory, portable, { recursive: true });
    for (const [p, hash] of Object.entries(built.files)) { assert.equal(hashFile(join(portable, p)), hash); artifacts.push(join(portable, p)); }
    const request = put(seed.preset + '-player-request.json', { ticks: 24, inputs: frames.flatMap((frame, tick) => frame.map(i => ({ tick, action: i.action, value: i.value }))) });
    const observed = join(out, seed.preset + '-player.json'), cwd = join(out, seed.preset, 'empty-cwd'); mkdirSync(cwd);
    const hidden = seed.roots.sdk + '-unavailable'; assert(resolve(hidden).startsWith(out + sep) && resolve(seed.roots.sdk).startsWith(out + sep));
    renameSync(seed.roots.sdk, hidden);
    try {
      const child = spawnSync(join(portable, basename(built.executable)), ['--observe-runtime', observed, '--request', request], { cwd, windowsHide: true, timeout: 60000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, env: { NODE_ENV: 'production', SystemRoot: process.env.SystemRoot!, WINDIR: process.env.WINDIR!, PATH: join(process.env.SystemRoot!, 'System32'), TEMP: cwd, TMP: cwd } });
      raw.playerProcess = { exitCode: child.status, signal: child.signal, error: child.error?.message ?? null, stdout: child.stdout, stderr: child.stderr, sourceUnavailable: !existsSync(seed.roots.sdk) }; assert.equal(child.status, 0, child.stderr);
    } finally { renameSync(hidden, seed.roots.sdk); }
    raw.player = readJson<Player>(observed); artifacts.push(observed); assert.equal(raw.player.status, 'completed'); assert.equal(raw.player.tick, 24); assert.deepEqual(normalize(raw.player.components), expected);
    raw.build = built; raw.componentCount = expected.length; raw.sourceUnchanged = seed.files.every(([p, hash]: [string, string]) => Object.values<string>(seed.roots).every(root => hashFile(join(root, relative(seed.source, p))) === hash)); assert(raw.sourceUnchanged);
    raw.dimensions = { functional: 'PASS_SCOPED_COMPONENT_HOST_PARITY', workloadCapacity: 'NOT_RUN', performance: 'NOT_RUN', diagnostic: 'RECORDED' };
    return { components: expected.length, paths: 4, ticksPerPath: 24, sourceChanges: 24, committedInputsPerPath: 23, staleGuardsRejected: 2, sourceUnchanged: true, portableSourceUnavailable: true, guiGpuPhysicalAudio: 'NOT_RUN', wholeSolverOrPrivateScriptState: 'NOT_RUN', formalAdmission: false };
    } catch (error) { raw.error = error instanceof Error ? error.stack : String(error); throw error; }
    finally { put(seed.preset + '-observations.json', raw); }
  },
})), [...new Set([profilePath, 'docs/design/R17-MCP-COMPONENT-TRACE-v1.json', profile.sourceJourney, preparedPath, profile.playerBuild, preactor, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...seeds.flatMap((s) => s.files.map(([p]: [string, string]) => p)), ...sourceRows.map(([p]: [string, string]) => p)])], () => artifacts);
