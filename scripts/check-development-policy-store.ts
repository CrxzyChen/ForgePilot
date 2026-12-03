import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DevelopmentPolicyService } from '../studio/settings/development-policy-service.ts';

const root = temporaryFixture('development-policy');
const userData = join(root, 'studio-user');
const first = join(root, 'first');
const second = join(root, 'second');
mkdirSync(first);
mkdirSync(second);
const store = new DevelopmentPolicyService(userData);
assert.equal(store.read(first).mode, 'manual');
const granted = store.update(first, 'project-auto', 0);
assert.equal(granted.revision, 1);
assert.equal(
  store.read(second).mode,
  'manual',
  'other projects must not inherit authority',
);
assert.deepEqual(
  new DevelopmentPolicyService(userData).read(first),
  granted,
  'restart preserves explicit project policy',
);
assert.throws(() => store.update(first, 'read-only', 0), /刷新/);
assert.throws(() => store.update(first, 'invalid' as 'manual', 1), /无效/);
assert.deepEqual(store.read(first), granted);
const revoked = store.update(first, 'manual', 1);
assert.equal(revoked.policyId, granted.policyId);
assert.equal(revoked.revision, 2);
assert.equal(revoked.mode, 'manual');
assert.throws(
  () => new DevelopmentPolicyService(first).read(first),
  /可写目录/,
);
const directory = join(userData, 'development-policies');
const file = join(
  directory,
  readdirSync(directory).find((name) => name.endsWith('.json'))!,
);
const durable = JSON.parse(readFileSync(file, 'utf8'));
assert.equal(durable.events.length, 2);
assert.equal(durable.events[0].mode, 'project-auto');
assert.equal(durable.events[1].mode, 'manual');
assert.equal('expiresAt' in durable, false);
writeFileSync(file, JSON.stringify({ ...durable, revision: 99 }));
assert.throws(() => store.read(first), /无效/);
assert.throws(() => store.update(first, 'project-auto', 99), /无效/);
console.log(
  JSON.stringify({
    gate: 'development-policy-store',
    root,
    passed: true,
    scope: 'isolated fixtures, no user permission changes',
  }),
);
