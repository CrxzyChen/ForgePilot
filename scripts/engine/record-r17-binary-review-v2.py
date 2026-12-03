"""Bind scoped binary review evidence without promoting formal engine acceptance."""
import hashlib
import json
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


@lru_cache(maxsize=None)
def sha_resolved(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def sha(path):
    return sha_resolved((ROOT / path).resolve())


def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(path))


def verify(bindings):
    for path, expected in bindings.items():
        assert sha(Path(path)) == expected, path


paths = dict(
    baseline='artifacts/engine-functional/R17/P88-01-binary-review-v2/run-xyg92M/result.json',
    journey='artifacts/engine-functional/R17/P88-01-binary-review-v2/run-gwDnqt/result.json',
    controls='artifacts/engine-functional/R17/P88-01-binary-review-controls/run-Ut8tpB/result.json',
    completeText='artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-cdABps/result.json',
    aggregateAdmission='artifacts/engine-functional/R17/P88-01-paged-proposal-admission-v2/run-ZjUyq5/result.json',
    admissionControls='artifacts/engine-functional/R17/P88-01-paged-admission-controls/run-3fclmS/result.json',
    filePageControls='artifacts/engine-functional/R17/P88-01-review-page-controls/run-ztjpMN/result.json',
    transactions='artifacts/engine-functional/R17/P88-01-changeset-regressions/run-29Mtw5/result.json',
    dependencies='artifacts/r10-architecture/P68-01/run-xlrPao/result.json',
    methods='artifacts/engine-functional/r17-binary-review-verification/run-BlPBEb/result.json',
)
data = {key: read(path) for key, path in paths.items()}
baseline = data['baseline']
assert baseline['scope'] == 'BASELINE' and baseline['status'] == 'FAIL'
assert len(baseline['cases']) == 3 and all(c['status'] == 'FAIL' for c in baseline['cases'])
assert all('CHANGESET_REVIEW_BINARY' in c['error'] for c in baseline['cases'])
assert baseline['skips'] == baseline['changedInputs'] == []
for source, copy in baseline['sourceSnapshots'].items():
    assert sha(Path(paths['baseline']).parent / copy) == baseline['hashes'][source]
verify(baseline['artifactHashes'])
observations_path = next(p for p in baseline['artifactHashes'] if p.endswith('observations.json'))
observations = read(Path(observations_path))['observations']
assert len(observations) == 3
assert all(o['sourceUnchangedOnFailure'] and o['failure']['code'] == 'CHANGESET_REVIEW_BINARY' for o in observations)
assert {o['nativeValidity']['kind'] for o in observations} == {'model-image', 'audio', 'static-glb'}
counts = dict(journey=3, controls=7, completeText=7, aggregateAdmission=4, admissionControls=6, filePageControls=6, transactions=3, dependencies=4)
for key, count in counts.items():
    result = data[key]
    assert result['status'] == 'PASS' and len(result['cases']) == count, key
    assert all(c['status'] == 'PASS' for c in result['cases']), key
    assert result['skips'] == result['changedInputs'] == [], key
    verify(result['hashes'])
    verify(result.get('artifactHashes', {}))
assert [c['id'] for c in data['journey']['cases']] == [c['id'] for c in baseline['cases']]
assert all(c['details']['restored'] for c in data['journey']['cases'])
recovery = data['transactions']['cases'][2]['details']
assert recovery['recoveryCases'] == len(recovery['checks']) == 8
assert all(c['passed'] for c in recovery['checks'])
methods = data['methods']
assert methods['status'] == 'PASS' and methods['diagnostics'] == methods['lintExitCode'] == 0
verify(methods['hashes'])
verify(methods['artifactHashes'])

# Preserve the initial new-control assertion correction, not a product success.
failure_path = Path('artifacts/engine-functional/R17/P88-01-binary-review-controls/run-6T7Pnk/result.json')
failure = read(failure_path)
freeze_path = failure_path.parent / 'failure-freeze.json'
freeze = read(freeze_path)
assert sha(failure_path) == freeze['receiptSha256']
assert len(failure['failures']) == 1
assert failure['failures'][0]['id'] == 'mcp-inline-fake-image-needs-review-and-rejects'
for source, item in freeze['inputs'].items():
    assert sha(Path(item['snapshot'])) == item['sha256'] == failure['hashes'][source]
verify(failure['artifactHashes'])

build_path = Path('artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json')
binding = read(build_path)
assert sha(Path(binding['executable'])) == binding['executableSha256']
drift = [p for p, h in binding['sourceHashes'].items() if sha(Path(p)) != h]
assert [Path(p).resolve() for p in drift] == [(ROOT / 'studio/contracts/commands/changesets.ts').resolve()]
verify(binding['protectedHashes'])
native_record_path = Path(next(p for p in data['journey']['artifactHashes'] if p.endswith('native-inspector-binding.json')))
verify(read(native_record_path)['sourceHashes'])

lines, maximum = 0, 0
for path in data['journey']['artifactHashes']:
    if path.endswith('.jsonl'):
        for line in (ROOT / path).read_bytes().splitlines(keepends=True):
            json.loads(line)
            assert len(line) <= 262144
            lines += 1
            maximum = max(maximum, len(line))

parent = ROOT / 'artifacts/engine-functional/r17-binary-review-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-binary-review-record/2',
    status='SCOPED_BINARY_BYTES_NATIVE_DECODE_REVIEW_AND_ATOMIC_INVERSE_VERIFIED',
    contract=ref(Path('docs/design/R17-BINARY-REVIEW-CONTRACT-v2.json')),
    recorder=ref(Path(__file__)),
    receipts={key: ref(Path(path)) for key, path in paths.items()},
    baseline=dict(rejectedCases=3, error='CHANGESET_REVIEW_BINARY', immutableInputs=len(baseline['sourceSnapshots']), validNativeAssets=3, sourceUnchanged=True),
    preservedControlFailure=dict(receipt=ref(failure_path), freeze=ref(freeze_path), reason='Incorrect error-family expectation in a new assertion. Existing strict argument rejection was successful; corrected only the expected CHANGESET_ARGUMENT_INVALID code.'),
    preservedHarnessFailures=[ref(Path(f'artifacts/engine-functional/R17/P88-01-binary-review-v2/{run}/result.json')) for run in ['run-xWJDEH','run-GTQi2c']],
    nativeReuse=dict(originalBuild=ref(build_path), scopedBinding=ref(native_record_path), originalSourceBindings=1940, unchangedBindings=1939, excludedNonNativeDrift=drift, scope='The unchanged native source/Cargo/decoder inputs and executable are reused. TS-only ChangeSet contract drift is disclosed; the previous whole-delivery build is not called current.'),
    actualWire=dict(responseLines=lines, maximumCompleteUtf8Bytes=maximum, limitBytes=262144),
    scopedCaseCounts=counts,
    binaryJourneys=[c['details'] for c in data['journey']['cases']],
    originalCrashRecoveryBoundaries=8,
    retainedAuthority='Snapshot receipt is delivery evidence only; native Codex permission, hash/base checks, audit, atomic apply and addressed inverse remain.',
    limitations=[
        'Three neutral generated fixtures establish PNG, PCM WAV and static GLB import/review/apply/inverse behavior. No external provider call, human media review, GPU rendering or playback is claimed.',
        'JPEG, MP3 and Vorbis OGG select existing validated native decoders; this increment does not include their full MCP import/inverse journeys or animation/other binary formats.',
        'The source MCP fixture uses the actual compute service with a host-owned private binary directory, explicitly started by its test owner. This does not establish packaged/default-host parity or current native runtime delivery qualification.',
        'Synthetic Rust fault injectors verify process cancellation, timeout, overflow and capacity retirement; they are not evidence of actual media decoding.',
        'One opening per host bounds concurrent collection/children. Eight retained sessions,128MiB review retention,32MiB selected-file and25MiB audio-inspection bounds remain; broader capacity, peak memory, sustained queue/cancel and latency qualification are NOT_RUN.',
        'Studio UI v2 review adoption, bundled parity and R16/R18 whole-round performance/device qualifications remain incomplete; deferred second physical audio output remains deferred.',
    ],
    next='Continue applicable Studio/bundled full-review delivery and measured workload/capacity qualifications. Preserve original48 tasks/192 cases and formal R16 dependency; do not elevate these scoped R17 construction passes to round acceptance.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33,total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes()
(out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentBinaryReview'] = ref(path)
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(path),binaryJourneys=3,controls=7,allScopedCases=sum(counts.values()),wireResponses=lines,maxWireBytes=maximum,formalProgress='33/48')))
