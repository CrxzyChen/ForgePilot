import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-point-lifecycle', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-point-lifecycle/run-'),
);
const files: string[] = [];
const runtime = resolve('target/debug/game-runtime.exe');
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
}
function budgetFixture(name: string, activate: boolean) {
  const fixture = createPointLightProject(output, name);
  const extra = structuredClone(fixture.scene.objects[2]!);
  extra.id = 'fixture:point4';
  extra.name = extra.id;
  extra.order = 7;
  extra.components[1]!.enabled = false;
  fixture.scene.objects.push(extra);
  fixture.manifest.systems[0].writable.push(
    ...extra.components.map((c) => ({ object: extra.id, component: c.id })),
  );
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put('scripts/runtime.json', fixture.manifest);
  fixture.put(
    'scripts/light.ts',
    `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){${activate ? "ctx.setComponentEnabled('fixture:point4','instance:point-light',true);" : ''}}});`,
  );
  files.push(...fixture.files);
  return fixture;
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'point-light-lifecycle',
  'SELECTED_POINT_LIFECYCLE_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'ordinary-source-checkpoint-new-session-rebuild-and-subsequent-ticks-match',
      async run() {
        const fixture = createPointLightProject(output, 'restore');
        files.push(...fixture.files);
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: true,
        });
        let restored:
          | Awaited<ReturnType<typeof NativeProjectSession.open>>
          | undefined;
        try {
          for (let i = 0; i < 6; i++)
            assert.equal((await session.advance([[]])).failure, null);
          const checkpoint = await session.checkpoint();
          const before = session.renderSnapshot(1, 6)!;
          restored = await NativeProjectSession.open(fixture.root, runtime, {
            render: true,
          });
          await restored.restore(checkpoint);
          assert.deepEqual(
            restored.renderSnapshot(1, 0)?.payload,
            before.payload,
          );
          const rows: unknown[] = [];
          for (let i = 0; i < 12; i++) {
            assert.equal((await session.advance([[]])).failure, null);
            assert.equal((await restored.advance([[]])).failure, null);
            assert.deepEqual(
              await restored.checkpoint(),
              await session.checkpoint(),
            );
            assert.deepEqual(
              restored.renderSnapshot(1, i + 1)?.payload,
              session.renderSnapshot(1, i + 1)?.payload,
            );
            rows.push(restored.renderSnapshot(1, i + 1));
          }
          raw('new-session-restore', { checkpoint, before, rows });
          return {
            restoredTick: 6,
            subsequentTicks: 12,
            worldAndPresentation: 'MATCHED',
            fullSolverOrExternalIoRollback: 'NOT_CLAIMED',
          };
        } finally {
          await restored?.close();
          await session.close();
        }
      },
    },
    {
      id: 'ordinary-source-fifth-point-after-committed-tick-fails-and-cannot-continue',
      async run() {
        const fixture = budgetFixture('advance-budget', true);
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: true,
        });
        try {
          const before = session.renderSnapshot(1, 0)!;
          assert.equal(before.payload.lights.length, 4);
          await assert.rejects(session.advance([[]]), /light|Light|budget/u);
          assert.equal(session.renderSnapshot(1, 1), undefined);
          await assert.rejects(session.advance([[]]), /failed session/u);
          assert.equal(session.transportResidency.childProcesses, 0);
          raw('advance-budget-failure', {
            before,
            diagnostic: session.renderDiagnostic,
            residency: session.transportResidency,
          });
          return {
            worldTickMayHaveCommitted: true,
            derivedFailure: 'TERMINAL',
            staleSnapshot: 'UNAVAILABLE',
            childProcesses: 0,
          };
        } finally {
          await session.close();
        }
      },
    },
    {
      id: 'restored-world-exceeding-light-budget-rejects-and-isolates-failed-session',
      async run() {
        const fixture = budgetFixture('restore-budget', false);
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: true,
        });
        try {
          const checkpoint = (await session.checkpoint()) as {
            components: Array<
              [{ object: string; component: string }, { enabled: boolean }]
            >;
          };
          const light = checkpoint.components.find(
            ([key]) =>
              key.object === 'fixture:point4' &&
              key.component === 'instance:point-light',
          );
          assert(light);
          light[1].enabled = true;
          raw('restore-budget-candidate', checkpoint);
          await assert.rejects(
            session.restore(checkpoint),
            /light|Light|budget/u,
          );
          assert.equal(session.renderSnapshot(1, 1), undefined);
          await assert.rejects(session.advance([[]]), /failed session/u);
          assert.equal(session.transportResidency.childProcesses, 0);
          return {
            validWorldRejectedByPresentation: true,
            restorePublication: 'REJECTED',
            continuation: 'FAILED',
            fullSolverOrExternalIoRollback: 'NOT_CLAIMED',
          };
        } finally {
          await session.close();
        }
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-point-light-lifecycle.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'target/debug/game-runtime.exe',
  ],
  () => files,
);
