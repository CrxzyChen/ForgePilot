// Recompute unchanged internal fixture expectations from a source-bound current TS bundle.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const policy = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const api = await import(pathToFileURL(policy.referenceModule).href);
const load = key => JSON.parse(readFileSync(policy.fixtures[key], 'utf8'));
const normalized = value => JSON.parse(JSON.stringify(value, (_key, item) => {
  if (typeof item === 'number') assert(Number.isFinite(item), 'NONFINITE_REFERENCE_NUMBER');
  return item;
}));
const equal = (actual, expected, name) => assert.deepEqual(normalized(actual), expected, name);
const map = value => new Map(Object.entries(value));
const skeleton = bones => ({ id: 'skeleton:fixture', bones });
const identity = () => ({ translation: [0, 0, 0], rotation: [0, 0, 0, 1] });
const ik = load('ik');
for (const c of ik.geometry) equal(api.solveTwoBonePositions(c.input), c.expected, 'IK_GEOMETRY');
for (const c of ik.poses) {
  const solved = api.solveTwoBonePose(skeleton(c.bones), map(c.sampled), c.constraint);
  equal(Object.fromEntries(api.animationWorldMatrices(c.bones, solved.poses)), c.world, 'IK_POSE_WORLD');
}
const retarget = load('retarget');
for (const c of retarget) {
  const run = () => api.retargetAnimationPose(skeleton(c.source), skeleton(c.target), map(c.sampled), c.mapping);
  if (c.reject) assert.throws(run);
  else {
    const result = run();
    equal(Object.fromEntries(result.poses), c.poses, 'RETARGET_POSES');
    equal(Object.fromEntries(api.animationWorldMatrices(c.target, result.poses)), c.world, 'RETARGET_WORLD');
  }
}
const tracks = load('sampling');
for (const c of tracks) equal(api.sampleAnimationTrack(c, c.tick), c.expected, 'TRACK_SAMPLING');
const instances = load('layerInstance');
for (const c of instances.cases) equal(api.sampleAnimationLayerInstance(instances.source, instances.stack, c.state).poses, c.expected, 'LAYER_INSTANCE');
for (const state of instances.invalid) assert.throws(() => api.parseAnimationLayerInstance(JSON.stringify(state), instances.source, instances.stack));
const stacks = load('layerStack');
for (const c of stacks.cases) equal(api.sampleAnimationLayerStack(stacks.source, c.stack, c.tick, c.parameters).poses, c.expected, 'LAYER_STACK');
for (const stack of stacks.invalid) assert.throws(() => api.parseAnimationLayerStack(JSON.stringify(stack), stacks.source));
const history = load('machine');
let state = structuredClone(history.initial);
for (const c of history.steps) {
  state = api.stepAnimationMachine(history.machine, state, c.tick, c.updates);
  equal(state, c.expected, 'MACHINE_HISTORY');
}
const consumption = load('consumption');
for (const c of consumption.evidence) {
  const result = api.consumeAnimationRootMotion(c.source, c.state, c.target, c.initialActor, 0, c.tick);
  equal(result.actor, c.actor, 'ROOT_CONSUMPTION_ACTOR');
  equal(result.sample.poses.find(p => p.id === c.target.id && p.kind === c.target.kind).pose, c.root, 'ROOT_CONSUMPTION_POSE');
}
const machine = load('machineRoot');
for (const c of machine.cases) equal(api.consumeAnimationMachineRootMotion(machine.source, c.state, machine.target, c.actor, c.tick), c.result, 'MACHINE_ROOT');
const turns = load('rootCrossfade');
equal(api.sampleAnimationCrossfadeRootMotion(turns.turning, turns.turnTransition, turns.target, 0, 35), turns.turnFull, 'TURNING_ROOT_FULL');
for (const c of load('machineRebase').cases) {
  equal(api.rebaseAnimationMachineRootMotion(c.source, c.state, c.target, c.actor, true), c.enabled, 'MACHINE_ENABLE');
  equal(api.rebaseAnimationMachineRootMotion(c.source, c.state, c.target, c.enabled, false), c.disabled, 'MACHINE_DISABLE');
}
const layer = load('layerRoot');
for (const c of layer.cases) {
  equal(api.consumeAnimationLayerRootMotion(layer.source, c.stack, c.state, layer.target, identity(), 1), c.result, 'LAYER_ROOT');
  let actor = identity();
  for (let tick = 1; tick <= 35; tick++) actor = api.consumeAnimationLayerRootMotion(layer.source, c.stack, { ...c.state, tick: tick - 1 }, layer.target, actor, tick).actor;
  equal(actor, c.expectedActor35, 'LAYER_ROOT_35_TICKS');
}
for (const c of load('layerRebase').cases) {
  equal(api.rebaseAnimationLayerRootMotion(c.source, c.stack, c.state, c.target, c.actor, true), c.enabled, 'LAYER_ENABLE');
  equal(api.rebaseAnimationLayerRootMotion(c.source, c.stack, c.state, c.target, c.enabled, false), c.disabled, 'LAYER_DISABLE');
}
console.log(JSON.stringify({
  status: 'PASS_CURRENT_TS_EXACT_ORIGINAL_MOTION_REFERENCES',
  ikGeometry: ik.geometry.length, ikPoses: ik.poses.length,
  retargetCases: retarget.length, retargetRejected: retarget.filter(c => c.reject).length,
  trackSamples: tracks.length, layerInstanceCases: instances.cases.length, layerInstanceInvalid: instances.invalid.length,
  layerStackCases: stacks.cases.length, layerStackInvalid: stacks.invalid.length,
  machineHistorySteps: history.steps.length, rootConsumptionCases: consumption.evidence.length,
  machineRootCases: machine.cases.length, machineRootRebases: load('machineRebase').cases.length,
  turningRootIntervalTicks: 35, layerRootCases: layer.cases.length, layerRootAccumulatedTicks: 35 * layer.cases.length,
  layerRootRebases: load('layerRebase').cases.length,
  numericRepresentation: 'ORIGINAL_JSON_STRINGIFY_NEGATIVE_ZERO_TO_ZERO_NONFINITE_REJECTED',
  noHistoricalProjectSdkAdmission: true,
}));
