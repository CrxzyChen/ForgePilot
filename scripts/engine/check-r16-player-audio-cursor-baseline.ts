import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const receiptPath =
  'artifacts/engine-functional/R16/player-audio-journey-capture/run-13GGDI/result.json';
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(receipt.status, 'PASS');
assert.deepEqual(receipt.changedInputs, []);
for (const [path, hash] of Object.entries({
  ...receipt.hashes,
  ...receipt.artifactHashes,
}))
  assert.equal(hashFile(path), hash, path);
const root = receipt.cases[0].details.destination as string;
const stdoutPath = join(root, 'player-stdout.jsonl');
const stderrPath = join(root, 'player-stderr.jsonl');
const parse = (path: string) =>
  readFileSync(path, 'utf8')
    .split(/\r?\n/u)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
const input = [
  process.argv[1]!,
  receiptPath,
  stdoutPath,
  stderrPath,
  'docs/testing/R16-PLAYER-AUDIO-CURSOR-OBSERVATION.json',
  'crates/player/src/main.rs',
  'crates/player/src/audio/device_session.rs',
  'crates/player/src/audio/service.rs',
  'crates/player/src/audio/port.rs',
  'crates/player/src/audio/output.rs',
  'crates/player/src/audio/voices.rs',
  'crates/player/src/audio/residency.rs',
  'crates/player/src/window_input_probe.rs',
];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio-cursor-observation-baseline',
  'BASELINE',
  [
    {
      id: 'actual-ordinary-Player-700committed-ticks-and-complete-window-retirement',
      run() {
        const trace = parse(stderrPath).filter(
          (r) => r.stage === 'inputs-committed',
        );
        assert.deepEqual(
          trace.map((r) => r.tick),
          Array.from({ length: 700 }, (_, i) => i + 1),
        );
        const close = parse(stdoutPath).find(
          (r) => r.kind === 'ai-game-player/native-close-probe',
        );
        assert(close?.ok && close.close.status === 'completed');
        return {
          capture: receiptPath,
          committedTicks: trace.length,
          scope: 'Actual ordinary host evidence, not inferred cursor counts.',
        };
      },
    },
    {
      id: 'ordinary-semantic-voice-control-and-owner-cursor-frame-trace',
      run() {
        const events = [...parse(stdoutPath), ...parse(stderrPath)];
        const observed = events.filter(
          (r) => r.kind === 'native-audio-cursor-trace/1',
        );
        assert.equal(
          observed.length,
          1,
          'PLAYER_OWNER_CURSOR_TRACE_NOT_EXPOSED',
        );
        assert.equal(observed[0].truncated, false);
        assert(observed[0].records.length >= 192);
        return { records: observed[0].records.length };
      },
    },
  ],
  input,
);
