import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio-host-baseline',
  'BASELINE',
  [
    {
      id: 'ordinary-player-audio2-host-adapter',
      run() {
        assert(
          existsSync('crates/player/src/audio/device_session.rs'),
          'NOT_IMPLEMENTED: Player audio2 app lifecycle adapter',
        );
        return { scope: 'STATIC_ENTRY_ONLY_ORDINARY_HOST_NOT_RUN' };
      },
    },
  ],
  [
    process.argv[1]!,
    'docs/design/R16-PLAYER-AUDIO-HOST-CONTRACT.json',
    'crates/player/src/audio/service.rs',
    'crates/player/src/audio/port.rs',
    'crates/player/src/main.rs',
    'target/debug/ai-game-player.exe',
  ],
);
