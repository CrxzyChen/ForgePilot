import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeCompileCacheOwner } from '../../studio/runtime-host/native-compile-cache.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r17-cache-ownership');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const fixtures: string[] = [];
function fixture(name: string) {
  const storage = join(out, name);
  mkdirSync(storage);
  const endpoint = `fixture:${name}`,
    identity = createHash('sha256').update(endpoint).digest('hex');
  const root = join(storage, `fp-node-code-${identity.slice(0, 24)}`);
  const expected = JSON.stringify({ version: 1, endpointHash: identity });
  return { storage, endpoint, root, expected };
}
function protectedFile(storage: string, name: string, content: string) {
  const path = join(storage, name);
  writeFileSync(path, content);
  fixtures.push(path);
  return path;
}
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-cache-ownership',
  process.argv.includes('--baseline')
    ? 'BASELINE'
    : 'CURRENT_OWNERSHIP_AND_RECOVERY_BOUNDARIES',
  [
    ...(['pending', 'status', 'marker', 'native'] as const).map((kind) => ({
      id: `${kind}-hardlink-is-rejected-without-changing-target`,
      async run() {
        const f = fixture(`hardlink-${kind}`);
        mkdirSync(f.root);
        if (kind !== 'pending')
          writeFileSync(join(f.root, '.owner.json'), f.expected);
        const content =
          kind === 'marker'
            ? f.expected
            : kind === 'pending'
              ? ''
              : 'preserve external bytes';
        const target = protectedFile(f.storage, 'protected.txt', content);
        const before = hashFile(target);
        let linked: string;
        if (kind === 'native') {
          const generation = join(f.root, 'data', 'v24.0.0-x64-12345678');
          mkdirSync(generation, { recursive: true });
          linked = join(generation, '12345678');
        } else
          linked = join(
            f.root,
            kind === 'pending'
              ? '.owner.pending'
              : kind === 'status'
                ? '.status.pending'
                : '.owner.json',
          );
        if (kind === 'marker') {
          // Start with only a linked marker, so opening must reject its ownership.
          const other = fixture('marker-only');
          mkdirSync(other.root);
          const markerTarget = protectedFile(
            other.storage,
            'marker-target.txt',
            other.expected,
          );
          linkSync(markerTarget, join(other.root, '.owner.json'));
          const owner = await NativeCompileCacheOwner.open(
            other.endpoint,
            other.storage,
          );
          assert.equal(owner.snapshot().available, false);
          assert.equal(readFileSync(markerTarget, 'utf8'), other.expected);
          return owner.snapshot();
        }
        linkSync(target, linked);
        const owner = await NativeCompileCacheOwner.open(f.endpoint, f.storage);
        const observation = {
          receipt: owner.snapshot(),
          targetUnchanged: hashFile(target) === before,
        };
        writeFileSync(
          join(f.storage, 'observation.json'),
          JSON.stringify(observation),
        );
        assert.equal(
          hashFile(target),
          before,
          'cache admission overwrote another hardlink target',
        );
        assert.equal(owner.snapshot().available, false);
        assert.equal(owner.lease(), undefined);
        return observation;
      },
    })),
    ...(['root', 'generation'] as const).map((kind) => ({
      id: `${kind}-junction-is-rejected-without-touching-target`,
      async run() {
        const f = fixture(`junction-${kind}`),
          target = join(f.storage, 'protected-directory');
        mkdirSync(target);
        const file = protectedFile(target, 'keep.txt', 'protected');
        if (kind === 'root') symlinkSync(target, f.root, 'junction');
        else {
          mkdirSync(join(f.root, 'data'), { recursive: true });
          writeFileSync(join(f.root, '.owner.json'), f.expected);
          symlinkSync(
            target,
            join(f.root, 'data', 'v24.0.0-x64-12345678'),
            'junction',
          );
        }
        const owner = await NativeCompileCacheOwner.open(f.endpoint, f.storage);
        assert.equal(owner.snapshot().available, false);
        assert.equal(readFileSync(file, 'utf8'), 'protected');
        return owner.snapshot();
      },
    })),
    {
      id: 'unowned-content-and-wrong-owner-are-preserved',
      async run() {
        for (const kind of ['unknown', 'wrong-owner']) {
          const f = fixture(kind);
          mkdirSync(f.root);
          const file = protectedFile(
            f.root,
            kind === 'unknown' ? 'user.txt' : '.owner.json',
            'preserved',
          );
          const owner = await NativeCompileCacheOwner.open(
            f.endpoint,
            f.storage,
          );
          assert.equal(owner.snapshot().available, false);
          assert.equal(readFileSync(file, 'utf8'), 'preserved');
        }
        return { rejected: 2 };
      },
    },
    {
      id: 'interrupted-marker-and-owned-reopen-recover',
      async run() {
        const f = fixture('interrupted');
        mkdirSync(f.root);
        writeFileSync(join(f.root, '.owner.pending'), f.expected.slice(0, 12));
        const first = await NativeCompileCacheOwner.open(f.endpoint, f.storage);
        assert.equal(first.snapshot().available, true);
        const second = await NativeCompileCacheOwner.open(
          f.endpoint,
          f.storage,
        );
        assert.equal(second.snapshot().available, true);
        assert.equal(
          readFileSync(join(f.root, '.owner.json'), 'utf8'),
          f.expected,
        );
        return second.snapshot();
      },
    },
    {
      id: 'owner-change-during-lease-disables-maintenance',
      async run() {
        const f = fixture('changed');
        const owner = await NativeCompileCacheOwner.open(f.endpoint, f.storage);
        const lease = owner.lease()!;
        writeFileSync(join(f.root, '.owner.json'), 'different owner');
        await lease.release();
        assert.equal(owner.snapshot().available, false);
        assert.equal(owner.snapshot().activeProducers, 0);
        assert.equal(
          readFileSync(join(f.root, '.owner.json'), 'utf8'),
          'different owner',
        );
        return owner.snapshot();
      },
    },
  ],
  [
    process.argv[1]!,
    process.execPath,
    'scripts/engine/evidence.ts',
    'studio/runtime-host/native-compile-cache.ts',
    'docs/design/R17-MANAGED-NATIVE-COMPILE-CACHE-v1.json',
  ],
  () => fixtures,
);
