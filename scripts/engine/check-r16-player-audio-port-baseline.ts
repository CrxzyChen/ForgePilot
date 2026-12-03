import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio-port-baseline',
  'BASELINE',
  [
    {
      id: 'bounded-owner-port',
      run() {
        assert(
          existsSync('crates/player/src/audio/port.rs'),
          'NOT_IMPLEMENTED: Player bounded device port',
        );
        return { scope: 'STATIC_ENTRY_ONLY_DEVICE_DEADLINES_NOT_RUN' };
      },
    },
  ],
  [
    process.argv[1]!,
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'crates/player/src/audio/device.rs',
    'crates/player/src/audio/service.rs',
    'crates/player/src/audio/residency.rs',
    'crates/player/src/main.rs',
    'target/debug/ai-game-player.exe',
  ],
);
