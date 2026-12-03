import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const template = readFileSync(
  'scripts/engine/r16-ui-resource-observer.mjs',
  'utf8',
);
const sentinel = new Error('ORIGINAL_ERROR');
const returned = {};
class Surface {
  built = 0;
  failGetter = false;
  get work() {
    if (this.failGetter) throw new Error('OBSERVER_GETTER_ERROR');
    return { built: this.built };
  }
  apply(publication) {
    if (publication.fail) throw sentinel;
    this.built += publication.updates.length;
    return returned;
  }
  dispose() {
    this.built = 0;
    return returned;
  }
}
class Resources {
  promise;
  get work() {
    return { value: 1 };
  }
  load() {
    return this.promise;
  }
  dispose() {
    return returned;
  }
}
const context = createContext({ Surface, Resources, performance });
for (const [name, kind] of [
  ['Surface', 'surface'],
  ['Resources', 'resources'],
]) {
  runInContext(
    template
      .replaceAll('__CLASS__', name)
      .replaceAll('__KIND__', JSON.stringify(kind)),
    context,
  );
}
const recorder = context.__r16UiResourceObserver;
const publication = {
  sequence: 1,
  reset: false,
  updates: [1],
  removed: [],
  order: null,
};
const surface = new Surface();
assert.strictEqual(surface.apply(publication, null, 1), returned);
assert.equal(surface.built, 1);
assert.throws(
  () => surface.apply({ ...publication, fail: true }),
  (error) => error === sentinel,
);
assert.strictEqual(surface.dispose(), returned);
let rows = recorder.drain();
assert.equal(
  rows.events.filter((r) => r.operation === 'after-apply').length,
  1,
);
assert.equal(
  rows.events.filter((r) => r.operation === 'after-dispose').length,
  1,
);
assert.equal(rows.errors.length, 0);
surface.failGetter = true;
assert.strictEqual(surface.apply(publication, null, 1), returned);
assert.strictEqual(surface.dispose(), returned);
rows = recorder.drain();
assert.equal(rows.errors.length, 4);
assert.equal(rows.events.length, 0);
const resource = new Resources();
resource.promise = Promise.resolve(returned);
assert.strictEqual(resource.load(), resource.promise);
assert.strictEqual(await resource.promise, returned);
await Promise.resolve();
resource.promise = Promise.reject(sentinel);
assert.strictEqual(resource.load(), resource.promise);
await assert.rejects(resource.promise, (error) => error === sentinel);
assert.strictEqual(resource.dispose(), returned);
rows = recorder.drain();
assert.equal(rows.events.filter((r) => r.operation === 'loaded').length, 1);
assert.equal(
  rows.events.filter((r) => r.operation === 'load-rejected').length,
  1,
);
assert.equal(
  rows.events.filter((r) => r.operation === 'after-dispose').length,
  1,
);
surface.failGetter = false;
for (let n = 0; n < 5000; n++)
  assert.strictEqual(surface.apply(publication, null, 1), returned);
rows = recorder.drain();
assert.equal(rows.events.length, 8192);
assert.equal(rows.overflow, 1808);
assert.equal(rows.errors.length, 0);
assert.equal(new Set(rows.events.map((r) => r.id)).size, 1);
assert.equal(recorder.drain().events.length, 0);
assert.equal(recorder.drain().overflow, 0);
console.log(
  JSON.stringify({
    status: 'PASS',
    scope: 'MEASUREMENT_METHOD_CONTROL_ONLY',
    controls: [
      'original-return-and-error-identity',
      'observer-getter-errors-contained',
      'original-load-promise-and-rejection-identity',
      'bounded-overflow-explicit-drain',
    ],
    capacity: 8192,
    overflowPreserved: 1808,
    noProductMeasurement: true,
  }),
);
