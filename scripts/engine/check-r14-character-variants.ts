import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkMotionCharacterVariants } from './motion-character-variants.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r14-character-variants', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-character-variants/run-'),
);
const files: string[] = [];
await runEngineGate(
  'R14',
  'r14-physics-content/2',
  'character-variants',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: '32-character-ground-wall-jump-climb-and-steep',
      async run() {
        const results = await checkMotionCharacterVariants(
          output,
          resolve('target/release/game-runtime.exe'),
          resolve('target/release/ai-game-player.exe'),
          files,
        );
        const path = join(output, 'variants.json');
        writeFileSync(
          path,
          JSON.stringify(
            {
              results,
              scope:
                'Five actual120-Tick character behavior variants on Release, matching1/8-batch and Player; no pause/focus, full admission negatives or P79 acceptance.',
            },
            null,
            2,
          ) + '\n',
        );
        files.push(path);
        return {
          report: path,
          modes: results.length,
          charactersEach: 32,
          qualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    'scripts/engine/check-r14-character-variants.ts',
    'scripts/engine/motion-character-variants.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'target/release/game-runtime.exe',
    'target/release/ai-game-player.exe',
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
