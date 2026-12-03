import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-device-baseline',
  'BASELINE',
  [
    'crates/player/src/audio/device.rs',
    'crates/player/src/platform/wasapi.rs',
  ].map((path) => ({
    id: path,
    run() {
      assert(existsSync(path), 'NOT_IMPLEMENTED: ' + path);
      return { scope: 'STATIC_ENTRY_ONLY_NOT_EXECUTED_DEVICE_SEMANTICS' };
    },
  })),
  [
    process.argv[1]!,
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/design/R16-PLAYER-AUDIO2-CONTRACT.json',
    'crates/player/src/audio/output.rs',
    'crates/player/src/audio/residency.rs',
    'crates/player/src/audio/service.rs',
    'crates/player/src/main.rs',
    'target/debug/ai-game-player.exe',
  ],
);
