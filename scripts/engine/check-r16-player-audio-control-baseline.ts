import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio-control-baseline',
  'BASELINE',
  [
    {
      id: 'ordinary-player-audio-control-stream',
      run() {
        assert(
          existsSync('crates/player/src/native_audio_stdio.rs'),
          'ordinary Player audio device control stream unavailable',
        );
      },
    },
  ],
  [
    process.argv[1]!,
    'docs/design/R16-PLAYER-AUDIO-CONTROL-CONTRACT.json',
    'crates/player/src/main.rs',
    'crates/player/src/audio/port.rs',
    'crates/player/src/audio/service.rs',
    'crates/player/src/audio/device_session.rs',
    'crates/player/src/audio/device.rs',
    'target/debug/ai-game-player.exe',
  ],
);
