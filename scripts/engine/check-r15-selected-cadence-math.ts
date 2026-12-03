import assert from 'node:assert/strict';
import {
  SelectedAnimationCadence,
  selectedPoseCadence,
  type SelectedActorInput,
} from '../../studio/engine-math/selected-animation-cadence.ts';
import { runEngineGate } from './evidence.ts';
const input = (distance: number, tick = 0): SelectedActorInput => ({
  actor: 'animation-instance:neutral',
  revision: 'verified-source-and-playback-revision',
  distance,
  playing: true,
  tick,
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'selected-cadence-math',
  'ENGINE_INTERNAL_MATH_ONLY_NOT_HOST_DELIVERY',
  [
    {
      id: 'pending-latest-pose-settles-on-cadence-after-authoritative-tick-stops',
      run() {
        const policy=new SelectedAnimationCadence();
        for(let frame=0;frame<9;frame++) {
          const decision=policy.begin(frame,[input(40,frame===0?0:1)]).get('animation-instance:neutral')!;
          assert.equal(decision.sampledTick,frame<4?0:1);
          assert.equal(decision.refresh,frame===0 || frame===4);
          policy.commit();
          assert.equal(policy.report().pendingActors,frame>0 && frame<4?1:0);
        }
        assert.equal(policy.report().actorRefreshes,2);
        return {actualFrames:9,latestPoseSettlesAtFrame:4,repeatAfterSettleRefreshes:0,
          before:'artifacts/engine-functional/R15/selected-cadence-settle-before/run-roTybl/result.json'};
      },
    },
    {
      id: 'frozen15and30-boundaries-1_2_4-and-static-pause',
      run() {
        assert.deepEqual(
          [0, 14.999, 15, 29.999, 30, 100].map(selectedPoseCadence),
          [1, 1, 2, 2, 4, 4],
        );
        for (const distance of [0, 20, 40]) {
          const policy = new SelectedAnimationCadence(),
            refreshes = [];
          for (let frame = 0; frame < 9; frame++) {
            const decision = policy
              .begin(frame, [input(distance, frame)])
              .get('animation-instance:neutral')!;
            if (decision.refresh) refreshes.push(frame);
            policy.commit();
          }
          assert.deepEqual(
            refreshes,
            distance === 0
              ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
              : distance === 20
                ? [0, 2, 4, 6, 8]
                : [0, 4, 8],
          );
        }
        const policy = new SelectedAnimationCadence();
        policy.begin(0, [input(40)]);
        policy.commit();
        for (let frame = 1; frame < 10; frame++) {
          assert.equal(
            policy.begin(frame, [input(40)]).get('animation-instance:neutral')!
              .refresh,
            false,
          );
          policy.commit();
        }
        const paused = { ...input(40, 10), playing: false, revision: 'paused' };
        assert(policy.begin(10, [paused]).get(paused.actor)!.refresh);
        policy.commit();
        for (let frame = 11; frame < 30; frame++) {
          assert.equal(
            policy.begin(frame, [{ ...paused, tick: frame }]).get(paused.actor)!
              .refresh,
            false,
          );
          policy.commit();
        }
        return {
          boundaries: 6,
          cadences: 3,
          unchangedClockRefreshes: 0,
          pausedPoseRefreshesAfterControl: 0,
        };
      },
    },
    {
      id: 'actor-level-revision-bucket-abort-removal-generation-and-invalid-inputs',
      run() {
        const policy = new SelectedAnimationCadence(),
          actors = Array.from({ length: 32 }, (_, i) => ({
            ...input(40),
            actor: 'animation-instance:actor-' + i,
          }));
        const first = policy.begin(0, actors);
        assert.equal(first.size, 32);
        assert.throws(() => policy.begin(0, [input(-1)]));
        assert.throws(() => policy.commit(), /CADENCE_FRAME_MISSING/u);
        assert.equal(policy.report().residentActors, 0);
        policy.begin(0, actors);
        policy.abort();
        assert.equal(policy.report().residentActors, 0);
        assert(policy.begin(0, actors).get(actors[0]!.actor)!.refresh);
        policy.commit();
        const changed = actors.map((a, i) => ({
          ...a,
          tick: 1,
          revision: i === 0 ? 'new-clip' : a.revision,
          distance: i === 1 ? 10 : a.distance,
        }));
        const next = policy.begin(1, changed);
        assert.equal([...next.values()].filter((d) => d.refresh).length, 2);
        policy.commit();
        const before = policy.report();
        for (const invalid of [
          { ...input(-1, 2) },
          { ...input(Infinity, 2) },
          { ...input(40, 2), tick: NaN },
          { ...input(40, 2), revision: '' },
          { ...input(40, 2), actor: 'bad' },
        ])
          assert.throws(() => policy.begin(2, [invalid]));
        assert.throws(() => policy.begin(2, [input(40, 2), input(40, 2)]));
        assert.throws(() =>
          policy.begin(
            2,
            Array.from({ length: 4097 }, (_, i) => ({
              ...input(40, 2),
              actor: 'animation-instance:a' + i,
            })),
          ),
        );
        assert.deepEqual(policy.report(), before);
        policy.begin(2, []);
        policy.commit();
        assert.equal(policy.report().residentActors, 0);
        policy.clear();
        assert.equal(
          policy.begin(0, [input(40)]).get('animation-instance:neutral')!
            .refresh,
          true,
        );
        policy.commit();
        assert.throws(() => policy.begin(0, [input(40)]));
        assert.throws(() => policy.begin(1, [input(40, -1)]));
        return {
          semanticActorDecisions: 32,
          changedActors: 2,
          removalAndGeneration: 'VERIFIED_MATH_ONLY',
          hostIntegration: 'NOT_ESTABLISHED_BY_THIS_PURE_TEST',
          actualAuthoritativeClocks: 'NOT_THIS_PURE_TEST',
        };
      },
    },
  ],
  [
    'studio/engine-math/selected-animation-cadence.ts',
    'scripts/engine/check-r15-selected-cadence-math.ts',
    'docs/design/R15-SELECTED-ANIMATION-RESIDENCY-CONTRACT.json',
  ],
);
