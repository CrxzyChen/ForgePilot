import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { animationSkinPalette } from '../studio/animation/animation-skinning.ts';
import { sampleAnimationInstance, controlAnimationInstance } from '../studio/animation/animation-instance.ts';
import { type AnimationInstance } from '../studio/contracts/animation-bindings.ts';
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
const base: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:native',
  animationId: source.animationId,
  clipId: source.clips[0].id,
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: false,
};
const states: AnimationInstance[] = [
  base,
  { ...base, loop: true },
  { ...base, speed: { numerator: 3, denominator: 2 } },
  controlAnimationInstance(source, base, 15, { kind: 'pause' }),
  controlAnimationInstance(source, base, 15, {
    kind: 'seek',
    positionTick: 7.5,
  }),
  controlAnimationInstance(source, base, 15, {
    kind: 'speed',
    numerator: 2,
    denominator: 1,
  }),
];
const cases: unknown[] = [];
for (const frequency of [60, 48000])
  for (const state of states)
    for (const tick of [15, 30, 60, 120]) {
      const current = { ...source, ticksPerSecond: frequency };
      const expected = sampleAnimationInstance(current, state, tick);
      cases.push({
        source: current,
        state: JSON.parse(JSON.stringify(state)),
        tick,
        expected,
        palette: Object.fromEntries(
          animationSkinPalette(
            current,
            current.skins[0].id,
            new Map(expected.poses.map((p) => [p.id, p.pose])),
          ),
        ),
      });
    }
for (const [state, tick] of [
  [{ ...base, speed: { numerator: 1, denominator: 0 } }, 30],
  [{ ...base, anchorTick: 40 }, 30],
  [base, Number.MAX_SAFE_INTEGER],
] as const) {
  cases.push({ source, state, tick, reject: true });
}
const root = mkdtempSync(resolve('artifacts/p48-native-instance-'));
const fixture = resolve(root, 'instances.json');
writeFileSync(fixture, JSON.stringify(cases));
const result = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_instance::tests::matches_typescript_instance',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_ANIMATION_INSTANCE_FIXTURE: fixture },
  },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(
  `PASS native instance sampling: ${cases.length} playback, loop, pause, seek, speed, serialized state and invalid-time cases: ${fixture}`,
);
