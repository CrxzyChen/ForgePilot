"""Preserve both native-cache probes; do not adopt a production cache."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def absolute(p):
    p = Path(p)
    return p if p.is_absolute() else ROOT / p
def read(p): return json.loads(absolute(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with absolute(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p):
    p = absolute(p)
    return dict(receipt=p.relative_to(ROOT).as_posix(), receiptSha256=sha(p))
def write(p, value): absolute(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p

prior_path = 'artifacts/engine-functional/r17-deferred-runners-record/record-6ry8am07/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']
verify(prior['protectedHashes'])
paths = ['artifacts/engine-functional/R17/P88-01-native-compile-cache-probe/run-m3EbYD/result.json', 'artifacts/engine-functional/R17/P88-01-native-compile-cache-probe/run-gv4Fjd/result.json']
support = []
observations = []
for p in paths:
    g = read(p)
    assert g['status'] == 'PASS' and len(g['cases']) == 3 and not g['failures'] and not g['skips'] and not g['changedInputs']
    verify({**g['hashes'], **g['artifactHashes']})
    if support: assert [c['id'] for c in g['cases']] == [c['id'] for c in support[0]['cases']]
    item = {**ref(p), 'status': 'PASS', 'scope': g['scope'], 'cases': g['cases'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
    support.append(item)
    for c in g['cases']:
        assert c['status'] == 'PASS'
        r = read(c['details']['report'])
        assert r['productEdits'] == 0 and len(r['samples']) == 10 and r['originalWholeWorkloadP95'] == 'NOT_RUN'
        assert r['samples'][0]['mode'] == 'disabled' and r['samples'][0]['phase'] == 'primer'
        assert r['samples'][1]['mode'] == 'enabled' and r['samples'][1]['phase'] == 'cold-cache-primer'
        medians = {}
        for metric in r['metrics']:
            selected = [s for s in r['samples'] if s['mode'] == metric['mode'] and s['phase'] == 'warm-probe']
            assert len(selected) == metric['samples'] == 4
            for phase in metric['phases']:
                values = [next(t['ms'] for t in s['timeline'] if t['phase'] == phase['phase']) for s in selected]
                assert values == phase['values']
                ordered = sorted(values); assert phase['medianMs'] == (ordered[1] + ordered[2]) / 2
                medians[(metric['mode'], phase['phase'])] = phase['medianMs']
        assert all(s['proposalParity'] for s in r['samples'])
        assert r['cache']['bytes'] <= 128 * 1024 * 1024 and r['cache']['entries'] <= 4096
        observations.append(dict(probe=ref(p), preset=r['preset'], observation=ref(c['details']['report']), freshWorkers=10, disabledBuildingMedianMs=medians[('disabled', 'building')], enabledBuildingMedianMs=medians[('enabled', 'building')], buildingMedianDifferenceMs=medians[('disabled', 'building')] - medians[('enabled', 'building')], cacheBytes=r['cache']['bytes'], cacheFiles=r['cache']['files'], limits='Four warm samples per mode, first operation only. Raw primers/outliers retained. Descriptive diagnostic differences, not full P95, isolated function CPU, RSS or root cause.'))
type_path = 'artifacts/engine-functional/r17-native-cache-probe-verification/run-1GOW3t/result.json'
types = read(type_path)
assert types['status'] == 'PASS' and types['diagnostics'] == types['lintExitCode'] == 0 and len(types['roots']) == 1
verify({**types['hashes'], **types['artifactHashes']})
failure_path = 'artifacts/engine-functional/r17-native-cache-probe-verification/run-BGiofo/result.json'
failure = read(failure_path)
assert failure['status'] == 'FAIL' and failure['diagnostics'] == 0 and failure['lintExitCode'] == 1
verify({**failure['hashes'], **failure['artifactHashes']})
contracts = [ref('docs/design/R17-NATIVE-COMPILE-CACHE-PROBE-v1.json'), ref('docs/design/R17-NATIVE-CACHE-PROBE-CHECKER-CORRECTION-v1.json')]
base = ROOT / 'artifacts/engine-functional/r17-native-cache-probe-record'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)); relative = out.relative_to(ROOT).as_posix()
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path); status = copy.deepcopy(old)
followup = dict(identity='r17-native-cache-probe-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), contracts=contracts, diagnostics=support, observations=observations, typeLint=ref(type_path), preservedTypeLintFailure=ref(failure_path), completeProbeSets=2, actualFreshWorkers=60, productEdits=0, noProductionEnvironmentChanges=True, currentSourceMode=True, currentFullP95Unchanged=True, originalBudgetReport=copy.deepcopy(status['currentRawControlMeasurement']['budgetReport']), checkerCorrection='Original 30-worker probe remains immutable. V2 removes an unused import, uses equivalent if/else and expresses owned-directory containment directly. Both full timing sets, cold generation and every outlier remain; no favorable sample selection.', observationLimit='V2 targeted type/lint ran concurrently at the start of that diagnostic; OS scheduling and filesystem cache effects are not isolated. Paired results guide implementation design only.', claim='Actual native cache enabled workers preserved exact operations, reviewed file diffs, approval state and source fingerprints. Both interleaved diagnostic sets show lower descriptive median pre-building intervals while using about 3.8 MiB/941 files per cache. Current full-workload three AI P95 failures remain unchanged. Production cache ownership/admission/eviction/invalidation/failure handling is not implemented or qualified.', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup); status['supplementalContracts'].extend(contracts)
for i, item in enumerate(support): status['support'][f'currentControl/nativeCompileCacheProbe/{i + 1}'] = item
status['support']['currentControl/nativeCompileCacheProbeTypeLint'] = {**ref(type_path), 'status': 'PASS', 'scope': 'Current diagnostic root and actual transitive TypeScript/lint', 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
status['preservedFailures'].append(ref(failure_path))
status['limitations'].append('Two complete native compile-cache diagnostic sets retain all 60 fresh workers including cold generation and disabled outliers. Exact first-operation review parity holds and descriptive pre-building medians improve by about 225-250ms, with ~3.8 MiB/941 generated files per owned cache. This does not qualify whole-workload P95, RSS, root cause or production cache policy. The V2 type/lint process overlapped diagnostic startup; source production inputs did not change.')
status['next'][0] = 'Design and freeze framework-owned native compile-cache ownership, retained/transient budgets, concurrency, installed-runtime support, source/version invalidation and failure behavior before implementation; freeze actual adapter baseline and preserve isolation, approval, audit and all source semantics. Then recheck unchanged original 72-change/8-warm/24-measured P95 and actual control/child RSS, retaining failures.'
status['record'] = relative + '/record.json'
assert status['cases'] == old['cases'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies'] and status['sourceChanges'] == old['sourceChanges'] and status['currentRawControlMeasurement'] == old['currentRawControlMeasurement']
for p, c in status['sourceChanges'].items(): assert sha(p) == c['afterSha256'], p
documents = prior['documents']; before_hashes = {p: sha(p) for p in documents}
ledger = copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(ROOT / p, out / Path(p).name)
    assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument'] == ref(status_path)
write(status_path, status)
for p in documents:
    d = read(p); d['r17IndependentConstructionSourceDrift']['statusDocument'] = ref(status_path); write(p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents:
    current, previous = read(p), read(out / Path(p).name)
    assert current['r17IndependentConstructionSourceDrift'].pop('statusDocument') == ref(status_path)
    previous['r17IndependentConstructionSourceDrift'].pop('statusDocument'); assert current == previous, p
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(prior['protectedHashes'])
for p in paths:
    g = read(p); verify({**g['hashes'], **g['artifactHashes']})
verify({**types['hashes'], **types['artifactHashes']})
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
record = dict(identity='r17-native-cache-probe-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, productSourceUnchanged=True, currentFullP95FailuresUnchanged=True, probeCases=6, actualFreshWorkers=60, fullProbeSetsRetained=2, mirrors=len(mirrors), protectedPaths=len(prior['protectedHashes']), exactCurrentHashesVerified=True), qualification='NOT_RUN', formalAdmission=False)
write(relative + '/record.json', record)
print(json.dumps(dict(record=relative + '/record.json', status=record['status'], checks=record['checks'], formalProgress=status['formalProgress'])))
