import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { runEngineGate } from './evidence.ts';
const base = resolve('artifacts/engine-functional/r16-public-audio2-baseline');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const fixtures = ['audio', 'mixed'].map((family) =>
  createAudio2PublicFixture(join(out, family), family as 'audio' | 'mixed'),
);
const backend = {
  imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
};
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'public-audio2-baseline',
  'BASELINE',
  fixtures.map((f) => ({
    id: `ordinary-project10-${f.family}-admission`,
    run() {
      const definition = prepareNativeProjectDefinition(
        f.root,
        undefined,
        backend,
      );
      assert.equal(
        definition.command.audio?.version,
        'native-audio-controls/2',
      );
      return { root: f.root };
    },
  })),
  [
    process.argv[1]!,
    'scripts/engine/audio2-public-fixture.ts',
    'scripts/engine/ui-audio-target-fixture.ts',
    'docs/design/R16-PUBLIC-AUDIO2-DELIVERY-CONTRACT.json',
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'studio/compiler/native-project-loader.ts',
    'studio/compiler/native-audio.ts',
    'studio/compiler/native-audio-v2.ts',
    'studio/compiler/native-player-package.ts',
    'studio/capabilities/runtime-support.ts',
    'crates/player/src/native_player.rs',
    'crates/player/src/native_player_scenes.rs',
    'crates/player/src/native_ui_delivery_v2.rs',
    'crates/player/src/native_audio_validation.rs',
    'target/debug/ai-game-player.exe',
    ...fixtures.flatMap((f) => f.files),
  ],
);
