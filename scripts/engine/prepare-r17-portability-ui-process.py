"""Current UI binary input for unchanged host cancellation regressions only."""
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='ui-process-', dir=ROOT / 'artifacts/engine-functional/r17-contract-portability-repair'))
paths = [p for folder in ['crates/ui','crates/ui-host','crates/servers/text','crates/engine-core'] for p in (ROOT/folder).rglob('*')] + [ROOT / name for name in ['third-party/ai-game-sans-sc/AIGameSansSC.ttf', 'third-party/noto-sans-sc/NotoSansSC.ttf', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', '.cargo/config.toml', 'scripts/engine/check-r16-ui-host-v2.ts', 'docs/design/R17-CONTRACT-PORTABILITY-REPAIR-v1.json']] + [Path(__file__).resolve()]
paths = [path for path in paths if path.is_file()]
sha = lambda path: hashlib.sha256(Path(path).read_bytes()).hexdigest()
hashes = {path.relative_to(ROOT).as_posix(): sha(path) for path in paths}
commands = [['rustc', '--version', '--verbose'], ['cargo', '--version', '--verbose'], ['cargo', 'test', '--locked', '-p', 'ai-game-ui-host', '--bin', 'ui-runtime-v2', '--', '--nocapture'], ['cargo', 'build', '--locked', '-p', 'ai-game-ui-host', '--bin', 'ui-runtime-v2']]


def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


before = {'identity': 'r17-portability-ui-process-input/1', 'status': 'FROZEN_BEFORE_BUILD', 'scope': 'Actual current UI process and original six Rust unit identities as input to unchanged UI host cancellation regression. Not original session-gate admission, R16 closure, physical UI, audio, memory or performance qualification.', 'commands': commands, 'hashes': hashes, 'formalAdmission': False}
write(OUT / 'before.json', before)
for path in paths:
    target = OUT / 'source-snapshots' / path.relative_to(ROOT)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(path.read_bytes())
result = {**before, 'status': 'RUNNING', 'commands': []}
write(OUT / 'result.json', result)
expected = sorted(['protocol::tests::safe_revision_exhaustion_preserves_state_and_still_allows_close', 'tests::byte_framing_is_bounded_and_oversized_suffix_never_dispatches', 'tests::exact_protocol_source_and_request_rejections_leave_session_unopened', 'tests::input_capture_invalid_points_blur_close_and_fresh_tokens', 'tests::ordered_mutations_observation_and_offscreen_state_are_atomic', 'tests::semantic_tab_two_hundred_rows_and_observation_modes_match'])
try:
    for index, command in enumerate(commands):
        completed = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace')
        (OUT / f'{index}.stdout.txt').write_text(completed.stdout, encoding='utf8')
        (OUT / f'{index}.stderr.txt').write_text(completed.stderr, encoding='utf8')
        result['commands'].append({'command': command, 'exitCode': completed.returncode})
        assert completed.returncode == 0, command
        if index == 2:
            cases = re.findall(r'^test (\S+) \.\.\. (\S+)$', completed.stdout, re.M)
            assert sorted(name for name, _ in cases) == expected
            assert all(status == 'ok' for _, status in cases)
            assert '6 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;' in completed.stdout
            binary = re.search(r'Running unittests[^\r\n]*\(([^)]+\.exe)\)', completed.stderr).group(1)
            shutil.copyfile(ROOT / binary, OUT / 'ui-runtime-v2-tests.exe')
            result['rustCases'] = cases
        write(OUT / 'result.json', result)
    copied = OUT / 'ui-runtime-v2.exe'
    shutil.copyfile(ROOT / 'target/debug/ui-runtime-v2.exe', copied)
    assert all(sha(ROOT / path) == digest for path, digest in hashes.items())
    result['cases'] = [{'id': 'current-scoped-ui-process-input', 'status': 'PASS', 'details': {'processBinary': {'path': str(copied), 'sha256': sha(copied)}}}]
    result['status'] = 'SCOPED_CURRENT_UI_PROCESS_AND_SIX_UNITS_VERIFIED'
    result['qualification'] = 'NOT_RUN'
except Exception as error:
    result['status'] = 'FAIL'
    result['error'] = repr(error)
    raise
finally:
    write(OUT / 'result.json', result)
    print(json.dumps({'result': str(OUT / 'result.json'), 'status': result['status']}), flush=True)
