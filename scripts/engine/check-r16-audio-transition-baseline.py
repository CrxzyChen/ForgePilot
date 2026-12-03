"""Preserve missing deadline evidence separately from passing stable signals."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-audio-transition-baseline')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-audio-transition-baseline/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}
try:
    stable = json.loads(source.read_text(encoding='utf-8'))
    assert stable['status'] == 'PASS' and not stable['failures']
    assert len(stable['cases']) == 15 and all(c['status'] == 'PASS' for c in stable['cases'])
    for path, expected in stable['hashes'].items():
        assert hashlib.sha256(Path(path).read_bytes()).hexdigest() == expected, 'CHANGED_INPUT: ' + path
    report['hashes'] = dict(stable['hashes'])
    for path in [source, Path(__file__), Path('docs/testing/R16-AUDIO-TRANSITION-BOUND.json')]:
        report['hashes'][str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
    report['cases'].append({'id': 'current-stable-evidence-integrity', 'status': 'PASS', 'cases': 15})
    assert 'transition-deadline' in stable['unmeasured']
    assert all(int(w['targetQpcNs']) - int(w['windowQpcNs']) <= 0 for w in stable['windows'])
    report['cases'].append({'id': 'endpoint-transition-within200ms', 'status': 'FAIL',
                            'reason': 'STABLE_WINDOWS_DO_NOT_PROVE_TRANSITION_DEADLINE'})
    report['baseline'] = 'EXPECTED_MISSING_EVIDENCE_REPRODUCED'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(1)
