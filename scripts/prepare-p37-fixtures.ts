import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { lanternFixtures } from './fixtures/p37-external-lantern.ts';
import { minimalFixture } from './fixtures/p37-external-minimal.ts';

// Explicit offline input preparation. Never copies old builds, test reports or
// arbitrary cache contents; all model and license bytes are pinned in source.
assert(
  process.argv[2] && process.argv[3],
  'Usage: node scripts/prepare-p37-fixtures.ts <cache-workspace> <target-workspace>',
);
const source = realpathSync(resolve(process.argv[2]));
const target = realpathSync(resolve(process.argv[3]));
const revision = '9429648735279342b4c32b8745f7904196607379';
const records: Array<{ path: string; sha256: string }> = [];
for (const fixture of [...Object.values(lanternFixtures), minimalFixture])
  for (const [file, sha256] of Object.entries(fixture.hashes))
    records.push({ path: `${fixture.directory}/${file}`, sha256 });
records.push(
  {
    path: `artifacts/r6-external-models/${revision}/LICENSES/CC0-1.0.txt`,
    sha256: 'a43fc2004d1e073f1107a1f6146664d08dae6cea93cb828742a4bec6da828e91',
  },
  {
    path: `artifacts/r6-external-models/${revision}/Models/Lantern/README.md`,
    sha256: '58a4903ae9c0bbb7d3f6ff1b9263b3b480edb7ca82109afdb06723275835a6c7',
  },
);
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const contained = (root: string, path: string) => {
  const rel = relative(root, realpathSync(path));
  assert(
    rel &&
      !isAbsolute(rel) &&
      rel !== '..' &&
      !rel.startsWith(`..\\`) &&
      !rel.startsWith('../'),
    `Fixture escapes explicit root: ${path}`,
  );
};
// Preflight every source and existing destination before writing any fixture.
const prepared = records.map((record) => {
  const from = join(source, record.path);
  contained(source, from);
  const bytes = readFileSync(from);
  assert.equal(
    sha(bytes),
    record.sha256,
    `Pinned fixture mismatch: ${record.path}`,
  );
  const to = join(target, record.path);
  let ancestor = to;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  if (ancestor !== target) contained(target, ancestor);
  if (existsSync(to))
    assert.equal(
      sha(readFileSync(to)),
      record.sha256,
      `Existing fixture differs: ${record.path}`,
    );
  return { ...record, to, bytes };
});
for (const record of prepared) {
  mkdirSync(dirname(record.to), { recursive: true });
  if (!existsSync(record.to))
    writeFileSync(record.to, record.bytes, { flag: 'wx' });
  assert.equal(sha(readFileSync(record.to)), record.sha256);
}
console.log(
  JSON.stringify({
    ok: true,
    kind: 'p37-offline-fixture-preparation',
    source,
    target,
    files: records,
    network: false,
    productBuildsCopied: false,
  }),
);
