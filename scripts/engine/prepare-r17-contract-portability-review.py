"""Read-only repair preparation; never reclassifies a historical gate failure."""
import hashlib
import json
import re
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-contract-portability-repair'
BASE.mkdir(parents=True, exist_ok=True)


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    path = Path(path).resolve()
    return {'path': path.relative_to(ROOT).as_posix(), 'sha256': sha(path)}


history_path = ROOT / 'artifacts/engine-functional/r17-native-scene-source-capture/contract-failure-review-JEry9P/record.json'
history = read(history_path)
assert history['status'] == 'PREEXISTING_FAILURES_REPRODUCED_WITH_PRIOR_CONTRACT_SOURCE'
evolution_path = ROOT / 'docs/design/ENGINE-CONTRACT-EVOLUTION.json'
evolution = read(evolution_path)
entry = next(e for e in evolution['entries'] if e['path'] == 'schemas/game-sdk-description.schema.json' and e['kind'] == 'ADD_PROJECT9_DISCOVERY_MANIFEST')
before = ROOT / entry['beforeSnapshot']
assert sha(before) == entry['beforeSha256']
original = before.read_bytes()
needle = b'"game-project/8"'
assert original.count(needle) == 1
reconstructed = original.replace(needle, needle + b',\n              "game-project/9"')
assert hashlib.sha256(reconstructed).hexdigest() == entry['afterSha256']
prior = json.loads(reconstructed)
current_path = ROOT / entry['path']
current = read(current_path)
expected = json.loads(reconstructed)
expected['allOf'][0]['then']['properties']['manifestVersion']['enum'].append('game-project/10')
capabilities = expected['properties']['operations']['items']['properties']['requiredCapability']['enum']
capabilities.insert(capabilities.index('native-scene-audio/1') + 1, 'native-scene-audio/2')
assert current == expected, 'Current schema has changes beyond the two identified R16 additions'

out = Path(tempfile.mkdtemp(prefix='preimplementation-', dir=BASE))
recovered = out / 'reconstructed-project9-schema.json'
recovered.write_bytes(reconstructed)
paths = sorted((ROOT / 'studio/contracts').rglob('*.ts')) + [
    current_path, evolution_path,
    ROOT / 'scripts/check-r10-architecture-contracts.ts',
    ROOT / 'scripts/r10/architecture-contracts.ts',
    ROOT / 'scripts/r10/contract-evolution.ts',
    ROOT / 'docs/design/R16-GAME-UI-AUDIO-CONTRACT.json',
    ROOT / 'docs/design/R16-DELIVERY-CONTRACT.json',
    ROOT / 'docs/testing/ROUND-17-CRITERIA.md',
    ROOT / 'docs/testing/ROUND-18-CRITERIA.md',
    ROOT / 'docs/testing/ENGINE-ACCEPTANCE-POLICY-v2.md',
    ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
]
snapshots = {}
uses = []
for path in paths:
    destination = out / 'sources' / path.relative_to(ROOT)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(path.read_bytes())
    snapshots[path.relative_to(ROOT).as_posix()] = {'source': ref(path), 'snapshot': ref(destination)}
    if path.is_relative_to(ROOT / 'studio/contracts'):
        for number, line in enumerate(path.read_text(encoding='utf8').splitlines(), 1):
            if re.search(r'\b(?:Buffer|TextEncoder|TextDecoder|AbortSignal)\b', line):
                uses.append({'path': path.relative_to(ROOT).as_posix(), 'line': number, 'text': line.strip()})

record = {
    'identity': 'r17-contract-portability-repair-preparation/1',
    'status': 'STATIC_MAPPING_NOT_RUN',
    'historicalFailure': ref(history_path),
    'historicalIsolatedDiagnosticCount': len(history['isolatedDiagnosticsCurrent']),
    'currentGateExecution': 'NOT_RUN_PENDING_SERIAL_MEASUREMENT_COMPLETION',
    'historicalInputsStillMatching': [path for path, digest in history['inputs'].items() if (ROOT / path).is_file() and sha(ROOT / path) == digest],
    'historicalInputsChanged': [path for path, digest in history['inputs'].items() if (ROOT / path).is_file() and sha(ROOT / path) != digest],
    'reconstructedR15Predecessor': {'artifact': ref(recovered), 'expectedHistoricalSha256': entry['afterSha256'], 'method': 'Reconstructed by the exact one-line project9 addition to the preserved R14 bytes; hash matches the registered R15 afterSha256. This is reconstructed evidence, not a newly discovered original capture.'},
    'currentSchema': ref(current_path),
    'schemaChanges': [
        {'pointer': '/allOf/0/then/properties/manifestVersion/enum', 'before': prior['allOf'][0]['then']['properties']['manifestVersion']['enum'], 'current': current['allOf'][0]['then']['properties']['manifestVersion']['enum']},
        {'pointer': '/properties/operations/items/properties/requiredCapability/enum', 'before': prior['properties']['operations']['items']['properties']['requiredCapability']['enum'], 'current': current['properties']['operations']['items']['properties']['requiredCapability']['enum']},
    ],
    'contractGlobalTokenReview': {'status': 'STATIC_MAPPING_NOT_RUN', 'uses': uses, 'scope': 'Text occurrences only; not a current compiler result or proof of all runtime reachability.'},
    'snapshots': snapshots,
    'next': 'After existing host and GUI matrices and registration finish, run the unchanged P65-02 gate as the current failure baseline. Repair portability and the precise authorized R16 schema evolution without adding Node or browser I/O ambient libraries, weakening original assertions, or relabeling historical failures. Inspect current diagnostics before choosing the implementation.',
    'qualification': 'NOT_RUN',
    'formalAdmission': False,
}
(out / 'review.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'review': str(out / 'review.json'), 'status': record['status'], 'snapshots': len(snapshots), 'historicalDiagnostics': record['historicalIsolatedDiagnosticCount']}))
