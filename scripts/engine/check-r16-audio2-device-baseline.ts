import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';

await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-device-baseline',
  'BASELINE',
  [
    {
      id: 'structured-device-controller',
      run() {
        assert(
          existsSync(
            'studio/electron/renderer/native-audio-device-controller.ts',
          ),
          'native-audio-device/1 controller unavailable',
        );
      },
    },
    {
      id: 'concrete-endpoint-adapter',
      run() {
        assert(
          existsSync('studio/electron/renderer/native-audio-web-device-v2.ts'),
          'audio2 concrete Web Audio adapter unavailable',
        );
      },
    },
  ],
  [
    process.argv[1]!,
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'studio/electron/renderer/native-audio-output-v2.ts',
    'studio/electron/renderer/use-native-studio-audio.ts',
  ],
);
