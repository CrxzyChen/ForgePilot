import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  NativeCompileCacheOwner,
  NATIVE_COMPILE_CACHE_LIMITS,
} from '../../studio/runtime-host/native-compile-cache.ts';
import { startPreviewProcess } from '../../studio/runtime-host/adapters/preview-process.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r17-managed-cache-lifecycle');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const rows: unknown[] = [];
async function owner(name: string) {
  const storage = join(out, name);
  mkdirSync(storage);
  const cache = await NativeCompileCacheOwner.open(`fixture:${name}`, storage);
  assert.equal(cache.snapshot().available, true);
  return cache;
}
const worker = join(out, 'worker.mjs'),
  modulePath = join(out, 'value.mjs');
writeFileSync(modulePath, 'export const value = 17;\n');
writeFileSync(
  worker,
  `import {getCompileCacheDir} from 'node:module';
import {value} from './value.mjs';
process.once('message', ({mode}) => {
  if (mode === 'hang') { setInterval(()=>{},1000); return; }
  if (mode === 'crash') { process.exit(3); }
  if (mode === 'protocol') { process.send(null,()=>process.disconnect()); return; }
  if (mode === 'error') { process.send({type:'error',code:'FIXTURE_ERROR'},()=>process.disconnect()); return; }
  if (mode === 'output') { process.stderr.write('x'.repeat(20000)); setInterval(()=>{},1000); return; }
  process.send({type:'result',result:{value,directory:getCompileCacheDir()??null}},()=>process.disconnect());
});\n`,
);
type Reply = { value: number; directory: string | null };
const execute = (
  cache: Parameters<typeof startPreviewProcess>[1]['compileCache'],
  mode = 'ok',
  signal?: AbortSignal,
) =>
  startPreviewProcess<Reply>(
    { mode },
    {
      compileCache: cache,
      workerUrl: pathToFileURL(worker),
      validInput: true,
      signal,
      timeoutMs: mode === 'hang' ? 100 : 3000,
      matches: (r) =>
        r !== null && typeof r === 'object' && typeof r.value === 'number',
      error: (code, message) => Object.assign(Error(message), { code }),
      decodeError: (r) =>
        r.code === 'FIXTURE_ERROR'
          ? Object.assign(Error('fixture error'), { code: r.code })
          : undefined,
    },
  );
async function success(cache: NativeCompileCacheOwner) {
  const task = execute(cache);
  try {
    const reply = await task.result;
    rows.push(reply);
    return reply;
  } finally {
    await task.closed;
  }
}
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-managed-cache-lifecycle',
  'CURRENT_NATIVE_CACHE_FUNCTIONAL_AND_RETAINED_CAPACITY',
  [
    {
      id: 'fresh-native-workers-observe-current-source-with-restored-mtime',
      async run() {
        const cache = await owner('source');
        const first = await success(cache);
        assert.equal(first.value, 17);
        assert(first.directory);
        assert.equal((await success(cache)).value, 17);
        const prior = statSync(modulePath);
        try {
          writeFileSync(modulePath, 'export const value = 29;\n');
          utimesSync(modulePath, prior.atime, prior.mtime);
          assert.equal(statSync(modulePath).size, prior.size);
          assert.equal((await success(cache)).value, 29);
        } finally {
          writeFileSync(modulePath, 'export const value = 17;\n');
          utimesSync(modulePath, prior.atime, prior.mtime);
        }
        assert.equal((await success(cache)).value, 17);
        const receipt = cache.snapshot();
        assert.equal(receipt.activeProducers, 0);
        assert.equal(receipt.retention, 'WITHIN_BUDGET');
        return {
          freshWorkers: 4,
          sameSizeMtimeRestored: true,
          receipt,
          cacheHits: 'NOT_INSTRUMENTED',
        };
      },
    },
    {
      id: 'corrupt-native-cache-reexecutes-real-source',
      async run() {
        const cache = await owner('corrupt');
        const reply = await success(cache);
        assert(reply.directory);
        const entries = readdirSync(reply.directory);
        assert(entries.length > 0);
        for (const entry of entries)
          writeFileSync(join(reply.directory, entry), 'corrupted-cache');
        assert.equal((await success(cache)).value, 17);
        return { corruptedFiles: entries.length, currentValue: 17 };
      },
    },
    {
      id: 'overlapping-leases-defer-pruning-and-release-is-idempotent',
      async run() {
        const cache = await owner('overlap');
        const first = cache.lease()!,
          second = cache.lease()!;
        const generation = join(cache.directory, 'v24.0.0-x64-12345678');
        mkdirSync(generation);
        const file = join(generation, '12345678');
        writeFileSync(
          file,
          Buffer.alloc(NATIVE_COMPILE_CACHE_LIMITS.bytes + 1),
        );
        assert.equal(cache.snapshot().retention, 'UNSETTLED');
        await first.release();
        await first.release();
        assert.equal(cache.snapshot().activeProducers, 1);
        assert(statSync(file).size > NATIVE_COMPILE_CACHE_LIMITS.bytes);
        const closing = second.release();
        assert.equal(cache.lease(), undefined);
        await closing;
        assert.equal(cache.snapshot().retainedBytes, 0);
        assert.equal(cache.snapshot().retainedFiles, 0);
        assert.equal(cache.snapshot().activeProducers, 0);
        return cache.snapshot();
      },
    },
    {
      id: 'inclusive-retained-byte-and-file-boundaries',
      async run() {
        const cache = await owner('boundaries');
        const lease = cache.lease()!,
          generation = join(cache.directory, 'v24.0.0-x64-12345678');
        mkdirSync(generation);
        for (let i = 0; i < NATIVE_COMPILE_CACHE_LIMITS.files; i++)
          writeFileSync(
            join(generation, i.toString(16).padStart(8, '0')),
            Buffer.alloc(8192),
          );
        await lease.release();
        assert.equal(
          cache.snapshot().retainedBytes,
          NATIVE_COMPILE_CACHE_LIMITS.bytes,
        );
        assert.equal(
          cache.snapshot().retainedFiles,
          NATIVE_COMPILE_CACHE_LIMITS.files,
        );
        const second = cache.lease()!;
        const newest = join(generation, 'ffffffff');
        writeFileSync(newest, 'x');
        utimesSync(newest, new Date('2030-01-01'), new Date('2030-01-01'));
        await second.release();
        assert.equal(cache.snapshot().retainedFiles, 1024);
        assert.equal(cache.snapshot().removedFiles, 1);
        assert.equal(readFileSync(newest, 'utf8'), 'x');
        return cache.snapshot();
      },
    },
    {
      id: 'unknown-content-disables-cache-and-preserves-evidence',
      async run() {
        const cache = await owner('unknown');
        const lease = cache.lease()!;
        const unknown = join(cache.directory, 'user-owned.txt');
        writeFileSync(unknown, 'keep');
        await lease.release();
        assert.equal(cache.snapshot().available, false);
        assert.equal(cache.lease(), undefined);
        assert.equal(readFileSync(unknown, 'utf8'), 'keep');
        const task = execute(cache);
        try {
          const result = await task.result;
          assert.equal(result.value, 17);
          assert.equal(result.directory, null);
        } finally {
          await task.closed;
        }
        return cache.snapshot();
      },
    },
    {
      id: 'pre-cancel-admission-does-not-acquire-lease',
      async run() {
        let leases = 0;
        const abort = new AbortController();
        abort.abort();
        const task = execute(
          {
            lease() {
              leases++;
              return undefined;
            },
          },
          'ok',
          abort.signal,
        );
        await assert.rejects(task.result, { code: 'CANCELLED' });
        await task.closed;
        assert.equal(leases, 0);
        assert.equal(task.started, false);
        return { leases, started: task.started };
      },
    },
    ...(['hang', 'crash', 'protocol', 'error', 'output'] as const).map(
      (mode) => ({
        id: `${mode}-closes-cache-lease-and-preserves-error`,
        async run() {
          const cache = await owner(mode);
          const task = execute(cache, mode);
          const code = {
            hang: 'TIMEOUT',
            crash: 'PROCESS_FAILED',
            protocol: 'PROTOCOL',
            error: 'FIXTURE_ERROR',
            output: 'OUTPUT_LIMIT',
          }[mode];
          await assert.rejects(task.result, { code });
          await task.closed;
          const receipt = cache.snapshot();
          assert.equal(receipt.activeProducers, 0);
          assert.equal(receipt.maintenance, false);
          const files = readdirSync(cache.directory, {
            recursive: true,
            withFileTypes: true,
          })
            .filter((e) => e.isFile())
            .map((e) => join(e.parentPath, e.name));
          const preserved = Object.fromEntries(
            files.map((p) => [p, hashFile(p)]),
          );
          if (receipt.available)
            assert.equal(receipt.retention, 'WITHIN_BUDGET');
          else {
            // Node may leave an unfinished temporary cache file when killed. The
            // frozen owner policy preserves unknown content and disables caching.
            assert.equal(receipt.retention, 'UNAVAILABLE');
            assert.equal(receipt.reason, 'Unknown native cache file');
            assert(files.some((p) => /[a-f0-9]{8}\.[A-Za-z0-9]+$/u.test(p)));
          }
          const recovered = await success(cache);
          assert.equal(recovered.value, 17);
          if (!receipt.available) {
            assert.equal(recovered.directory, null);
            for (const [path, hash] of Object.entries(preserved))
              assert.equal(hashFile(path), hash);
          }
          return {
            code,
            recovery: true,
            receipt,
            interruptedFilesPreserved: !receipt.available,
          };
        },
      }),
    ),
  ],
  [
    process.argv[1]!,
    worker,
    modulePath,
    process.execPath,
    'package-lock.json',
    'scripts/engine/evidence.ts',
    'studio/runtime-host/native-compile-cache.ts',
    'studio/runtime-host/adapters/preview-process.ts',
    'docs/design/R17-MANAGED-NATIVE-COMPILE-CACHE-v1.json',
  ],
  () => {
    const path = join(out, 'observations.json');
    writeFileSync(
      path,
      JSON.stringify(
        { rows, qualification: 'NOT_RUN', formalAdmission: false },
        null,
        2,
      ),
    );
    return [path];
  },
);
