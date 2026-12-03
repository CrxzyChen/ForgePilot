import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  rustInputs,
  verifiedRustRegression,
} from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';

// The historical session gate also asserts catalog/5 is unavailable. Preserve
// that assertion and prepare the current process separately for resource tests.
const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-ui-resource-process');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const artifacts: string[] = [];
const expected = [
  'protocol::tests::safe_revision_exhaustion_preserves_state_and_still_allows_close',
  'tests::byte_framing_is_bounded_and_oversized_suffix_never_dispatches',
  'tests::exact_protocol_source_and_request_rejections_leave_session_unopened',
  'tests::input_capture_invalid_points_blur_close_and_fresh_tokens',
  'tests::ordered_mutations_observation_and_offscreen_state_are_atomic',
  'tests::semantic_tab_two_hundred_rows_and_observation_modes_match',
].sort();
function command(name: string, args: string[]) {
  const result = spawnSync('cargo', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const path = join(out, name + '.json');
  writeFileSync(
    path,
    JSON.stringify(
      {
        command: ['cargo', ...args],
        exit: result.status,
        error: result.error?.message,
        stdout: result.stdout,
        stderr: result.stderr,
      },
      null,
      2,
    ) + '\n',
  );
  artifacts.push(path);
  assert(!result.error, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result;
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'ui-resource-process',
  'CURRENT_UI_PROCESS_BUILD_AND_SIX_ORIGINAL_UNITS_NOT_HISTORICAL_SESSION_GATE',
  [
    {
      id: 'current-ui-process-and-original-protocol-units',
      run() {
        const tests = command('units', [
          'test',
          '--locked',
          '-p',
          'ai-game-ui-host',
          '--bin',
          'ui-runtime-v2',
          '--',
          '--nocapture',
        ]);
        const cases = [
          ...tests.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu),
        ].map((m) => ({ id: m[1]!, status: m[2]! }));
        assert.deepEqual(cases.map((c) => c.id).sort(), expected);
        assert(cases.every((c) => c.status === 'ok'));
        assert(
          tests.stdout.includes(
            '6 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;',
          ),
        );
        command('build', [
          'build',
          '--locked',
          '-p',
          'ai-game-ui-host',
          '--bin',
          'ui-runtime-v2',
        ]);
        const binary = join(out, 'ui-runtime-v2.exe');
        copyFileSync('target/debug/ui-runtime-v2.exe', binary);
        artifacts.push(binary);
        return {
          processBinary: { path: binary, sha256: hashFile(binary) },
          cases,
          rust: rust.report,
          ignoredRustUnaccepted: 112,
        };
      },
    },
  ],
  [process.argv[1]!, ...rustInputs(), rust.report],
  () => artifacts,
);
