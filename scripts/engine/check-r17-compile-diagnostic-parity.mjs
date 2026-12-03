import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile, readJson } from './evidence.ts';

// Rebind only the candidate source epoch. All original case IDs/assertions and
// immutable pre-optimization source snapshots execute from the original actor.
const actor = 'scripts/engine/check-r17-typescript-first-use-v2.ts';
const oldPath = 'artifacts/engine-functional/r17-typescript-first-use/prepared-f3Edfl/preparation.json';
const baselinePath = 'artifacts/engine-functional/R17/compile-diagnostics/run-ICV8iu/result.json';
const baseline = readJson(baselinePath);
const parent = resolve('artifacts/engine-functional/r17-compile-diagnostics'); mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'parity-')), preparation = readJson(oldPath);
for (const change of preparation.changes) {
  assert.equal(hashFile(change.beforeSnapshot), change.beforeSha256);
  if (change.path !== 'studio/compiler/native-module-compiler.ts') assert.equal(hashFile(change.path), baseline.hashes[change.path] ?? change.candidateSha256);
  change.candidateSha256 = hashFile(change.path);
}
const nextPath = join(out, 'preparation.json').replaceAll('\\', '/');
writeFileSync(nextPath, JSON.stringify(preparation, null, 2) + '\n');
const source = readFileSync(actor, 'utf8'), marker = `'${oldPath}'`;
assert.equal(source.split(marker).length, 2);
const transformed = source.replace(marker, JSON.stringify(nextPath));
const transformedPath = join(out, 'actor-source.ts'); writeFileSync(transformedPath, transformed);
writeFileSync(join(out, 'adaptation.json'), JSON.stringify({ originalActor: actor, originalSha256: hashFile(actor), oldPreparation: oldPath, oldSha256: hashFile(oldPath), nextPreparation: nextPath, nextSha256: hashFile(nextPath), transformedPath, transformedSha256: hashFile(transformedPath), onlyReplacement: { before: marker, after: JSON.stringify(nextPath) }, assertionsChanged: false, adapter: process.argv[1], adapterSha256: hashFile(process.argv[1]) }, null, 2) + '\n');
const url = pathToFileURL(resolve(actor)).href;
registerHooks({ load(specifier, context, nextLoad) { return specifier === url ? { format: 'module-typescript', source: transformed, shortCircuit: true } : nextLoad(specifier, context); } });
process.argv[1] = resolve(actor);
await import(url);
console.log(JSON.stringify({ adaptation: join(out, 'adaptation.json') }));
