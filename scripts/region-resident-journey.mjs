import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { companion, farX, focus } from './region-companion-source.mjs';

export const evidence = resolve('artifacts/region-residency-20261119');
export const camera = 'game-60fcaf4fe9:character/camera';
export const portableEvidence = resolve('artifacts/n18-resident-fixture');
const historicalActors = {focus, camera, mesh:'mesh:complete-character-budget'};
const west = Array.from({ length: 127 }, (_, i) => 'wave:resident-' + (i + 1));
const east = 'wave:resident-128';
const residents = Object.fromEntries([...west.map(id => [id, 'zone:field-0']), [east, 'zone:field-100']]);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const sha = path => hash(fs.readFileSync(path));
export const write = (path, value) => fs.writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

export function projectChanges(root, portable = false) {
  const manifestPath = 'scripts/runtime.json', scriptPath = 'scripts/region-travel.ts';
  const manifest = JSON.parse(fs.readFileSync(join(root, manifestPath)));
  assert.equal(manifest.activity.version, 'native-activity/2');
  assert.equal(manifest.activity.cells.length, 101);
  manifest.activity.version = 'native-activity/3';
  manifest.activity.residents = residents;
  if (portable) return { [manifestPath]: JSON.stringify(manifest, null, 2) + '\n' };
  const original = fs.readFileSync(join(root, scriptPath), 'utf8');
  const edited = original
    .replace('  for(let i=0;i<4', '  const beforeRecruitment=s.births;\n  for(let i=0;i<4')
    .replace('if(pressed&&!s.held){s.trips++', 'if(pressed&&!s.held&&!(beforeRecruitment===128&&s.births===129)){s.trips++');
  assert(edited.includes('const beforeRecruitment=s.births;') && edited.includes('beforeRecruitment===128&&s.births===129'));
  return { [manifestPath]: JSON.stringify(manifest, null, 2) + '\n', [scriptPath]: edited };
}

// Use a campaign slot owned by the game, then retire this process before loading it.
// Probes during both far-camp waits distinguish a paused identity from an off-screen update.
export const plans = {
  first: {
    events: [[2300,'proof'], [3700,'wave-toggle'], [5900,'proof'], [7300,'wave-toggle'], [9400,'save'], [11200,'proof']],
    checkpoints: [['west-start','proof'], ['east-before-recruit','proof'], ['east-campaign','campaign'], ['east-wait','proof']],
  },
  resume: {
    events: [[3000,'load'], [9000,'proof'], [10900,'wave-toggle'], [13900,'proof'], [15500,'proof']],
    checkpoints: [['east-loaded','proof'], ['west-return','proof'], ['west-wait','proof']],
  },
};
export function inputTape(phase) {
  return { version:'native-input-replay/1', events:plans[phase].events.flatMap(([atMs, id]) =>
    [{ atMs, action:'input:' + id, value:1 }, { atMs:atMs + 200, action:'input:' + id, value:0 }]) };
}
// Capture the actual atomically replaced files to avoid relying on the live editor or a synthetic projection.
export function watchSlots(phase, slotRoot) {
  const previous = new Map();
  for (const [, slot] of plans[phase].checkpoints) {
    const path = join(slotRoot, slot + '.json');
    previous.set(path, fs.existsSync(path) ? sha(path) : null);
  }
  return async (out, check) => {
    for (const [name, slot] of plans[phase].checkpoints) {
      const path = join(slotRoot, slot + '.json'), deadline = Date.now() + 45000;
      for (;;) {
        if (fs.existsSync(path)) {
          const bytes = fs.readFileSync(path), id = hash(bytes);
          if (id !== previous.get(path)) {
            previous.set(path, id);
            fs.writeFileSync(join(out, name + '.json'), bytes);
            break;
          }
        }
        await check();
        if (Date.now() > deadline) throw Error('Missing ' + name + ' in ' + path);
        await wait(100);
      }
    }
  };
}

function committed(value) {
  if (typeof value === 'string' && value.startsWith('{')) return committed(JSON.parse(value));
  if (Array.isArray(value?.components) && value.state?.behavior && Array.isArray(value.objects)) return value;
  if (value && typeof value === 'object') for (const child of Object.values(value)) {
    const found = committed(child);
    if (found) return found;
  }
}

function snapshot(path, actors) {
  const w = committed(JSON.parse(fs.readFileSync(path)));
  assert(w, 'ordinary save contains committed World');
  const behavior = w.state.behavior, facts = behavior.facts, cold = w.dormant_prefabs;
  assert(cold && typeof cold === 'object' && !Array.isArray(cold), 'Activity/3 archive');
  const objects = new Set(w.objects);
  const components = new Map();
  for (const [key, value] of w.components) {
    if (!components.has(key.object)) components.set(key.object, {});
    components.get(key.object)[key.component] = value;
  }
  const active = {}, sleeping = {};
  for (const [id, lifetime] of Object.entries(facts.live)) {
    assert(objects.has(id) && components.has(id) && w.object_metadata[id]);
    assert.deepEqual(behavior.initialized[id], lifetime, 'initialized active generation ' + id);
    const fields = components.get(id);
    const { local,version } = w.object_metadata[id];
    active[id] = { lifetime, local,version,fields, ...fields['wave:state'].value };
  }
  for (const [instance, item] of Object.entries(cold)) {
    assert.equal(item.instance, instance); assert.equal(item.prefab, 'prefab:wave');
    assert.equal(Object.keys(item.objects).length, 2);
    for (const [id, obj] of Object.entries(item.objects)) {
      assert(!objects.has(id) && !components.has(id) && !w.object_metadata[id] && !behavior.initialized[id] && !facts.targets[id],
        'sleeping role retained as live ' + id);
      assert.equal(obj.lifetime.origin.instance, instance);
      const fields = obj.components;
      sleeping[id] = { lifetime:obj.lifetime,local:obj.state,version:obj.version,fields, ...fields['wave:state'].value };
    }
  }
  assert.equal(Object.keys(facts.targets).length, Object.keys(active).length);
  assert.equal(Object.keys(behavior.initialized).length, Object.keys(active).length);
  const manager = w.state.systems['wave:manager'];
  const x = object => components.get(object)['instance:transform3d'].value.position.x;
  const pos = x(actors.focus);
  assert.equal(pos, x(actors.camera));
  assert.equal(pos, active[companion].fields['travel:transform'].value.position.x);
  const mesh = active[companion].fields['travel:mesh'].value;
  assert.equal(mesh.mesh, actors.mesh);
  if (actors.primitive) assert.equal(mesh.primitive, actors.primitive);
  const all = { ...sleeping, ...active };
  const generations = new Set(Object.values(all).map(r => r.lifetime.generation));
  assert.equal(generations.size, Object.keys(all).length);
  assert(Object.values(all).every(r => r.initializations === 1 && r.steps > 0));
  for (const [id,role] of Object.entries(all)) {
    if (role.lifetime.parent || id === companion) continue;
    const p = role.fields['travel:transform'].value.position;
    assert(Math.abs(p.x - (id === east ? farX : 0)) < 2 && p.z < 0 && p.z > -20,'resident home position ' + id);
  }
  return { tick:w.tick, pos, manager, active, sleeping, cold, west:w.state.systems['travel:west'] ?? 0,
    east:w.state.systems['travel:east'] ?? 0, path, sha256:sha(path), worldObjects:objects.size,
    liveTargets:Object.keys(facts.targets).length, initialized:Object.keys(behavior.initialized).length };
}

export function verifyJourney(root, actors = historicalActors) {
  const first = name => snapshot(join(root, 'first', name + '.json'), actors);
  const resume = name => snapshot(join(root, 'resume', name + '.json'), actors);
  const a = first('west-start'), b = first('east-before-recruit'), hire = first('east-campaign'), waitFar = first('east-wait');
  const loaded = resume('east-loaded'), back = resume('west-return'), later = resume('west-wait');
  const path = Array.from({ length:21 }, (_,i) => i*1000);
  assert.deepEqual(hire.manager.visited, path);
  assert.deepEqual(back.manager.visited, [...path, ...path.slice(0,-1).reverse()]);
  for (const state of [a, b, hire, waitFar, loaded, back, later]) {
    const far = [b, hire, waitFar, loaded].includes(state);
    const recruited = ![a, b].includes(state);
    assert.equal(state.manager.births, recruited ? 129 : 128);
    assert.equal(state.manager.trips, far ? 1 : state === a ? 0 : 2);
    assert.equal(state.pos, far ? farX : 0);
    const activeInstances = far ? [companion, ...(recruited ? [east] : [])] : [companion, ...west];
    const coldInstances = far ? west : recruited ? [east] : [];
    assert.deepEqual(Object.keys(state.cold).sort(), [...coldInstances].sort());
    assert.equal(state.liveTargets, activeInstances.length*2);
    assert.deepEqual([...new Set(Object.values(state.active).map(r => r.lifetime.origin.instance))].sort(), activeInstances.sort());
    assert.equal(state.initialized, state.liveTargets);
  }
  assert(hire.tick > b.tick && waitFar.tick > hire.tick && loaded.tick > hire.tick);
  assert(hire.east > b.east && waitFar.east > hire.east && loaded.east > hire.east);
  assert.equal(b.west, hire.west); assert.equal(hire.west, waitFar.west); assert.equal(loaded.west, hire.west);
  assert(back.west > loaded.west && later.west > back.west);
  assert.equal(later.east, back.east);
  assert.deepEqual(b.cold, hire.cold);
  assert.deepEqual(hire.cold, waitFar.cold);
  assert.deepEqual(hire.cold, loaded.cold, 'cold payload changed in new process');
  assert.deepEqual(back.cold, later.cold);
  const semantic = v => ({ lifetime:v.lifetime,local:v.local,version:v.version,components:{
    ...v.fields,'wave:state':{...v.fields['wave:state'],value:{...v.fields['wave:state'].value,steps:0,restores:0}},
  } });
  // Each resident has two independently ticking nodes. The local system counts exactly
  // their eligible ticks, including the first returning tick. This compares the final
  // numbers to the actual frozen fields, not merely to a nonzero re-created default.
  for (const [id, role] of Object.entries(a.active)) {
    if (role.lifetime.origin.instance === companion) {
      assert.deepEqual(role.lifetime, loaded.active[id].lifetime);
      assert.deepEqual(role.lifetime, later.active[id].lifetime);
      assert(loaded.active[id].restores > hire.active[id].restores);
      assert.equal(later.active[id].steps - loaded.active[id].steps, later.tick - loaded.tick);
      continue;
    }
    const frozen = hire.sleeping[id], restored = back.active[id];
    assert.deepEqual(semantic(frozen), semantic(role));
    assert.equal(frozen.steps - role.steps, hire.west - a.west, 'departure state ' + id);
    assert.equal(frozen.restores, role.restores);
    assert.deepEqual(semantic(restored), semantic(frozen));
    assert.equal(restored.steps - frozen.steps, back.west - loaded.west, 'resumed exact west state ' + id);
    assert.equal(restored.restores, frozen.restores);
    assert.equal(later.active[id].steps - restored.steps, later.tick - back.tick);
  }
  for (const [id, role] of Object.entries(hire.active).filter(([,r]) => r.lifetime.origin.instance === east)) {
    assert.deepEqual(semantic(role), semantic(loaded.active[id]));
    assert(loaded.active[id].restores > role.restores);
    assert.deepEqual(semantic(role), semantic(back.sleeping[id]));
    assert.equal(back.sleeping[id].steps - loaded.active[id].steps, back.east - loaded.east);
    assert.equal(back.sleeping[id].restores, loaded.active[id].restores);
  }
  return [a,b,hire,waitFar,loaded,back,later].map(s => ({
    save:s.path, sha256:s.sha256, tick:s.tick, x:s.pos, births:s.manager.births, trips:s.manager.trips,
    westTicks:s.west, eastTicks:s.east, liveNodes:s.liveTargets, initializedNodes:s.initialized, coldInstances:Object.keys(s.cold).length,
    worldObjects:s.worldObjects, identitiesSha256:hash(JSON.stringify(
      Object.entries({...s.active,...s.sleeping}).sort(([a],[b]) => a.localeCompare(b)).map(([id,r]) => [id,r.lifetime,id in s.active]))),
    coldPayloadSha256:hash(JSON.stringify(s.cold)),
    westRoot:s.active[west[0]] ?? s.sleeping[west[0]], eastRoot:s.active[east] ?? s.sleeping[east],
  }));
}
