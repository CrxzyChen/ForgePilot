import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture } from './motion-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r14-contact-work-preflight', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-contact-work-preflight/run-'),
);
const files: string[] = [];
await runEngineGate(
  'R14',
  'r14-contact-work/1',
  'contact-work-preflight',
  'BASELINE',
  [
    {
      id: 'selected-two-and-three-dimensional-host-counter-gap',
      async run() {
        const fixture = createMotionFixture(output, 'baseline');
        files.push(...fixture.files);
        for (const [index, dimension] of (['2d', '3d'] as const).entries()) {
          const path = join(fixture.root, fixture.manifests[index]!);
          const manifest = JSON.parse(readFileSync(path, 'utf8'));
          manifest.physics.version = 'native-scene-physics/2';
          manifest.physics.layers.forEach((layer: { restitution: number }) => {
            layer.restitution = 0;
          });
          writeFileSync(path, JSON.stringify(manifest));
          const session = await NativeProjectSession.open(
            fixture.root,
            resolve('target/release/game-runtime.exe'),
            {
              observeSdkAccess: true,
              render: false,
              manifestPath: fixture.manifests[index]!,
            },
          );
          try {
            const reply = await session.advance([[], [], []]);
            const receiptPath = join(output, dimension + '.json');
            writeFileSync(receiptPath, JSON.stringify(reply, null, 2) + '\n');
            files.push(receiptPath);
            assert.equal(reply.failure, null);
            assert(reply.backend_work?.physics);
            assert.equal(reply.backend_work.physics.steps, 3);
            assert.equal(
              (reply as unknown as Record<string, unknown>).contact_work,
              undefined,
            );
          } finally {
            await session.close();
          }
        }
        return {
          contactWork: 'NOT_IMPLEMENTED',
          fixture: { bodies2d: 256, bodies3d: 256, characters: 32, agents: 64 },
          acceptance: 'NOT_RUN',
          output,
        };
      },
    },
  ],
  [
    'scripts/engine/check-r14-contact-work-preflight.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-CONTACT-WORK-CONTRACT.json',
    'target/release/game-runtime.exe',
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
