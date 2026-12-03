"""Audit native shadow-pass delivery; never promote incomplete host/round scope."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASELINE = ROOT / 'artifacts/engine-functional/r17-player-gpu-shadow/run-zqvo661k/result.json'
bindings = {}


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    with path.open('rb') as f:
        value = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or expected == value, str(path)
    bindings[str(path)] = value
    return value


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8'))


def main():
    assert len(sys.argv) == 5, 'current, legacy-v3, checks, architecture guard receipts'
    current_path, legacy_path, checks_path, guard_path = map(Path, sys.argv[1:])
    baseline = read(BASELINE)
    assert baseline['status'] == 'FAIL' and len(baseline['cases']) == 2
    for source, sha in baseline['hashes'].items():
        bind(BASELINE.parent / baseline['sourceSnapshots'][source], sha)
    for row in baseline['cases']:
        assert row['status'] == 'FAIL' and row['exitCode'] == 1 and row['requests'] == []
        assert (BASELINE.parent / row['id'] / 'stderr.jsonl').read_text().strip() == '[player] PLAYER_CONTROL_SELECTION'
    bind(BASELINE)
    original_tests = str(ROOT / 'crates/player/src/player_control_stdio_tests.rs')
    assert (ROOT / original_tests).read_text().startswith((BASELINE.parent / baseline['sourceSnapshots'][original_tests]).read_text())
    original_gpu = str(ROOT / 'crates/player/src/renderer_gpu_diagnostics.rs')
    old = (BASELINE.parent / baseline['sourceSnapshots'][original_gpu]).read_text()
    assert (ROOT / original_gpu).read_text().split('#[cfg(test)]', 1)[1] == old.split('#[cfg(test)]', 1)[1]
    samples = []
    for path, protocol, fmt in [(current_path, 'native-player-control/4', 'native-player-gpu-observation/2'),
                                (legacy_path, 'native-player-control/3', 'native-player-gpu-observation/1')]:
        report = read(path)
        assert report['status'] == 'PASS' and len(report['cases']) == 2
        for p, sha in {**report['hashes'], **report['artifacts']}.items():
            bind(p, sha)
        bind(path)
        for row in report['cases']:
            assert row['status'] == 'PASS' and row['exitCode'] == 0 and row['readerErrors'] == []
            assert row['terminal']['outstandingContexts'] == 0 and row['terminal']['complete'] and row['terminal']['succeeded']
            assert row['close']['protocol'] == protocol and row['close']['status'] == 'CLOSED'
            assert all(row['close']['data'][k] for k in ['teardownComplete', 'workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased'])
            raw = [json.loads(line) for line in (path.parent / row['id'] / 'stdout.jsonl').read_text().splitlines() if line.startswith('{')]
            replies = [v for v in raw if v.get('protocol') == protocol]
            assert replies == [row['attached'], *[r['reply'] for r in row['requests']]]
            gpu = [v['data'] for v in replies if v['status'] == 'GPU_OBSERVED']
            assert gpu == row['gpuSnapshots'] and len(gpu) == 2 and gpu[1]['frame'] > gpu[0]['frame']
            for value in gpu:
                assert value['format'] == fmt and value['presentSubmitted'] and value['qualification'] == 'NOT_EVALUATED'
                assert value['sourceTick'] <= value['tick'] and value['deviceGeneration'] > 0
                assert value['sourceSession'].startswith('session:')
                a, b = int(value['rawStart']), int(value['rawEnd'])
                assert 0 <= a <= b <= 2**64-1 and value['timestampPeriodNs'] > 0
                assert abs(value['mainRenderPassMs'] - (b-a)*value['timestampPeriodNs']/1000000) < 1e-9
                if protocol.endswith('/3'):
                    assert 'shadowRenderPass' not in value
                    continue
                shadow = value['shadowRenderPass']
                if row['id'] == 'controller-full-models':
                    assert shadow['status'] == 'MEASURED'
                    start, end = int(shadow['rawStart']), int(shadow['rawEnd'])
                    assert 0 <= start <= end <= a
                    assert abs(shadow['durationMs'] - (end-start)*value['timestampPeriodNs']/1000000) < 1e-9
                else:
                    assert shadow == dict(status='NOT_EXECUTED', rawStart=None, rawEnd=None, durationMs=None)
                samples.append(dict(project=row['id'], frame=value['frame'], mainMs=value['mainRenderPassMs'], shadow=shadow))
    checks = read(checks_path)
    assert [(r['name'], r['expected']) for r in checks] == [('gpu', 4), ('stdio', 10), ('build', None)]
    for check in checks:
        assert check['exit'] == 0
        text = Path(check['log']).read_text()
        if check['expected'] is not None:
            count = check['expected']
            assert check['passed'] == count == len(re.findall(r'^test \S+ \.\.\. ok$', text, re.M))
            assert f'test result: ok. {count} passed; 0 failed; 0 ignored;' in text
        bind(check['log'])
    guard = read(guard_path)
    assert guard['status'] == 'PASS' and len(guard['cases']) == 4
    assert guard['skips'] == guard['failures'] == guard['changedInputs'] == []
    for p, sha in guard['hashes'].items():
        bind(p, sha)
    for path in [Path(__file__), checks_path, guard_path]:
        bind(path)
    out = Path(tempfile.mkdtemp(prefix='record-', dir=BASELINE.parent.parent))
    result = dict(identity='r17-player-gpu-shadow-record/1', status='PASS',
                  scope='EXPLICIT_NATIVE_CONTROL_V4_MAIN_AND_SHADOW_ONLY',
                  baseline=str(BASELINE), current=str(current_path), legacy=str(legacy_path),
                  tests=str(checks_path), guard=str(guard_path), samples=samples,
                  bindings=bindings, qualification='NOT_RUN', formalAdmission=False,
                  limits=['Studio/MCP/GUI remain on control/3; native support alone is not ordinary host delivery.',
                          'No upload, compute, queue wait, compositor, physical display or complete frame qualification.',
                          'R16 historical source-bound Player evidence remains historical after these source changes.',
                          'Second physical audio endpoint remains DEFERRED_NOT_RUN; formal progress stays 33/48.'])
    target = out / 'record.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(path=str(target), status='PASS', sha256=bind(target), samples=len(samples))))


if __name__ == '__main__':
    main()
