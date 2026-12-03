import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

const rows = JSON.parse(readFileSync('artifacts/engine-functional/r16-gpu-info-policy/lint-snapshots/manifest.json', 'utf8'));
assert.equal(rows.length, 3);
for (const row of rows) {
  const original = readFileSync(row.snapshot, 'utf8');
  const current = readFileSync(row.path, 'utf8');
  for (const [source, hash] of [[original, row.beforeSha256], [current, row.afterSha256]])
    assert.equal(createHash('sha256').update(source).digest('hex'), hash);
  let before = original;
  if (row.path.endsWith('.mjs')) {
    assert.deepEqual(row.rename, [
      { before: 'const module = device.createShaderModule', after: 'const shader = device.createShaderModule' },
      { before: 'compute: { module, entryPoint:', after: 'compute: { module: shader, entryPoint:' },
    ]);
    for (const edit of row.rename) {
      assert.equal(before.split(edit.before).length, 2);
      before = before.replace(edit.before, edit.after);
    }
  } else assert.equal(row.rename, undefined);
  const options = { loader: row.path.endsWith('.ts') ? 'ts' : 'js', minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, target: 'esnext' };
  const compiled = transformSync(before, options).code;
  assert.equal(compiled, transformSync(current, options).code);
  assert.equal(compiled, readFileSync(row.canonical, 'utf8'));
}
process.stdout.write(JSON.stringify({ status: 'PASS', files: 3, scope: 'Type annotations and one shader-local rename only; original assertions retained' }) + '\n');
