import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { createAnimationMachineState, stepAnimationMachine, sampleAnimationMachine, type AnimationMachine } from '../../studio/animation/animation-state-machine.ts';
import { createAnimationLayerInstance, sampleAnimationLayerInstance } from '../../studio/animation/animation-layer-instance.ts';
import type { AnimationLayerStack } from '../../studio/animation/animation-layer-stack.ts';

const base = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const baseline = JSON.parse(readFileSync(join(base, 'result.json'), 'utf8'));
assert.equal(hash(readFileSync('scripts/r10/neutral-animation-glb.ts')), baseline.generatorHash);
mkdirSync(output, { recursive: true });
const frames = [];
for (const materials of [1, 4, 8]) {
  const root = join(output, `materials-${materials}`);
  cpSync(join(base, `materials-${materials}`), root, { recursive: true });
  const sourcePath = 'animations/source.animation.json';
  const sourceText = readFileSync(join(root, sourcePath), 'utf8');
  const source = parseAnimationSource(sourceText);
  const sourceHash = hash(sourceText);
  const templateText = readFileSync(join(root, 'tick-0.json'), 'utf8');
  assert.equal(hash(templateText), baseline.runs.find((r: {materials: number}) => r.materials === materials).snapshots[0].snapshotHash);
  const machine: AnimationMachine = {
    schemaVersion: '1.0.0', id: 'machine:r10-grid', entryStateId: 'state:a',
    parameters: [{ id: 'switch', default: false }],
    states: ['a', 'b'].map(id => ({ id: `state:${id}`, clipId: source.clips[0].id, loop: true })),
    transitions: [{ id: 'transition:switch', from: 'state:a', to: 'state:b', priority: 0, durationTicks: 30,
      conditions: [{ parameterId: 'switch', operator: 'eq', value: true }] }],
  };
  const stack: AnimationLayerStack = {
    schemaVersion: '1.0.0', id: 'layer-stack:r10-grid', baseTreeId: 'tree:base',
    trees: ['base', 'upper'].map((name, index) => ({ schemaVersion: '1.0.0', id: `tree:${name}`, rootId: 'tree-node:clip',
      nodes: [{ id: 'tree-node:clip', kind: 'clip', playback: {
        schemaVersion: '1.0.0', instanceId: `animation-instance:${name}`, animationId: source.animationId,
        clipId: source.clips[0].id, simulationTicksPerSecond: 60, anchorTick: 0, positionTick: index * 30,
        speed: { numerator: 1, denominator: 1 }, playing: true, loop: true,
      } }] })),
    layers: [{ id: 'layer:upper', treeId: 'tree:upper', mode: 'override', weight: { parameterId: 'upper' },
      mask: source.skeletons[0].bones.map(b => ({ id: b.id, kind: 'bone', weight: 1 })) }],
  };
  const machinePath = 'animations/machines/r10.machine.json';
  const stackPath = 'animations/layers/r10.layers.json';
  mkdirSync(join(root, 'animations/machines'), { recursive: true });
  mkdirSync(join(root, 'animations/layers'), { recursive: true });
  writeFileSync(join(root, machinePath), JSON.stringify(machine));
  writeFileSync(join(root, stackPath), JSON.stringify(stack));
  for (const mode of ['machine', 'layer']) for (const tick of [8, 16]) {
    const snapshot = JSON.parse(templateText);
    snapshot.tick = tick;
    const actors = [0, 1].map(actor => {
      if (mode === 'machine') {
        let state = createAnimationMachineState(machine, source, `animation-instance:${actor}`, 60);
        state.playback.positionTick = actor * 30;
        for (let t = 1; t <= tick; t++) state = stepAnimationMachine(machine, state, t, { switch: t >= (actor ? 5 : 1) });
        return { binding: { path: machinePath, checkpoint: { sourceHash, machineHash: hash(JSON.stringify(machine)), state } },
          expected: sampleAnimationMachine(source, state), playback: state.playback };
      }
      const state = createAnimationLayerInstance(source, stack, `animation-instance:${actor}`, { upper: actor ? 0.75 : 0.25 }, tick);
      if (actor) for (const playback of Object.values(state.playbacks)) playback.playing = false;
      return { binding: { path: stackPath, sourceHash, stackHash: hash(JSON.stringify(stack)), state },
        expected: sampleAnimationLayerInstance(source, stack, state).poses };
    });
    for (const draw of snapshot.payload.drawables) {
      const actor = Number(draw.objectId.split(':')[1]);
      const previous = draw.animation;
      draw.animation = { schemaVersion: mode === 'machine' ? '1.1.0' : '1.2.0', descriptorPath: previous.descriptorPath,
        sourcePath, skinId: previous.skinId,
        ...(mode === 'machine' ? { state: actors[actor].playback, machine: actors[actor].binding } : { layerStack: actors[actor].binding }) };
    }
    assert.notDeepEqual(actors[0].expected, actors[1].expected);
    frames.push({ root, materials, tick, mode, sourcePath, actors, snapshot });
  }
}
writeFileSync(join(output, 'fixture.json'), JSON.stringify({ frames }));
console.log(join(output, 'fixture.json'));
