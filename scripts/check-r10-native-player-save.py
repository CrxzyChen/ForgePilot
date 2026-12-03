"""Run actual embedded Player persistence tests and bind explicit source/test bytes."""
import hashlib
import json
import pathlib
import re
import subprocess
import tempfile
import sys
import os

root = pathlib.Path(__file__).resolve().parents[1]
worker = '--worker' in sys.argv
window = '--window' in sys.argv
if worker and window:
    raise SystemExit('Select only one test scope')
base = root / ('artifacts/r10-native-player-window-save-v1' if window else 'artifacts/r10-native-player-worker-save-v1' if worker else 'artifacts/r10-native-player-save-v1')
base.mkdir(parents=True, exist_ok=True)
output = pathlib.Path(tempfile.mkdtemp(prefix='run-', dir=base))
paths = [
    'crates/player/src/native_player.rs', 'crates/player/src/native_player_save.rs',
    'crates/player/src/native_player_persistence_dispatch.rs',
    'crates/player/src/storage/files.rs', 'crates/engine-runtime/src/admission/mod.rs',
    'crates/engine-runtime/src/native_execution/checkpoint.rs',
    'crates/engine-runtime/src/native_execution.rs',
    'crates/engine-runtime/src/native_execution/state.rs',
    'crates/engine-runtime/src/native_execution/persistence.rs',
    'scripts/check-r10-native-player-save.py', 'docs/testing/R10-NATIVE-PLAYER-SAVE-v1.json',
    'Cargo.lock',
    'crates/player/src/main.rs', 'crates/player/src/native_player_worker.rs',
    'crates/player/src/native_persistence_window.rs',
    'crates/player/src/native_persistence_window_test.rs',
    'crates/player/src/native_schedule.rs', 'crates/player/src/native_input_audit.rs',
]
if window:
    paths += ['docs/testing/R10-NATIVE-PLAYER-WINDOW-SAVE-v1.json']
if worker:
    paths += ['crates/player/src/native_player_worker.rs', 'crates/player/src/native_player_worker_save_test.rs', 'crates/player/src/main.rs', 'docs/testing/R10-NATIVE-PLAYER-WORKER-SAVE-v1.json']
    paths += ['docs/testing/R10-NATIVE-PLAYER-SDK-SAVE-v1.json']
def hashes():
    return {p: hashlib.sha256((root / p).read_bytes()).hexdigest() for p in paths}
paths = sorted(set(paths + [str(p) for p in (root / 'crates').rglob('*') if p.is_file()] + ['docs/testing/R10-PHYSICS-PLAYER-SAVE-v1.json']))
before = hashes()
command = ['cargo', 'test', '-p', 'ai-game-player', '--bin', 'ai-game-player', 'native_persistence_window::' if window else 'native_player_worker::save_tests' if worker else 'native_player::', '--offline', '--', '--nocapture']
environment = os.environ.copy()
environment.pop('R10_PLAYER_SAVE_ACTOR', None)
environment.pop('R10_PLAYER_SAVE_ACTOR_ROOT', None)
environment.pop('R10_PLAYER_SDK_READER', None)
if worker:
    environment['R10_PLAYER_SAVE_EVIDENCE_DIR'] = str(output)
result = subprocess.run(command, cwd=root, env=environment, capture_output=True, text=True, encoding='utf-8')
(output / 'stdout.txt').write_text(result.stdout, encoding='utf-8')
(output / 'stderr.txt').write_text(result.stderr, encoding='utf-8')
expected = [
    'native_player_save_restores_state_and_presentation',
    'native_player_save_failures_preserve_world_and_slot',
    'native_player_save_rejects_source_model_mismatch',
]
if worker:
    expected = ['native_player_worker_save_restores_and_separates_receipts', 'native_player_worker_save_updates_cancellation_target', 'native_player_worker_save_failure_is_nonterminal', 'native_player_worker_save_cross_process', 'native_player_worker_sdk_persistence_dispatch', 'native_player_worker_sdk_persistence_failures']
if window:
    expected = ['window_persistence_restores_input_and_clock_without_extra_tick', 'window_persistence_close_drains_committed_save', 'window_persistence_cancel_queued_request_without_dispatch']
ignored = [] if window else ['native_player_worker::save_tests::scene_restore_tests::exported_scene_save_actor' if worker else 'native_player::scenes::tests::player_scenes_exported_package_actor']
passed_count = 3 if window else 10 if worker else 25
passed = (result.returncode == 0 and before == hashes()
          and all(re.search(r'test .*::' + name + r' \.\.\. ok', result.stdout) for name in expected)
          and all(name + ' ... ignored, requires' in result.stdout for name in ignored)
          and f'{passed_count} passed; 0 failed; {len(ignored)} ignored' in result.stdout)
binary = re.search(r'Running unittests .* \(([^)]+)\)', result.stderr)
binary_path = root / binary.group(1) if binary else None
passed = passed and binary_path is not None and binary_path.is_file()
cross_process = None
sdk_dispatch = None
if worker:
    cross_path = output / 'cross-process/result.json'
    if cross_path.is_file():
        cross_process = json.loads(cross_path.read_text(encoding='utf-8'))
        cross_process['artifacts'] = {
            str(p.relative_to(output)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted((output / 'cross-process').iterdir()) if p.is_file()
        }
    passed = passed and cross_process is not None and cross_process.get('status') == 'PASS'
    sdk_path = output / 'sdk-dispatch/result.json'
    if sdk_path.is_file():
        sdk_dispatch = json.loads(sdk_path.read_text(encoding='utf-8'))
        sdk_dispatch['artifacts'] = {str(p.relative_to(output)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(sdk_path.parent.iterdir()) if p.is_file()}
    passed = passed and sdk_dispatch is not None and sdk_dispatch.get('status') == 'PASS'
report = {'status': 'PASS' if passed else 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Player window controller with real Worker and disk; no Winit window, GPU or OS input qualification' if window else 'Rust Player Worker including separate writer/reader processes; not window or SDK qualification' if worker else 'Embedded Player Rust test binary, not a window or cross-process save qualification',
          'command': command, 'exitCode': result.returncode, 'tests': expected, 'regressionTests': passed_count - len(expected), 'passed': passed_count, 'ignored': ignored,
          'hashes': before,
          'crossProcess': cross_process,
          'sdkDispatch': sdk_dispatch,
          'testBinary': str(binary_path),
          'testBinarySha256': hashlib.sha256(binary_path.read_bytes()).hexdigest() if binary_path and binary_path.is_file() else None}
(output / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(report['status'], output, flush=True)
if not passed:
    print(result.stdout[-6000:], result.stderr[-6000:])
raise SystemExit(0 if passed else 1)
