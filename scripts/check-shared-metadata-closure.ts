import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import { sharedAnimationFixture } from './shared-animation-fixture.ts';
import {
  resolveSharedMetadata,
  sharedMetadataReferences,
} from '../studio/asset-library/metadata.ts';
import { sharedAudioMetadata } from '../studio/asset-library/audio.ts';
import { validateSharedEffect } from '../studio/asset-library/effect.ts';
import { validateSharedAnimation } from '../studio/asset-library/animation.ts';
import { captureSharedAsset } from '../studio/asset-library/capture.ts';
import { validateRelease } from '../studio/asset-library/store.ts';
import { hash, json, LIBRARY_LIMITS } from '../studio/asset-library/files.ts';
import type { SharedAssetRecord } from '../studio/contracts/shared-assets.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-metadata-' + Date.now(),
);
assert(!existsSync(out), 'Use a new evidence directory.');
mkdirSync(out, { recursive: true });
const cases: { id: string; status: 'PASS' | 'FAIL'; error?: string }[] = [];
function check(id: string, run: () => void) {
  try {
    run();
    cases.push({ id, status: 'PASS' });
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
  }
}
const make = () => {
  const f = sharedEffectFixture();
  const asset = f.content.assets.find((a) => a.kind === 'audio')!;
  return { ...f, asset };
};
const refresh = (f: ReturnType<typeof make>) => {
  f.content.files = [...f.files].map(([path, bytes]) => ({
    path,
    bytes: bytes.length,
    sha256: hash(bytes),
  }));
  f.content.payloadBytes = [...f.files.values()].reduce(
    (n, b) => n + b.length,
    0,
  );
};
const read =
  (files: Map<string, Buffer>, seen: string[] = []) =>
  (path: string) => {
    seen.push(path);
    const bytes = files.get(path);
    if (!bytes) throw Error('MISSING:' + path);
    return bytes;
  };
const origin = (rows: { sourcePath: string; path: string; sha256: string }[]) =>
  json({
    version: 'shared-asset-origin/1',
    libraryId: 'library:neutral',
    assetId: 'asset:effect',
    revision: 1,
    releaseHash: 'a'.repeat(64),
    sourceProject: null,
    provenance: [],
    sourceMetadata: rows,
  });
const row = (sourcePath: string, path: string, bytes: Buffer) => ({
  sourcePath,
  path,
  sha256: hash(bytes),
});

check(
  'direct-three-distinct-metadata-files-remain-owned-and-byte-exact',
  () => {
    const f = make(),
      a = f.asset;
    const data = new Map([
      ['assets/direct-a.json', json({ role: 'provenance' })],
      ['assets/direct-b.json', json({ role: 'provenancePath' })],
      ['assets/direct-c.json', json({ role: 'importSettings' })],
    ]);
    a.provenance = 'assets/direct-a.json';
    a.provenanceSha256 = hash(data.get(a.provenance)!);
    a.provenancePath = 'assets/direct-b.json';
    a.importSettings = 'assets/direct-c.json';
    a.importSettingsSha256 = hash(data.get(a.importSettings)!);
    for (const [path, bytes] of data) f.files.set(path, bytes);
    refresh(f);
    const seen: string[] = [],
      refs = resolveSharedMetadata(a, read(f.files, seen), true);
    assert.equal(refs.size, 3);
    assert.equal(seen.length, 3);
    assert.deepEqual([...refs.keys()], [...sharedAudioMetadata(a).keys()]);
    validateSharedEffect(f.content, f.files);
    for (const [path, bytes] of data) assert(f.files.get(path)!.equals(bytes));
  },
);

check(
  'installed-provenancePath-only-current-origin-closes-effect-package',
  () => {
    const f = make(),
      original = json({ generator: 'neutral-source', license: 'authored' });
    const leaf = 'assets/library/one/metadata/original.json',
      current = 'assets/provenance/library-one.json';
    f.files.set(leaf, original);
    f.files.set(
      current,
      origin([row('assets/provenance/old.json', leaf, original)]),
    );
    f.asset.provenancePath = current;
    refresh(f);
    assert.equal(sharedMetadataReferences(f.asset).size, 1);
    const seen: string[] = [],
      refs = resolveSharedMetadata(f.asset, read(f.files, seen), true);
    assert.deepEqual([...refs.keys()], [current, leaf]);
    assert.deepEqual(seen, [current, leaf]);
    assert.equal(refs.get(leaf), hash(original));
    validateSharedEffect(f.content, f.files);
  },
);

check(
  'two-generation-flat-list-keeps-history-opaque-without-reading-old-paths',
  () => {
    const f = make(),
      leafBytes = json({ attribution: 'neutral-original' });
    const oldBytes = origin([
      row(
        'assets/historical-source.json',
        'assets/retired/unavailable.json',
        leafBytes,
      ),
    ]);
    const first = 'assets/provenance/library-first.json',
      old = 'assets/library/first/metadata/old-origin.json',
      leaf = 'assets/library/first/metadata/leaf.json';
    const firstBytes = origin([
      row('assets/old-origin.json', old, oldBytes),
      row('assets/original.json', leaf, leafBytes),
    ]);
    f.files.set(old, oldBytes);
    f.files.set(leaf, leafBytes);
    f.files.set(first, firstBytes);
    f.asset.provenancePath = first;
    refresh(f);
    validateSharedEffect(f.content, f.files);
    const reads: string[] = [];
    const firstRefs = resolveSharedMetadata(
      f.asset,
      read(f.files, reads),
      true,
    );
    assert(!reads.includes('assets/retired/unavailable.json'));
    // A second-install input fixture carries the byte-identical first origin and
    // each current leaf under its newly explicit current path; no historical JSON is rewritten.
    const second = 'assets/provenance/library-second.json',
      mappings = [...firstRefs].map(([path]) => {
        const destination =
          'assets/library/second/metadata/' + hash(path).slice(0, 24) + '.json';
        const bytes = f.files.get(path)!;
        f.files.set(destination, bytes);
        return row(path, destination, bytes);
      });
    for (const path of firstRefs.keys()) f.files.delete(path);
    f.files.set(second, origin(mappings));
    f.asset.provenancePath = second;
    refresh(f);
    reads.length = 0;
    const secondRefs = resolveSharedMetadata(
      f.asset,
      read(f.files, reads),
      true,
    );
    assert.equal(secondRefs.size, 4);
    assert.equal(reads.length, 4);
    assert(
      reads.every(
        (path) =>
          path === second || path.startsWith('assets/library/second/metadata/'),
      ),
    );
    assert(
      f.files
        .get(mappings.find((r) => r.sourcePath === first)!.path)!
        .equals(firstBytes),
    );
    assert(
      f.files
        .get(mappings.find((r) => r.sourcePath === old)!.path)!
        .equals(oldBytes),
    );
    validateSharedEffect(f.content, f.files);
  },
);

check(
  'missing-corrupt-conflicting-extra-and-self-reference-still-reject',
  () => {
    const f = make(),
      current = 'assets/provenance/library-test.json',
      leaf = 'assets/library/test/metadata/original.json',
      bytes = json({ original: true });
    f.asset.provenancePath = current;
    const good = row('assets/original.json', leaf, bytes);
    f.files.set(current, origin([good]));
    assert.throws(
      () => resolveSharedMetadata(f.asset, read(f.files), true),
      /MISSING/,
    );
    f.files.set(leaf, json({ changed: true }));
    assert.throws(() => resolveSharedMetadata(f.asset, read(f.files), true));
    f.files.set(leaf, bytes);
    f.files.set(current, origin([good, { ...good, sha256: 'c'.repeat(64) }]));
    assert.throws(() => resolveSharedMetadata(f.asset, read(f.files), true));
    f.files.set(current, origin([{ ...good, path: current }]));
    assert.throws(() => resolveSharedMetadata(f.asset, read(f.files), true));
    f.files.set(current, origin([{ ...good, path: 'assets/../outside.json' }]));
    assert.throws(() => resolveSharedMetadata(f.asset, read(f.files), true));
    f.files.set(current, origin([good]));
    f.files.set('assets/extra.json', json({ ignored: false }));
    refresh(f);
    assert.throws(
      () => validateSharedEffect(f.content, f.files),
      /assets\/extra.json/,
    );
    f.files.delete('assets/extra.json');
    refresh(f);
    validateSharedEffect(f.content, f.files);
  },
);

check('metadata-limit-and-unrecognized-json-never-broaden-dependencies', () => {
  const a = make().asset,
    path = 'assets/provenance/one.json';
  a.provenancePath = path;
  assert.throws(() =>
    resolveSharedMetadata(
      a,
      () => Buffer.alloc(LIBRARY_LIMITS.metadata + 1),
      true,
    ),
  );
  const unknown = json({
    version: 'unrecognized/1',
    sourceMetadata: [{ path: 'assets/not-read.json' }],
  });
  const seen: string[] = [],
    refs = resolveSharedMetadata(
      a,
      read(new Map([[path, unknown]]), seen),
      true,
    );
  assert.deepEqual([...refs.keys()], [path]);
  assert.deepEqual(seen, [path]);
  const tooMany = origin(
    Array.from({ length: 257 }, () =>
      row('assets/old.json', 'assets/leaf.json', json({})),
    ),
  );
  assert.throws(() => resolveSharedMetadata(a, () => tooMany, true));
});

check(
  'audio-release4-direct-capture-and-animation5-semantics-unchanged',
  () => {
    const f = make(),
      root = join(out, 'audio-direct'),
      current = 'assets/provenance/audio.json';
    f.asset.provenancePath = current;
    const currentBytes = origin([
      row('assets/history.json', 'assets/not-in-v4-package.json', json({})),
    ]);
    const put = (path: string, bytes: Buffer) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), bytes);
    };
    put(f.asset.path, f.files.get(f.asset.path)!);
    put(current, currentBytes);
    put(
      'assets/asset-manifest.json',
      json({ schemaVersion: '1.0.0', assets: [f.asset] }),
    );
    const captured = captureSharedAsset(
      root,
      f.asset.id,
      join(out, 'NO_NATIVE_ALLOWED.exe'),
      null,
    );
    assert.equal(captured.files.size, 2);
    assert(captured.files.get(current)!.equals(currentBytes));
    validateRelease({
      version: 'shared-asset-release/4',
      libraryId: 'library:neutral',
      assetId: 'asset:neutral',
      revision: 1,
      name: 'Audio',
      tags: [],
      note: '',
      createdAt: new Date(0).toISOString(),
      previousHash: null,
      content: captured.content,
    });
    const animation = sharedAnimationFixture(),
      originPath = 'assets/provenance/animation.json';
    animation.content.assets[0].provenancePath = originPath;
    animation.files.set(originPath, json({ version: 'shared-asset-origin/1' }));
    animation.refresh();
    validateSharedAnimation(animation.content, animation.files);
    animation.files.set('assets/extra.json', json({}));
    animation.refresh();
    assert.throws(
      () => validateSharedAnimation(animation.content, animation.files),
      /assets\/extra.json/,
    );
  },
);

const result = {
  version: 'shared-metadata-closure-checks/1',
  status: cases.every((c) => c.status === 'PASS') ? 'PASS_SCOPED' : 'FAIL',
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  ignored: 0,
  cases,
  scope:
    'Common one-level metadata closure, exact effect package verification, real no-native audio capture, explicit two-generation input fixture. No actual effect/model publication or project installation claimed.',
  notRun: [
    'native',
    'GPU',
    'ordinary windows',
    'actual effect installation (root owns)',
    'audio release4 expanded nested metadata support',
  ],
};
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
if (result.failed) process.exitCode = 1;
