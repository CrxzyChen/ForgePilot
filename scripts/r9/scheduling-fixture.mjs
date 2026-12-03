import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
function inventory(root) {
  const files = {};
  function visit(directory, prefix = '') {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) visit(join(directory, entry.name), path + '/');
      else {
        assert(entry.isFile(), `Unexpected fixture entry: ${path}`);
        files[path] = hash(readFileSync(join(directory, entry.name)));
      }
    }
  }
  visit(root);
  return files;
}

/** Copy the frozen inputs only after checking their exact recorded inventory. */
export function copySchedulingFixture(output) {
  const spec = JSON.parse(
    readFileSync('docs/testing/ROUND-09-VALIDATION.json', 'utf8'),
  ).performance;
  const baseline = JSON.parse(
    readFileSync(join(spec.fixtureRoot, 'result.json'), 'utf8'),
  );
  assert.equal(
    hash(readFileSync('scripts/r9/scheduling-baseline.mjs')),
    spec.runnerSha256,
  );
  assert.deepEqual(baseline.fixtureHashes, spec.fixtureHashes);
  const model = readFileSync(join(spec.fixtureRoot, 'model.json'), 'utf8');
  const animation = readFileSync(
    join(spec.fixtureRoot, 'animation.json'),
    'utf8',
  );
  assert.equal(hash(model), spec.fixtureHashes.model);
  assert.equal(hash(animation), spec.fixtureHashes.animation);
  assert.deepEqual(
    baseline.fixtures.map(({ scenario }) => scenario),
    ['runtime', 'changeset', 'model', 'animation'],
  );
  const projects = {};
  for (const fixture of baseline.fixtures) {
    const source = join(spec.fixtureRoot, `${fixture.scenario}-project-backup`);
    assert.deepEqual(
      inventory(source),
      fixture.files,
      `Frozen ${fixture.scenario} inventory`,
    );
    const destination = resolve(output, fixture.scenario);
    cpSync(source, destination, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    assert.deepEqual(inventory(destination), fixture.files);
    projects[fixture.scenario] = destination;
  }
  return { spec, baseline, projects, model, animation: JSON.parse(animation) };
}
