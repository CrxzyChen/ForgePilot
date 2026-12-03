import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { rustInputs } from '../r10/architecture-rust-regression.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';

mkdirSync('artifacts/engine-functional/r14-player-process-preflight', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-player-process-preflight/run-'),
);
const player = resolve('target/release/ai-game-player.exe'),
  files: string[] = [];
await runEngineGate(
  'R14',
  'r14-player-process-work/1',
  'player-process-preflight',
  'BASELINE',
  [
    {
      id: 'actual-selected-content-player-process-work-gap',
      run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const fixture = createMotionFixture(output, 'player-' + index);
          const manifest = JSON.parse(
            readFileSync(join(fixture.root, fixture.manifests[index]!), 'utf8'),
          );
          manifest.physics.version = 'native-scene-physics/2';
          manifest.physics.layers.forEach((layer: { restitution: number }) => {
            layer.restitution = 0;
          });
          writeFileSync(
            join(fixture.root, 'scripts/runtime.json'),
            JSON.stringify(manifest),
          );
          const prepared = prepareNativePlayerPackage(
            fixture.root,
            {
              id: 'fixture:r14-player-motion',
              name: 'Player Motion',
              version: '1',
            },
            fixture.scenes[index]!,
            '0.4.0-preview.1',
          );
          const packagePath = join(fixture.root, 'motion-package.json');
          writeFileSync(packagePath, JSON.stringify(prepared.payload));
          files.push(...fixture.files, packagePath);
          const replies = [];
          for (const selected of [false, true]) {
            const request = join(output, `request-${index}-${selected}.json`),
              observation = join(
                output,
                `observation-${index}-${selected}.json`,
              );
            writeFileSync(
              request,
              JSON.stringify({
                ticks: 3,
                inputs: [],
                ...(selected
                  ? { observeProcessWork: 'native-player-process-work/1' }
                  : {}),
              }),
            );
            files.push(request);
            const child = spawnSync(
              player,
              [
                '--package',
                packagePath,
                '--observe-runtime',
                observation,
                '--request',
                request,
              ],
              { encoding: 'utf8', windowsHide: true, timeout: 60000 },
            );
            const log = join(output, `process-${index}-${selected}.json`);
            writeFileSync(
              log,
              JSON.stringify(
                {
                  exit: child.status,
                  error: child.error?.message,
                  stdout: child.stdout,
                  stderr: child.stderr,
                },
                null,
                2,
              ) + '\n',
            );
            files.push(log);
            if (selected) {
              assert.notEqual(child.status, 0);
              assert.match(
                child.stdout + child.stderr,
                /NATIVE_PLAYER_REQUEST_UNSUPPORTED/,
              );
            } else {
              assert.equal(child.status, 0, child.stdout + child.stderr);
              files.push(observation);
              const result = JSON.parse(readFileSync(observation, 'utf8'));
              assert.equal(result.tick, 3);
              assert.equal(result.backend, 'game-runtime');
              assert.equal(result.work.moduleCompilations, 1);
              assert.equal(result.components.length, 768);
              assert(!Object.hasOwn(result, 'process_work'));
            }
            replies.push({
              selected,
              status: selected ? 'NOT_IMPLEMENTED' : 'DEFAULT_OUTPUT_CONFIRMED',
              log,
            });
          }
          rows.push({
            dimension: index ? '3d' : '2d',
            bodies: 256,
            characters: index ? 32 : 0,
            agents: index ? 64 : 0,
            replies,
          });
        }
        return { rows, qualification: 'NOT_RUN' };
      },
    },
  ],
  [
    'scripts/engine/check-r14-player-process-preflight.ts',
    'docs/design/R14-PLAYER-PROCESS-WORK-CONTRACT.json',
    'scripts/engine/motion-fixture.ts',
    player,
    ...rustInputs(),
  ],
  () => files,
);
