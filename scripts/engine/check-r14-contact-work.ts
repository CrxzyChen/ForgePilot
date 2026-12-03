import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import {
  contactWorkKeys,
  validNativeContactWork,
} from '../../studio/runtime-host/native-contact-work.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';

mkdirSync('artifacts/engine-functional/r14-contact-work', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-contact-work/run-'),
);
const runtime = resolve('target/release/game-runtime.exe');
const fixture = createMotionFixture(output, 'contact-work');
const files: string[] = [...fixture.files];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
const sample = {
  version: 'native-contact-work/1',
  ...Object.fromEntries(contactWorkKeys.map((key) => [key, 0])),
};
const invalid: unknown[] = [
  undefined,
  null,
  [],
  {},
  { ...sample, version: 'unknown' },
  { ...sample, pointer: 1 },
];
for (const key of contactWorkKeys) {
  const missing = { ...sample } as Record<string, unknown>;
  delete missing[key];
  invalid.push(missing);
  for (const value of [
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    NaN,
    Infinity,
    '0',
    null,
  ])
    invalid.push({ ...sample, [key]: value });
}
function select(index: number, selected: boolean) {
  const path = join(fixture.root, fixture.manifests[index]!);
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  manifest.physics.version = selected
    ? 'native-scene-physics/2'
    : 'native-scene-physics/1';
  manifest.physics.layers.forEach((layer: { restitution?: number }) => {
    if (selected) layer.restitution = 0;
    else delete layer.restitution;
  });
  writeFileSync(path, JSON.stringify(manifest));
}
await runEngineGate(
  'R14',
  'r14-contact-work/1',
  'contact-work',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'exact-dto-and-selection-negatives',
      run() {
        assert(validNativeContactWork(sample, true, true));
        for (const value of invalid)
          assert(!validNativeContactWork(value, true, true));
        for (const [observed, selected] of [
          [false, false],
          [false, true],
          [true, false],
        ]) {
          assert(validNativeContactWork(undefined, observed!, selected!));
          assert(!validNativeContactWork(sample, observed!, selected!));
        }
        return { malformed: invalid.length, unsolicited: 3, absentAllowed: 3 };
      },
    },
    {
      id: 'actual-sdk-source-selection-retry-and-complete-save-parity',
      async run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          let expectedSave: unknown;
          for (const [batch, observed, selected] of [
            [1, true, true],
            [8, true, true],
            [8, false, true],
            [8, true, false],
          ] as const) {
            select(index, selected);
            const client = new NativeRuntimeClient({
              executable: runtime,
              projectRoot: fixture.root,
            });
            const request = client.request.bind(client);
            let latest: unknown;
            client.request = async <T>(
              command: unknown,
              ...args: Parameters<typeof request> extends [unknown, ...infer R]
                ? R
                : never
            ) => {
              if ((command as { op?: string })?.op === 'advance')
                latest = structuredClone(command);
              return request<T>(command, ...args);
            };
            const session = await NativeProjectSession.open(
              fixture.root,
              runtime,
              {
                client,
                manifestPath: fixture.manifests[index]!,
                observeSdkAccess: observed,
                render: false,
              },
            );
            const samples: NativeAdvance[] = [];
            try {
              for (let tick = 0; tick < 120; tick += batch) {
                const reply = await session.advance(
                  fixture.frames.slice(tick, tick + batch),
                );
                samples.push(reply);
                assert.equal(
                  reply.failure,
                  null,
                  JSON.stringify(reply.failure),
                );
                assert.equal(reply.next_tick, tick + batch);
                assert(
                  validNativeContactWork(
                    reply.contact_work,
                    observed,
                    selected,
                  ),
                );
                if (observed && selected) {
                  const work = reply.contact_work!;
                  assert.equal(work.active_contact_scans, reply.next_tick);
                  assert(
                    work.contact_pair_candidates +
                      work.intersection_pair_candidates >=
                      work.active_contacts_returned,
                  );
                  assert.equal(
                    work.changed_events_emitted,
                    work.changed_events_returned,
                  );
                  assert(
                    work.continued_events_emitted <=
                      work.active_contacts_returned,
                  );
                } else assert(!Object.hasOwn(reply, 'contact_work'));
              }
              const reply = samples.at(-1)!;
              const retry = await request<NativeAdvance>(latest);
              assert.deepEqual(
                retry,
                reply,
                'Actual repeated native request must return the same receipt, without recounting work',
              );
              if (observed) {
                assert.equal(reply.backend_work!.physics!.steps, 120);
                assert.equal(
                  reply.backend_work!.physics!.configured_insertions,
                  256,
                );
                assert.equal(
                  reply.backend_work!.physics!.cold_checkpoint_captures,
                  samples[0]!.backend_work!.physics!.cold_checkpoint_captures,
                );
                assert.equal(reply.world_work!.full_world_snapshots, 0);
              }
              const store = new PlayerSaveStore(
                join(output, `slots-${index}-${batch}-${observed}-${selected}`),
                'fixture:r14-contact-work',
              );
              await session.savePersistent(store, 'slot-0');
              const saved = store.read('slot-0');
              assert.equal(saved.status, 'loaded');
              if (selected) {
                if (expectedSave === undefined) expectedSave = saved;
                else
                  assert.deepEqual(
                    saved,
                    expectedSave,
                    'Complete solver/script/world save must be independent of batch and diagnostic selection',
                  );
              }
              rows.push({
                dimension: index ? '3d' : '2d',
                batch,
                observed,
                selected,
                work: reply.contact_work,
                raw: raw(`host-${index}-${batch}-${observed}-${selected}`, {
                  samples,
                  retry,
                  saved,
                }),
              });
            } finally {
              await session.close();
              assert.equal(session.transportResidency.childProcesses, 0);
              assert.equal(session.transportResidency.queuedRequests, 0);
            }
          }
        }
        return {
          rows,
          fixture: {
            bodies2d: 256,
            bodies3d: 256,
            characters: 32,
            navigationAgents: 64,
            obstacles: 16,
          },
          ticksPerRun: 120,
          qualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'actual-host-rejects-malformed-native-receipt',
      async run() {
        select(0, true);
        const mutations = [
          undefined,
          { ...sample, version: 'unknown' },
          { ...sample, pointer: 1 },
          { ...sample, active_contact_scans: -1 },
        ];
        for (let index = 0; index < mutations.length; index++) {
          const client = new NativeRuntimeClient({
            executable: runtime,
            projectRoot: fixture.root,
          });
          const request = client.request.bind(client);
          client.request = async <T>(
            command: unknown,
            ...args: Parameters<typeof request> extends [unknown, ...infer R]
              ? R
              : never
          ) => {
            const result = await request<T>(command, ...args);
            if ((command as { op?: string })?.op === 'advance') {
              const row = result as NativeAdvance;
              raw('malformed-original-' + index, row);
              row.contact_work = mutations[
                index
              ] as NativeAdvance['contact_work'];
            }
            return result;
          };
          const session = await NativeProjectSession.open(
            fixture.root,
            runtime,
            {
              client,
              manifestPath: fixture.manifests[0]!,
              observeSdkAccess: true,
              render: false,
            },
          );
          try {
            await assert.rejects(session.advance([[]]), {
              code: 'NATIVE_LIFECYCLE_RESPONSE',
            });
          } finally {
            await session.close();
            assert.equal(session.transportResidency.childProcesses, 0);
          }
        }
        return {
          actualNativeRepliesMutated: mutations.length,
          hostRejected: mutations.length,
          scope: 'Host validation, not forged engine acceptance',
        };
      },
    },
  ],
  [
    'scripts/engine/check-r14-contact-work.ts',
    'docs/design/R14-CONTACT-WORK-CONTRACT.json',
    'scripts/engine/motion-fixture.ts',
    runtime,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
