import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  statSync,
  utimesSync,
  unlinkSync,
  renameSync,
  cpSync,
  symlinkSync,
  rmdirSync,
  realpathSync,
  lstatSync,
  existsSync,
} from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { NativeDefinitionCache } from '../studio/compiler/native-definition-cache.ts';
import { prepareNativeSessionDefinition, prepareNativeProjectDefinition, nativeDefinitionWork } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-definition-cache-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
createNativeAccessFixture(root);
const first = prepareNativeSessionDefinition(root);
const before = nativeDefinitionWork();
const parse = JSON.parse;
let parses = 0;
try {
  JSON.parse = (...args: Parameters<typeof JSON.parse>) => {
    parses++;
    return parse(...args);
  };
  assert.equal(prepareNativeSessionDefinition(root), first);
} finally {
  JSON.parse = parse;
}
assert.equal(parses, 0);
assert.equal(nativeDefinitionWork().hits, before.hits + 1);
assert(nativeDefinitionWork().dependencyReads > before.dependencyReads);
assert(Object.isFrozen(first.command.components[0]![1].value));
assert.throws(() => {
  first.command.components[0]![1].value.updates = 900;
}, TypeError);
const owned = prepareNativeProjectDefinition(root);
owned.command.components[0]![1].value.updates = 900;
assert.equal(first.command.components[0]![1].value.updates, 0);
const script = join(root, 'scripts/work.ts'),
  original = readFileSync(script, 'utf8'),
  info = statSync(script);
const changed = original.replace('state.updates+1', 'state.updates+2');
assert.notEqual(changed, original);
writeFileSync(script, changed);
utimesSync(script, info.atime, info.mtime);
assert.equal(statSync(script).size, info.size);
const second = prepareNativeSessionDefinition(root);
assert.notEqual(
  second.command.project_revision,
  first.command.project_revision,
);
writeFileSync(script, original);
let previous = prepareNativeSessionDefinition(root);
for (const path of [
  'scripts/runtime.json',
  'capabilities/components.json',
  'scenes/main.game.json',
]) {
  const full = join(root, path),
    source = readFileSync(full, 'utf8');
  writeFileSync(full, source + '\n');
  const current = prepareNativeSessionDefinition(root);
  assert.notEqual(
    current.command.project_revision,
    previous.command.project_revision,
  );
  previous = current;
}
writeFileSync(script, 'export const invalid = ;');
assert.throws(() => prepareNativeSessionDefinition(root), {
  code: 'NATIVE_COMPILE_FAILED',
});
writeFileSync(script, original);
prepareNativeSessionDefinition(root);
unlinkSync(script);
assert.throws(() => prepareNativeSessionDefinition(root));
writeFileSync(script, original);
const native = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  { observe: true, seed: 99 },
);
try {
  assert.equal(native.seed, 99);
  assert.equal(prepareNativeSessionDefinition(root).command.seed, 7);
  assert.equal((await native.advance([[], []])).failure, null);
  const saved = await native.checkpoint();
  await native.restore(saved);
  assert.deepEqual(await native.checkpoint(), saved);
} finally {
  await native.close();
}
const cache = new NativeDefinitionCache<{ nested: { n: number } }>(2, 4096);
let loads = 0;
const load = () => ({
  value: { nested: { n: ++loads } },
  valid: () => true,
  metadataBytes: 128,
});
const a = cache.get('a', load);
cache.get('b', load);
assert.equal(cache.get('a', load), a);
cache.get('c', load);
cache.get('b', load);
assert.equal(loads, 4);
assert.equal(cache.work.entries, 2);
assert(cache.work.chargedBytes <= 4096);
assert(Object.isFrozen(a.nested));
const tiny = new NativeDefinitionCache(1, 1);
tiny.get('large', load);
assert.equal(tiny.work.entries, 0);
assert.equal(tiny.work.chargedBytes, 0);
const failure = new NativeDefinitionCache();
failure.get('x', () => ({
  value: {},
  metadataBytes: 1,
  valid: () => {
    throw Error('changed');
  },
}));
assert.throws(() => failure.get('x', load), /changed/);
assert.equal(failure.work.entries, 0);
// Identical bytes at a different canonical target still invalidate the entry.
const linkedRoot = join(output, 'linked-project');
createNativeAccessFixture(linkedRoot);
const link = join(linkedRoot, 'scripts');
const firstTarget = join(linkedRoot, 'source-a');
const secondTarget = join(linkedRoot, 'source-b');
for (const path of [realpathSync(link), firstTarget, secondTarget]) {
  const inside = relative(realpathSync(linkedRoot), resolve(path));
  assert(
    inside &&
      !isAbsolute(inside) &&
      inside !== '..' &&
      !inside.startsWith('..\\') &&
      !inside.startsWith('../'),
  );
}
renameSync(link, firstTarget);
cpSync(firstTarget, secondTarget, { recursive: true });
symlinkSync(firstTarget, link, 'junction');
const linkedFirst = prepareNativeSessionDefinition(linkedRoot);
assert.equal(prepareNativeSessionDefinition(linkedRoot), linkedFirst);
function replaceJunction(target: string) {
  assert(lstatSync(link).isSymbolicLink());
  // Nonrecursive removal of this verified junction, never the target directory.
  rmdirSync(link);
  assert(existsSync(firstTarget) && existsSync(secondTarget));
  symlinkSync(target, link, 'junction');
}
replaceJunction(secondTarget);
const linkedSecond = prepareNativeSessionDefinition(linkedRoot);
assert.notEqual(linkedSecond, linkedFirst);
assert.deepEqual(linkedSecond.command, linkedFirst.command);
const outside = join(output, 'outside-scripts');
cpSync(firstTarget, outside, { recursive: true });
replaceJunction(outside);
assert.throws(() => prepareNativeSessionDefinition(linkedRoot), {
  code: 'NATIVE_PROJECT_PATH_ESCAPE',
});
const work = nativeDefinitionWork();
assert(work.entries <= 4 && work.chargedBytes <= 8 * 1024 * 1024);
const files = [
  'studio/compiler/native-definition-cache.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-project-session.ts',
  'scripts/check-r10-native-definition-cache.ts',
  'docs/testing/R10-NATIVE-DEFINITION-CACHE-v1.json',
  'target/debug/game-runtime.exe',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      cacheHitJsonParses: parses,
      work,
      checks: [
        'immutable reuse',
        'content invalidation independent of size/mtime',
        'all source dependency classes',
        'invalid and missing source rejection',
        'owned public output',
        'seed isolation and native restore',
        'LRU/byte budget/failure eviction',
        'identical-content canonical target change invalidates',
        'cached dependency redirected outside project rejects',
      ],
      hashes: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS native definition cache', output);
