"""Capture native mailbox checks and relevant script-host library regressions."""
import hashlib
import json
import pathlib
import re
import subprocess
import tempfile

root = pathlib.Path(__file__).resolve().parents[1]
base = root / 'artifacts/r10-native-persistence-mailbox-v1'
base.mkdir(parents=True, exist_ok=True)
output = pathlib.Path(tempfile.mkdtemp(prefix='run-', dir=base))
paths = sorted((root / 'crates/engine-runtime/src').rglob('*.rs'))
paths += [root / p for p in ['Cargo.lock', 'crates/engine-script-quickjs/src/native_execution_lockdown.js', 'scripts/check-r10-native-persistence-mailbox.py', 'docs/testing/R10-NATIVE-PERSISTENCE-MAILBOX-v1.json']]
paths += [root / 'docs/testing/R10-NATIVE-PERSISTENCE-BOUNDARY-v1.json']
def hashes():
    return {str(p.relative_to(root)).replace('\\', '/'): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before = hashes()
command = ['cargo', 'test', '-p', 'ai-game-runtime', '--lib', '--bin', 'game-runtime', '--offline', '--', '--nocapture']
result = subprocess.run(command, cwd=root, capture_output=True, text=True, encoding='utf-8')
(output / 'stdout.txt').write_text(result.stdout, encoding='utf-8')
(output / 'stderr.txt').write_text(result.stderr, encoding='utf-8')
names = [
    'mailbox_commits_scoped_requests_and_replays_explicit_outcomes',
    'mailbox_rolls_back_requests_inputs_and_result_consumption',
    'mailbox_rejects_invalid_receipts_and_checkpoint_without_mutation',
    'mailbox_bounds_capacity_and_rejects_expired_scope',
    'mailbox_preserves_unconsumed_outcome_across_restore',
]
ignored = sorted(re.findall(r'test (\S+) \.\.\. ignored', result.stdout))
allowed_ignored = sorted('tests::' + n for n in [
    'root_motion_quickjs_matches_typescript', 'root_crossfade_matches_typescript',
    'machine_root_consumption_matches_typescript', 'machine_root_rebase_matches_typescript',
    'layer_root_matches_typescript', 'layer_root_rebase_matches_typescript',
])
summary = re.search(r'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;', result.stdout)
binaries = [root / p for p in re.findall(r'Running unittests .* \(([^)]+)\)', result.stderr)]
adapter_test = 'restore_cannot_enable_undeclared_persistence_capability'
passed = (result.returncode == 0 and before == hashes() and summary is not None
          and ignored == allowed_ignored
          and all(f'test native_execution::persistence::tests::{name} ... ok' in result.stdout for name in names)
          and f'test tests::{adapter_test} ... ok' in result.stdout
          and 'test tests::source_selected_mailbox_process_round_trip ... ok' in result.stdout
          and 'test native_program::tests::compiled_persistence_model_rejects_mismatched_checkpoints ... ok' in result.stdout
          and 'test native_session::tests::persistence_tests::persistence_boundary_yields_and_resumes_without_consuming_remaining_frames ... ok' in result.stdout
          and 'test native_session::tests::persistence_tests::persistence_boundary_last_tick_failure_and_default_contract ... ok' in result.stdout
          and len(binaries) == 2 and all(p.is_file() for p in binaries))
report = {'status': 'PASS' if passed else 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Native execution mailbox and library regression; no storage dispatch or full SDK acceptance',
          'command': command, 'exitCode': result.returncode, 'tests': names,
          'adapterTest': adapter_test,
          'integrationTests': ['native_program::tests::compiled_persistence_model_rejects_mismatched_checkpoints', 'tests::source_selected_mailbox_process_round_trip'],
          'passed': sum(int(n) for n in re.findall(r'test result: ok\. (\d+) passed;', result.stdout)),
          'ignored': ignored, 'hashes': before,
          'testBinaries': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in binaries if p.is_file()}}
(output / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(report['status'], output, flush=True)
if not passed:
    print(result.stdout[-5000:], result.stderr[-5000:])
raise SystemExit(0 if passed else 1)
