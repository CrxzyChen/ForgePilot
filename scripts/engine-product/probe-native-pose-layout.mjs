/** Read actual current compound replies and test a stateless metadata factoring proposal. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {hashFile} from '../engine/evidence.ts';

const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-CVAAws/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [p, h] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(p), h);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/native-pose-layout-probe-'));
const root = join(out, 'fixture'), executable = resolve('target/debug/game-runtime.exe');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-CVAAws/fixture/mixed'), root, {recursive: true});
const client = new NativeRuntimeClient({projectRoot: root, executable}), request = client.request.bind(client);
const packets = [];
client.request = async command => {
  const value = await request(command);
  if (command.op === 'advance_controller') packets.push(structuredClone(value));
  return value;
};
let session;
try {
  session = await NativeProjectSession.open(root, executable, {client, render: true, seed: 1801, componentObservation: 'presentation-audio2-components/1'});
  for (let tick = 1; tick <= 4; tick++) {
    const result = await session.advanceForHost([[]]); assert.equal(result.summary.failure, null);
    assert.equal(session.renderSnapshot(1,tick).payload.controller.observation.actors.length, 32);
  }
} finally {await (session?.close() ?? client.dispose());}
assert(Object.values(client.residency).every(v => v === 0));
assert.equal(packets.length, 4);
const size = value => Buffer.byteLength(JSON.stringify(value));
const rows = [];
for (const packet of packets) {
  const pose = packet.pose, layouts = [], keys = new Map();
  assert.equal(pose.version, 'native-animation-pose-deflate-f64/1');
  const actors = pose.observation.actors.map(actor => {
    const {instance, committedTick, ...layout} = actor;
    const canonical = JSON.stringify(layout);
    let id = keys.get(canonical);
    if (!id) {
      id = `pose-layout:${createHash('sha256').update(canonical).digest('hex')}`;
      keys.set(canonical, id); layouts.push({id, layout});
    }
    return {instance, committedTick, layoutId: id};
  });
  const proposal = {...pose, version: 'native-animation-pose-deflate-f64/2', layouts,
    observation: {...pose.observation, version: 'native-animation-pose-layout-observation/1', actors}};
  const expanded = actors.map(actor => ({...layouts.find(row => row.id === actor.layoutId).layout,
    instance: actor.instance, committedTick: actor.committedTick}));
  assert.deepEqual(expanded, pose.observation.actors);
  rows.push({tick: pose.observation.tick, actors: actors.length, layouts: layouts.length,
    originalHeaderBytes: size(pose.observation), proposedHeaderBytes: size(proposal.observation) + size(layouts),
    originalPoseBytes: size(pose), proposedPoseBytes: size(proposal),
    originalCompoundBytes: size(packet), proposedCompoundBytes: size({...packet, pose: proposal}),
    exactHeaderExpansion: true, unchangedCompressedNumericalBytes: pose.valuesBase64.length});
}
const packetsPath = join(out, 'original-packets.json'); writeFileSync(packetsPath, JSON.stringify(packets));
const result = {identity: 'n08-native-pose-layout-probe/1', status: 'MEASURED_PROPOSAL_NOT_IMPLEMENTED', qualification: 'NOT_RUN', rows,
  hashes: Object.fromEntries([import.meta.filename, preparedPath, executable, packetsPath, ...Object.keys(prepared.projectHashes)].map(p => [p,hashFile(p)])),
  limitations: ['Stateless offline factoring only; no production transport change or speed claim.', 'Four32actor current native requests; unchanged complete compressed numerical payload.', 'Lifecycle residency zero after normal session close.']};
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({result: join(out, 'result.json'), rows}));
