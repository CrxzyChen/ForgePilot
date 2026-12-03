import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { compileNativePlayerPackage } from '../../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../../studio/presentation/player-preflight.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-public-audio-journey');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const fixture = createAudio2PublicFixture(join(out, 'source'), 'mixed');
const frozen = createUiAudioTargetFixture(
  join(out, 'frozen-journey-source'),
  true,
);
// Keep current public resource/catalog admission and installed SDK; use the
// already frozen target's exact ordinary SDK journey, not injected snapshots.
writeFileSync(
  join(fixture.root, 'scripts/ui-audio.ts'),
  readFileSync(join(frozen.root, 'scripts/ui-audio.ts')),
);
const allFiles = (path: string) =>
  readdirSync(path, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
const files: string[] = [];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'public-audio-journey-source',
  'PUBLIC_COMPILER_FROZEN_SDK_JOURNEY_PREPARATION_NOT_ENDPOINT',
  [
    {
      id: 'ordinary-Project10-Player15-frozen-32voice-gain-pause-seek-stop-source',
      run() {
        const measurement = JSON.parse(
          readFileSync('docs/design/R16-MEASUREMENT-CONTRACT.json', 'utf8'),
        );
        for (const resource of measurement.fixture.resources)
          assert.equal(
            hashFile(join(fixture.root, resource.projectPath)),
            resource.sourceHash,
          );
        assert.equal(fixture.manifest.version, 'game-project/10');
        const program = compileNativePlayerPackage(
          fixture.root,
          {
            id: 'fixture:r16-audio-journey',
            name: 'R16 audio journey',
            version: '1',
          },
          fixture.manifest.scene,
          '0.4.0-preview.1',
          validatePlayerPresentation,
          {
            imageInspectorExecutable: resolve(
              'target/debug/ai-game-player.exe',
            ),
            uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
          },
        );
        const path = join(fixture.root, 'audio-journey.player.json');
        assert.equal(
          program.payload.runtime.native.version,
          'native-player/15',
        );
        writeFileSync(path, JSON.stringify(program.payload));
        files.push(path, ...allFiles(fixture.root), ...frozen.files);
        const verified = spawnSync(
          'target/debug/ai-game-player.exe',
          ['--package', path, '--verify'],
          { encoding: 'utf8', windowsHide: true, timeout: 30000 },
        );
        const verifyPath = join(out, 'verify.json');
        writeFileSync(
          verifyPath,
          JSON.stringify(
            {
              status: verified.status,
              stdout: verified.stdout,
              stderr: verified.stderr,
            },
            null,
            2,
          ),
        );
        files.push(verifyPath);
        assert.equal(verified.status, 0, verified.stdout + verified.stderr);
        const verification = JSON.parse(verified.stdout);
        assert.equal(verification.validatedAudioCount, 4);
        assert.equal(verification.validatedImageCount, 1);
        return {
          root: fixture.root,
          package: path,
          player: resolve('target/debug/ai-game-player.exe'),
          profile: 'debug',
          sourceJourney: join(frozen.root, 'scripts/ui-audio.ts'),
          voices: 32,
          clips: 4,
          qualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    ...nativeRuntimeEvidenceSources(),
    ...allFiles('studio/compiler'),
    ...allFiles('templates/sdk'),
    ...allFiles(fixture.root),
    ...frozen.files,
    'scripts/engine/audio2-public-fixture.ts',
    'scripts/engine/ui-audio-target-fixture.ts',
    'scripts/engine/ui-audio-fixture.ts',
    'docs/design/R16-MEASUREMENT-CONTRACT.json',
    rust.report,
    ...Object.keys(rust.binaries),
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  ],
  () => files,
);
