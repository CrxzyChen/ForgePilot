import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-material-before', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-material-before/run-'),
);
const files: string[] = [];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'material-before',
  'BASELINE',
  [
    {
      id: 'actual-ordinary-sdk-selected-material-mode-write-unavailable-before-construction',
      async run() {
        const fixture = createPointLightProject(output);
        fixture.put(
          'scripts/light.ts',
          `import {defineSystem} from '@aigame/sdk'; export const update=defineSystem({onFixedUpdate(ctx){try{ctx.writeField('fixture:mesh','instance:material','/mode','toon');}catch(e){if((e as {code:string}).code==='SDK_FIELD_MISSING'){ctx.setState({modeRejected:true});return;}throw e;}throw Error('unexpected material support');}});`,
        );
        files.push(...fixture.files);
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          const initial = session.renderSnapshot(1, 0)!;
          assert.equal(initial.payload.drawables[0]!.primitive, 'mesh3d');
          const result = await session.advance([[]]);
          assert.equal(result.failure, null);
          const checkpoint = await session.checkpoint();
          const observation = join(output, 'actual-baseline.json');
          writeFileSync(
            observation,
            JSON.stringify(
              {
                checkpoint,
                initial,
                result,
                scope: 'SDK_MODE_REJECTED_BASELINE_NOT_GPU_QUALIFICATION',
              },
              null,
              2,
            ) + '\n',
          );
          files.push(observation);
          assert.match(JSON.stringify(checkpoint), /modeRejected.*true/);
          return {
            ordinarySdkWrite: 'SDK_FIELD_MISSING',
            sourceObjects: 7,
            gpu: 'NOT_RUN',
          };
        } finally {
          await session.close();
        }
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'schemas/native-material-component.json',
    'docs/design/R15-MATERIAL-SOURCE-CONTRACT.json',
    'scripts/engine/check-r15-material-baseline.ts',
    'scripts/engine/point-light-project-fixture.ts',
  ],
  () => files,
);
