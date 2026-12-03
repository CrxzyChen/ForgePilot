import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-ui-player-state-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
function files(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(root, entry.name))
      : [join(root, entry.name)],
  );
}
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    ...files('crates/player'),
    ...files('crates/ui'),
    'schemas/native-ui-state-component.json',
    'tests/fixtures/r10-ui-source/menu.ui.json',
    'docs/testing/R10-NATIVE-UI-PLAYER-SOURCE-v1.json',
    'docs/testing/R10-NATIVE-UI-PLAYER-STATE-v1.json',
    'docs/testing/R10-NATIVE-UI-PLAYER-RESTORE-INPUT-v1.json',
    'docs/testing/R10-NATIVE-UI-PAINT-CACHE-v1.json',
    'docs/testing/R10-NATIVE-UI-WINDOW-RECOVERY-v1.json',
    'docs/testing/R10-NATIVE-UI-RECOVERY-CLOSE-v1.json',
    'scripts/check-r10-native-ui-player-state.ts',
  ]),
];
const hashes = () =>
  Object.fromEntries(
    paths.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  );
const before = hashes();
const command = [
  'test',
  '--locked',
  '-p',
  'ai-game-player',
  '--bin',
  'ai-game-player',
  'ui_',
];
const result = spawnSync('cargo', command, {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 300000,
  maxBuffer: 8 * 1024 * 1024,
});
writeFileSync(join(out, 'cargo.log'), result.stdout + result.stderr);
const required = [
  'native_ui_recovery_close_drains_receipt_without_resuming',
  'native_ui_window_recovery_preserves_committed_paint_and_resets_focus',
  'native_ui_single_text_change_rebuilds_only_affected_paint',
  'native_ui_cached_paint_matches_full_generation_after_invalidation',
  'native_ui_committed_world_restore_and_worker_receipts',
  'shared_binding_idle_coalescing_flags_and_tombstones',
  'native_ui_state_patch_is_atomic_and_equal_updates_keep_paint',
  'state_bundle_binds_actual_source_to_authority_and_preserves_legacy_boundary',
  'native_ui_window_retains_layout_and_paint_between_frames',
];
let error: string | undefined;
try {
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const name of required)
    assert(
      result.stdout.includes(`::${name} ... ok`),
      `Missing executed case: ${name}`,
    );
  assert.deepEqual(hashes(), before);
} catch (e) {
  error = String(e);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: error ? 'FAIL' : 'PASS',
      command: ['cargo', ...command],
      exitCode: result.status,
      required,
      summary: result.stdout.match(/test result:.*$/mu)?.[0],
      error,
      sources: before,
      ordinaryExport: 'NOT_RUN',
      physicalWindow: 'NOT_RUN',
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', out, error }));
if (error) process.exitCode = 1;
