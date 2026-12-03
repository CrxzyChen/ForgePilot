"""Record scoped current cache evidence without promoting formal acceptance."""
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(path):
    with (ROOT / path).open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()
def ref(path):
    return dict(path=path, sha256=sha(path))

receipts = {
    'composition': ('artifacts/engine-functional/R17/P88-01-cache-composition/run-CMK1cj/result.json', 2),
    'lifecycle': ('artifacts/engine-functional/R17/P88-01-managed-cache-lifecycle/run-RxCvCD/result.json', 11),
    'adapter': ('artifacts/engine-functional/R17/P88-01-native-cache-adapter/run-RVpUK2/result.json', 1),
    'workingCancellation': ('artifacts/engine-functional/R17/P88-01-authoring-working-cancel/run-i5KjTu/result.json', 2),
    'architecture': ('artifacts/r10-architecture/P68-01/run-dl0xfq/result.json', 4),
    'typeLint': ('artifacts/engine-functional/r17-managed-native-cache-verification/run-UPhdZt/result.json', None),
}
verified = {}
for name, (path, count) in receipts.items():
    data = read(path)
    assert data['status'] == 'PASS'
    if count is not None:
        assert len(data['cases']) == count
        assert all(case['status'] == 'PASS' for case in data['cases'])
        assert data['failures'] == data['skips'] == data['changedInputs'] == []
    else:
        assert data['diagnostics'] == data['lintExitCode'] == 0
    for mapping in ('hashes', 'artifactHashes'):
        for source, expected in data.get(mapping, {}).items():
            assert sha(source) == expected, (name, source)
    verified[name] = dict(**ref(path), cases=count, declaredBindingsChecked=True)

baseline = 'artifacts/engine-functional/R17/P88-01-cache-composition/run-ijQDx1/result.json'
prior = read(baseline)
assert len(prior['failures']) == 2 and not prior['changedInputs']
assert all('ordinary preview did not populate native cache' in case['error'] for case in prior['cases'])
for source, snapshot in prior['sourceSnapshots'].items():
    assert sha(str(Path(baseline).parent / snapshot)) == prior['hashes'][source]
original = 'artifacts/engine-functional/R17/P88-01-managed-cache-lifecycle/run-ttShAN/result.json'
assert len(read(original)['failures']) == 1
base = ROOT / 'artifacts/engine-functional/r17-cache-composition-record'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
protected = {p: sha(p) for p in ('docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'lib/roadmap.ts', 'docs/design/R17-MANAGED-NATIVE-COMPILE-CACHE-v1.json')}
record = dict(identity='r17-cache-composition-record/1', status='SCOPED_CURRENT_FUNCTIONAL_EVIDENCE',
              productChange='Move existing trusted compileCache port from TaskServiceConnection to serveComputeService options in compute-service-host.ts; this enables the already implemented owner on the ordinary source preview path.',
              verification=verified, preservedBaseline=ref(baseline), preservedOriginalLifecycleFailure=ref(original),
              originalFailureExplanation='Original test incorrectly required cache availability after every killed worker. The frozen contract permits preserving unknown content and disabling caching. Observed Node temporary file e5e349e8.W04D0m remains preserved. V2 checks real error, zero leases, exact unknown-content reason, preserved files and successful uncached recovery; original test and failed result are unchanged.',
              observed=dict(retainedBytes=3943036, retainedFiles=940, byteLimit=8388608, fileLimit=1024, hits='NOT_INSTRUMENTED', transientWriteBudget='NOT_ENFORCED'),
              limitations=['Source-mode composition only; bundled ordinary delivery remains NOT_RUN for this fix.', 'No full latency qualification, current control/child RSS, links/unowned-root recovery matrix or R18 long run in this receipt.', 'Two preview operations establish functional cache wiring, not cache hits or the original 72-change regression workload.', 'R16 second physical audio output remains DEFERRED_NOT_RUN.'],
              next=['Complete remaining managed cache ownership/recovery and ordinary bundled path checks.', 'Rerun original R17 72-change, 8-warm/24-measured regression without changing budgets; implement independent v2 qualification profiles and actual control/child RSS measurement.', 'Continue R16 current host/SDK evidence, GPU frame association and bounded memory qualification under policy v2; formal dependencies remain.'],
              protected=protected, qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48))
(out / 'record.json').write_text(json.dumps(record, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes()
(out / 'status-before.json').write_bytes(before)
status = json.loads(before)
assert 'currentManagedNativeCache' not in status, 'Record already installed'
status['currentManagedNativeCache'] = ref(str((out / 'record.json').relative_to(ROOT)))
status['next'][0] = 'Current source composition is connected and scoped lifecycle/retained-capacity tests pass; complete remaining ownership/recovery and ordinary bundled path verification, then unchanged 72-change/8-warm/24-measured regression, v2 independent qualification and actual control/child RSS. See currentManagedNativeCache; earlier probe-only claims remain historical.'
status['next'][2] = 'R16 current evidence, complete GPU frame association and bounded memory qualification remain unresolved under policy v2; physical second output remains DEFERRED_NOT_RUN. Formal accepted 33/48 and R17/R18 dependencies remain unchanged.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
assert all(sha(p) == h for p, h in protected.items())
print(json.dumps(dict(record=str(out / 'record.json'), currentCases=20, qualification='NOT_RUN', formalProgress='33/48')))
