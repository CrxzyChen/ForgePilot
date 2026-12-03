import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const policy = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const api = await import(pathToFileURL(policy.referenceBundle));
const read = name => JSON.parse(readFileSync(policy.fixtures[name], 'utf8'));
const events = read('events');
assert.equal(events.cases.length, 46);
assert.equal(events.invalid.length, 4);
assert.deepEqual(api.parseAnimationEventSet(JSON.stringify(events.definition), events.source), events.definition);
for (const c of events.cases) {
  const collect = () => api.collectAnimationEvents(events.source, c.state, events.definition.markers, c.from, c.to);
  if (c.error === true) assert.throws(collect);
  else assert.deepEqual(collect(), c.expected);
}
for (const invalid of events.invalid) assert.throws(() => api.parseAnimationEventSet(JSON.stringify(invalid), events.source));

const root = read('root');
assert.equal(root.cases.length, 39);
for (const c of root.cases) assert.deepEqual(api.sampleAnimationRootMotion(root.source, c.state, root.target, c.from, c.to), c.expected);
assert.throws(() => api.sampleAnimationRootMotion(root.source, root.cases[0].state, root.target, 2, 1));
assert.throws(() => api.sampleAnimationRootMotion(root.source, root.cases[0].state, { kind: 'node', id: 'node:missing' }, 0, 1));

const sockets = read('sockets');
assert.equal(sockets.cases.length, 12);
assert.equal(sockets.invalid.length, 5);
assert.deepEqual(api.parseAnimationSocketSet(JSON.stringify(sockets.definition), sockets.source), sockets.definition);
for (const c of sockets.cases) assert.deepEqual(api.sampleAnimationSockets(sockets.source, c.poses, sockets.definition.sockets), c.expected);
for (const invalid of sockets.invalid) assert.throws(() => api.parseAnimationSocketSet(JSON.stringify(invalid), sockets.source));
assert.throws(() => api.sampleAnimationSockets(sockets.source, [], sockets.definition.sockets));
assert.throws(() => api.parseAnimationSocketSet(' '.repeat(256 * 1024 + 1), sockets.source));

const lod = read('lod');
assert.equal(lod.cases.length, 384);
assert.equal(lod.invalidPolicies.length, 4);
for (const c of lod.cases) {
  assert.deepEqual(api.animationLodSchedule(c.state, c.tick, lod.policy, c.distance), c.schedule);
  assert.deepEqual(api.sampleAnimationLod(lod.source, c.state, c.tick, lod.policy, c.distance).sample.poses, c.poses);
  assert.throws(() => api.animationLodSchedule(c.state, c.tick, lod.policy, NaN));
}
for (const invalid of lod.invalidPolicies) assert.throws(() => api.selectAnimationLod(invalid, 10));
console.log(JSON.stringify({ status: 'PASS_CURRENT_TS_EXACT_SEMANTIC_REFERENCES', eventsCases: 46,
  eventsErrors: 2, eventsInvalid: 4, rootCases: 39, socketsCases: 12, socketsInvalid: 5,
  lodCases: 384, lodInvalid: 4, noHistoricalProjectSdkAdmission: true }));
