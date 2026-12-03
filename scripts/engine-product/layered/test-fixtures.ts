import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { walk } from '../../r10/architecture-inventory.ts';

// The module name stays stable for the original Rust test identities. This is
// dormant test data/code, not a production content adapter or Server capability.
export function validateTestFixtures(policy: any, read = (p: string) => readFileSync(p, 'utf8')) {
  const sources = walk('crates/player/src').filter(p => p.endsWith('.rs'));
  for (const fixture of policy.testOnlyFixtures) {
    const declaration = '#[cfg(test)]\n#[path = "test_support/' + fixture.module + '.rs"]\nmod ' + fixture.module + ';';
    const root = read(fixture.root).replaceAll('\r\n', '\n');
    assert(root.includes(declaration), 'Test fixture must have a test-only declaration: ' + fixture.module);
    for (const path of sources) {
      if (path === fixture.source) continue;
      const source = (path === fixture.root ? root.replace(declaration, '') : read(path));
      assert(!source.includes(fixture.module), 'Test fixture referenced outside its isolated declaration: ' + path);
    }
    const hash = createHash('sha256').update(readFileSync(fixture.source)).digest('hex');
    assert.equal(hash, fixture.sha256, 'Original test fixture bytes changed: ' + fixture.source);
  }
  return policy.testOnlyFixtures.map((f: any) => ({ module: f.module, source: f.source, sha256: f.sha256 }));
}

export function testFixtureControls(policy: any) {
  const fixture = policy.testOnlyFixtures[0];
  const declaration = '#[cfg(test)]\n#[path = "test_support/' + fixture.module + '.rs"]';
  assert.throws(() => validateTestFixtures(policy, p => {
    const source = readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
    return p === fixture.root ? source.replace(declaration, declaration.replace('#[cfg(test)]\n', '')) : source;
  }), /test-only declaration/u);
  assert.throws(() => validateTestFixtures(policy, p => readFileSync(p, 'utf8') +
    (p === fixture.root ? '\n#[path="test_support/' + fixture.module + '.rs"] mod leaked_fixture;' : '')),
    /outside its isolated declaration/u);
  return ['test-fixture-production-declaration', 'test-fixture-alternate-production-alias'];
}
