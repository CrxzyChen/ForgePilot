import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { NativeStudioAudioOutput } from '../../studio/electron/renderer/native-audio-output.ts';
import { runEngineGate } from './evidence.ts';

const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
});
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-output-baseline',
  'BASELINE',
  [
    {
      id: 'studio-audio2-empty-source-lifecycle',
      run() {
        let closes = 0;
        const output = new NativeStudioAudioOutput(
          async () => {
            throw Error('no resources');
          },
          {
            running: true,
            async resume() {},
            async decode() {
              throw Error('no resources');
            },
            start() {
              throw Error('no voices');
            },
            close() {
              closes++;
            },
          },
          (message) => {
            throw Error(message);
          },
        );
        try {
          output.update(
            {
              session: 'session:audio2',
              revision: 'revision:audio2',
              tick: 0,
              payload: {
                version: 'native-audio-payload/2',
                source: null,
                resources: [],
                voices: [],
                buses: [],
                listener: null,
                emitters: [],
              },
            },
            'running',
          );
          assert.equal(closes, 0);
          return { acceptedEmptyAudio2: true };
        } finally {
          output.dispose();
        }
      },
    },
  ],
  [
    ...Object.keys(deps.metafile!.inputs),
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/design/R16-TARGET-SOURCE-SEMANTICS.json',
  ],
);
