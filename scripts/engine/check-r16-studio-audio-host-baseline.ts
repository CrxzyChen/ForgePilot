import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';

await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'studio-audio-host-baseline',
  'BASELINE',
  [
    {
      id: 'project-lease-device-owner',
      run() {
        assert(
          existsSync('studio/electron/renderer/native-studio-audio-session.ts'),
          'Studio project lease audio2 owner unavailable',
        );
      },
    },
  ],
  [
    process.argv[1]!,
    'docs/design/R16-STUDIO-AUDIO-HOST-CONTRACT.json',
    'studio/electron/renderer/use-native-studio-audio.ts',
    'studio/electron/renderer/native-audio-output.ts',
    'studio/electron/renderer/native-audio-output-v2.ts',
    'studio/electron/renderer/native-audio-device-controller.ts',
    'studio/electron/renderer/Workbench.tsx',
    'studio/electron/renderer/WorkbenchRuntimeEffects.tsx',
  ],
);
