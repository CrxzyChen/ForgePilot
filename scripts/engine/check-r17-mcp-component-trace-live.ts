import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { handleRuntimeBrokerRequest } from '../../studio/electron/runtime-broker-http.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA } from '../../studio/server/mcp-runtime-trace.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

type Prepared = { applicationRoot: string; runtimeExecutable: string; sources: Record<string, string>; copied: Record<string, string>; hashes: Record<string, string> };
type Summary = { tick: number; sessionId: string; generation: number };
type Trace = Summary & { observation: { tick: number; components: unknown[] }; traceId: string };
const preparedPath = process.argv[2]!; assert(preparedPath); const prepared = readJson<Prepared>(preparedPath);
for (const [p, hash] of Object.entries({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(p), hash, p);
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath), seed = fixture.presets.find(p => p.preset === '2d')!;
for (const [p, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), hash);
const base = resolve('artifacts/engine-functional/r17-mcp-component-trace-live'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-')), root = join(out, 'owned-project'); cpSync(seed.root, root, { recursive: true });
const artifacts: string[] = [];
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, outdir: join(out, 'unused'), logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-01-mcp-component-trace-live', 'ACTUAL_BUNDLED_CONNECTED_AND_STANDALONE_TRACE', [{
  id: 'P89-01-C4/connected-owner-selection-and-discovery', async run() {
    const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: join(prepared.applicationRoot, 'bin/kernelctl.exe'), worldRuntimePath: join(prepared.applicationRoot, 'bin/game-runtime.exe'), playerExecutablePath: join(prepared.applicationRoot, 'bin/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
    const token = randomUUID(); let requests = 0;
    const server = createServer((req, res) => { requests++; void handleRuntimeBrokerRequest({ token, activeRoot: () => root, owner: () => registry }, req, res); });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done)); const address = server.address(); assert(address && typeof address === 'object');
    const connection = { url: `http://127.0.0.1:${address.port}/v1/asset-tools`, token };
    const client = nativeMcpClient(root, connection, prepared.runtimeExecutable, engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', connection));
    const raw: Record<string, unknown> = {};
    try {
      const list = await client.listTools(); const schema = list.tools.find(t => t.name === 'runtime.read_trace')!.inputSchema;
      assert.deepEqual((schema.properties as Record<string, unknown>).components, MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA); raw.connectedSchema = schema;
      const start = await client.call<Summary>('runtime.run', { ticks: 1, seed: 1701, continuous: false }); assert.equal(start.tick, 1);
      const key = { object: 'fixture:ui', component: 'fixture:ui-state' };
      const direct = (await registry.executeAsync('runtime.read_trace', { components: [key] })).data as Trace;
      const selected = await client.call<Trace>('runtime.read_trace', { components: [key] }); assert.equal(selected.observation.components.length, 1); assert.deepEqual(selected.observation.components, direct.observation.components);
      raw.direct = direct; raw.selected = selected;
      const maximum = await client.call<Trace>('runtime.read_trace', { components: Array.from({ length: 256 }, () => key) }); assert.equal(maximum.observation.components.length, 256); raw.maximum = maximum;
      const invalid = [Array.from({ length: 257 }, () => key), [{ object: 'pointer', component: 'fixture:c' }], [{ ...key, index: 0 }]];
      const beforeInvalid = requests;
      for (const components of invalid) {
        const rejected = await client.call<{ code: string }>('runtime.read_trace', { components }, true); assert.equal(rejected.code, 'NATIVE_OBSERVATION_INPUT');
      }
      assert.equal(requests, beforeInvalid); raw.invalidNoNetwork = invalid.length;
      const summary = await client.call<Trace>('runtime.read_trace', { components: [key], section: 'summary' }); raw.summary = summary;
      const stale = await client.call<{ code: string }>('runtime.read_trace', { components: [key], expectedTraceId: 'trace:wrong' }, true); assert.equal(stale.code, 'RUNTIME_TRACE_CHANGED'); raw.staleRejected = true;
      const status = await client.call<Trace>('runtime.read_trace', {}); assert.equal(status.observation.components.length, 0); assert.equal(status.tick, start.tick); raw.statusOnly = status;
      const standalone = nativeMcpClient(root, undefined, prepared.runtimeExecutable, engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null));
      try { const tools = await standalone.listTools(); const independent = tools.tools.find(t => t.name === 'runtime.read_trace')!.inputSchema; assert.deepEqual((independent.properties as Record<string, unknown>).components, MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA); raw.standaloneSchema = independent; }
      finally { await standalone.close(); }
      raw.stop = await client.call('runtime.stop', {}); raw.sourceUnchanged = Object.entries(seed.sourceHashes).every(([p, hash]) => hashFile(join(root, p)) === hash); assert(raw.sourceUnchanged);
      return { selectedValues: 1, exactLimit: 256, invalidBeforeNetwork: 3, schemaModes: 2, tickUnchanged: 1, staleTraceRejected: true, sourceUnchanged: true, qualification: 'NOT_RUN' };
    } finally {
      try { await client.close(); } finally { await registry.executeAsync('runtime.stop'); registry.dispose(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())); }
      const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify({ ...raw, requests, qualification: 'NOT_RUN', formalAdmission: false }, null, 2)); artifacts.push(path);
    }
  },
}], ['docs/design/R17-MCP-COMPONENT-TRACE-v1.json', preparedPath, fixturePath, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...Object.keys(seed.sourceHashes).map(p => join(root, p))], () => artifacts);
