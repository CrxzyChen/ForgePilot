"""Preserve historical absence of a pre-commit bound; no current-source claim."""
import hashlib
import json
from pathlib import Path
import tempfile

source = Path('artifacts/engine-functional/R16/studio-audio-journey-capture/run-PEi2xe/result.json')
receipt = json.loads(source.read_text(encoding='utf8'))
root = Path(receipt['cases'][0]['details']['destination'])
capture_path = root / 'result.json'
capture = json.loads(capture_path.read_text(encoding='utf8'))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert receipt['status'] == 'PASS' and capture['status'] == 'CAPTURED_NOT_QUALIFIED'
assert digest(capture_path) == receipt['artifactHashes'][str(capture_path)]
assert capture['final']['publications'] and not (root / 'native-precommit.json').exists()
assert all(p['stage'] == 'publication-observed' for p in capture['final']['publications'])
base = Path('artifacts/engine-functional/r16-studio-precommit-baseline')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-studio-precommit-baseline/1', 'status': 'FAIL',
          'baseline': 'EXPECTED_MISSING_PRECOMMIT_BOUND_REPRODUCED',
          'scope': 'Historical raw capture only; old product source is not current acceptance.',
          'cases': [{'id': 'historical-raw-capture-bound', 'status': 'PASS'},
                    {'id': 'studio-committed-action-endpoint-deadline', 'status': 'FAIL',
                     'reason': 'PUBLICATION_RECEIPT_IS_NOT_A_PRECOMMIT_LOWER_BOUND'}],
          'hashes': {str(p): digest(p) for p in [source, capture_path, Path(__file__),
                     Path('docs/testing/R16-STUDIO-AUDIO-PRECOMMIT-BOUND.json')]}}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json'), 'cases': report['cases']}))
raise SystemExit(1)
