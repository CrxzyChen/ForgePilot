import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { startPreviewProcess } from '../../studio/runtime-host/adapters/preview-process.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r17-native-cache-adapter-baseline'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const directory = join(out, 'owned-cache'); mkdirSync(directory);
const worker = join(out, 'worker.mjs'); writeFileSync(worker, "import {getCompileCacheDir} from 'node:module'; process.once('message', ({requestId}) => process.send({type:'result',result:{requestId,directory:getCompileCacheDir()??null}},()=>process.disconnect()));\n");
const observations: unknown[] = [];
const observationPath = join(out, 'observations.json');
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-native-cache-adapter', 'ACTUAL_TRUSTED_PREVIEW_ADAPTER_NATIVE_CACHE_ENV_AND_CLOSE_PORT', [{ id: 'trusted-preview-cache-lease-reaches-actual-native-worker', async run() {
  let leases = 0, releases = 0;
  // Trusted internal port fixture, never a project/tool payload. No cache owner is
  // fabricated: this case isolates only the existing adapter's env/close port.
  const compileCache = { lease() { leases++; return { directory, async release() { releases++; } }; } };
  const options = { compileCache, workerUrl: pathToFileURL(worker), validInput: true, matches: (r: { requestId: string; directory: string | null }) => r.requestId === 'cache-baseline', error: (suffix: string, message: string) => Object.assign(Error(message), { code: suffix }), decodeError: () => undefined };
  const task = startPreviewProcess<{ requestId: string; directory: string | null }>({ requestId: 'cache-baseline' }, options);
  const result = await task.result; await task.closed;
  observations.push({ result, leases, releases, actualFreshNativeWorker: true }); writeFileSync(observationPath, JSON.stringify(observations, null, 2));
  assert(result.directory); assert(result.directory.startsWith(directory)); assert.equal(leases, 1); assert.equal(releases, 1);
  return observations[0];
} }], [process.argv[1]!, worker, 'docs/design/R17-MANAGED-NATIVE-COMPILE-CACHE-v1.json', 'package-lock.json', process.execPath, ...Object.keys(deps.metafile!.inputs)], () => [observationPath]);
