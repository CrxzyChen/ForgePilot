import assert from 'node:assert/strict';
import fs, {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const delivery =
  'artifacts/engine-functional/R16/public-audio2-delivery/run-9XtZaK/result.json';
const receipt = JSON.parse(readFileSync(delivery, 'utf8'));
for (const [path, hash] of Object.entries({
  ...receipt.hashes,
  ...receipt.artifactHashes,
}))
  assert.equal(hashFile(path), hash, path);
const source = dirname(
  receipt.cases.find(
    (c: { id: string }) => c.id === 'ordinary-project10-mixed-sdk-player15',
  ).details.package,
);
mkdirSync('artifacts/engine-functional/r16-workspace-json-diagnostics', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-workspace-json-diagnostics/run-'),
);
const root = join(out, 'project');
cpSync(source, root, { recursive: true });
const target = join(root, 'diagnostic-neutral.json');
const valid = JSON.stringify({
  values: Array.from({ length: 2048 }, (_, i) => ({
    id: i,
    text: '中立诊断'.repeat(24),
  })),
});
writeFileSync(target, valid);
const fixtureTime = new Date(1700000000000);
utimesSync(target, fixtureTime, fixtureTime);
const registry = new StudioCommandRegistry(
  { projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') },
  'memory',
);
const artifacts: string[] = [];
const save = (name: string, value: unknown) => {
  const p = join(out, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2));
  artifacts.push(p);
};
const row = () =>
  registry.snapshot().files.find((f) => f.path === 'diagnostic-neutral.json');
function countWholeReads<T>(run: () => T) {
  const original = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = new Proxy(original, {
    apply(fn, receiver, args) {
      if (typeof args[0] === 'string' && resolve(args[0]) === target) reads++;
      return Reflect.apply(fn, receiver, args);
    },
  });
  syncBuiltinESMExports();
  try {
    return { value: run(), reads };
  } finally {
    fs.readFileSync = original;
    syncBuiltinESMExports();
  }
}
type Cache = {
  read(path: string): number;
  retain(paths: ReadonlySet<string>): void;
  dispose(): void;
  work: {
    entries: number;
    keyCodeUnits: number;
    scratchBytes: number;
    fullReads: number;
    hashBytes: number;
  };
};
const cacheModule = resolve('studio/workspace/workspace-json-diagnostics.ts');
try {
  await runEngineGate(
    'R16',
    'r16-game-ui-audio/1',
    baseline
      ? 'workspace-json-diagnostics-baseline'
      : 'workspace-json-diagnostics',
    baseline
      ? 'BASELINE'
      : 'ACTUAL_REGISTRY_JSON_SYNTAX_REUSE_NOT_RSS_QUALIFICATION',
    [
      {
        id: 'actual-registry24-unchanged-snapshots-avoid-whole-JSON-rereads',
        run() {
          const warm = row();
          assert(warm);
          assert.equal(warm.diagnosticCount, 0);
          const measured = countWholeReads(() =>
            Array.from({ length: 24 }, row),
          );
          assert(
            measured.value.every(
              (value) => JSON.stringify(value) === JSON.stringify(warm),
            ),
          );
          save('unchanged', {
            snapshots: 24,
            wholeReads: measured.reads,
            bytes: Buffer.byteLength(valid),
            file: warm,
          });
          assert.equal(
            measured.reads,
            0,
            'Unchanged file syntax caused repeated full-document allocations',
          );
          return { snapshots: 24, wholeReads: measured.reads };
        },
      },
      {
        id: 'same-size-same-mtime-tamper-delete-recreate-observed',
        run() {
          const before = statSync(target);
          try {
            writeFileSync(target, '!' + valid.slice(1));
            utimesSync(target, before.atime, before.mtime);
            assert.equal(statSync(target).size, before.size);
            assert.equal(statSync(target).mtimeMs, before.mtimeMs);
            assert.equal(row()?.diagnosticCount, 1);
            writeFileSync(target, valid);
            utimesSync(target, before.atime, before.mtime);
            assert.equal(row()?.diagnosticCount, 0);
            unlinkSync(target);
            assert.equal(row(), undefined);
            writeFileSync(target, valid);
            utimesSync(target, before.atime, before.mtime);
            assert.equal(row()?.diagnosticCount, 0);
            return {
              sameMetadataTamper: true,
              restored: true,
              deleted: true,
              recreated: true,
            };
          } finally {
            writeFileSync(target, valid);
            utimesSync(target, before.atime, before.mtime);
          }
        },
      },
      {
        id: 'owner-capacity-key-budget-pruning-failure-and-disposal',
        async run() {
          assert(
            existsSync(cacheModule),
            'NOT_IMPLEMENTED: bounded JSON syntax owner',
          );
          const cacheApi = (await import(pathToFileURL(cacheModule).href)) as {
            WorkspaceJsonDiagnostics: new (options?: {
              maxEntries?: number;
              maxKeyCodeUnits?: number;
            }) => Cache;
          };
          const files = ['a.json', 'b.json', 'c.json'].map((p) => join(out, p));
          for (const p of files) writeFileSync(p, '{"valid":true}');
          artifacts.push(...files);
          const cache = new cacheApi.WorkspaceJsonDiagnostics({
            maxEntries: 2,
            maxKeyCodeUnits: 4096,
          });
          for (const p of files) assert.equal(cache.read(p), 0);
          assert.equal(cache.work.entries, 2);
          assert(cache.work.keyCodeUnits <= 4096);
          const reads = cache.work.fullReads;
          assert.equal(cache.read(files[0]!), 0);
          assert.equal(cache.work.fullReads, reads + 1);
          const hitReads = cache.work.fullReads,
            hashed = cache.work.hashBytes;
          assert.equal(cache.read(files[0]!), 0);
          assert.equal(cache.work.fullReads, hitReads);
          assert(cache.work.hashBytes > hashed);
          assert.throws(() => cache.read(join(out, 'missing.json')));
          assert(cache.work.entries <= 2);
          cache.retain(new Set([files[0]!]));
          assert.equal(cache.work.entries, 1);
          const tiny = new cacheApi.WorkspaceJsonDiagnostics({
            maxEntries: 2,
            maxKeyCodeUnits: 1,
          });
          assert.equal(tiny.read(files[0]!), 0);
          assert.equal(tiny.work.entries, 0);
          tiny.dispose();
          cache.dispose();
          cache.dispose();
          assert.equal(cache.work.entries, 0);
          assert.equal(cache.work.keyCodeUnits, 0);
          assert.equal(cache.work.scratchBytes, 0);
          assert.throws(() => cache.read(files[0]!));
          return {
            maximumEntries: 2,
            keyBudget: true,
            liveByteHash: true,
            pruning: true,
            disposal: true,
          };
        },
      },
    ],
    [
      process.argv[1]!,
      delivery,
      'studio/workspace/studio-command-registry.ts',
      'studio/workspace/studio-language-service.ts',
      'docs/testing/R16-WORKSPACE-JSON-DIAGNOSTICS.json',
      target,
      ...(existsSync(cacheModule) ? [cacheModule] : []),
    ],
    () => artifacts,
  );
} finally {
  registry.dispose();
}
