"""Record async runner construction and the unchanged full source workload."""
import copy
import hashlib
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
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
def gate(p, count):
    r = read(p)
    assert r['status'] == 'PASS' and len(r['cases']) == count and not r['failures'] and not r['skips'] and not r.get('changedInputs', [])
    assert all(c['status'] == 'PASS' for c in r['cases'])
    verify({**r['hashes'], **r.get('artifactHashes', {})})
    return {**ref(p), 'status': 'PASS', 'scope': r['scope'], 'cases': r['cases'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
def baseline(p, count):
    r = read(p)
    assert r['scope'] == 'BASELINE' and r['status'] == 'FAIL' and len(r['cases']) == len(r['failures']) == count
    assert not r['skips'] and not r['changedInputs'] and set(r['hashes']) == set(r['sourceSnapshots'])
    for source, snapshot in r['sourceSnapshots'].items(): assert sha(absolute(p).parent / snapshot) == r['hashes'][source], source
    verify(r['artifactHashes'])
    return r

assert len(sys.argv) == 2, 'Pass completed current source measurement result'
measurement_path = sys.argv[1]
measurement = read(measurement_path)
assert measurement['status'] == 'RECORDED_AND_SOURCE_VERIFIED' and measurement['currentSourceMode'] and not measurement['budgetChanged']
verify({**measurement['hashes'], **measurement['artifactHashes']})
assert measurement['warmSamples'] == 48 and measurement['measuredSamples'] == 144 and measurement['semanticJourneys'] == 72
raw = read(measurement['raw']['receipt'])
assert measurement['raw']['receiptSha256'] == sha(measurement['raw']['receipt']) and len(raw['samples']) == 192
budget = read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['budget']
assert (budget['fixedWarmOperations'], budget['measuredOperationsPerPreset'], budget['independentJourneyCycles'], budget['warmSemanticOperationP95Ms']) == (8, 24, 3, 1000)
budget_cases = []
for metric in measurement['metrics']:
    selected = [s for s in raw['samples'] if (s['preset'], s['path'], s['phase']) == (metric['preset'], metric['mode'], 'measured')]
    warm = [s for s in raw['samples'] if (s['preset'], s['path'], s['phase']) == (metric['preset'], metric['mode'], 'warm')]
    assert len(selected) == metric['samples'] == 24 and len(warm) == 8
    assert all(s['status'] == 'PASS' and math.isfinite(s['ms']) and s['ms'] >= 0 for s in selected + warm)
    p95 = sorted(s['ms'] for s in selected)[math.ceil(.95 * 24) - 1]
    assert p95 == metric['p95Ms'] and metric['budgetMs'] == 1000 and metric['budgetStatus'] == ('PASS' if p95 <= 1000 else 'FAIL')
    assert metric['parentRssPeak'] == max(s[key]['rss'] for s in selected for key in ['memoryBefore', 'memoryAfter'])
    assert metric['firstToLastParentRssDelta'] == selected[-1]['memoryAfter']['rss'] - selected[0]['memoryBefore']['rss']
    budget_cases.append(dict(id=f"P88-01/current-source/{metric['preset']}/{metric['mode']}/original-P95-1000ms", status=metric['budgetStatus'], p95Ms=p95, budgetMs=1000, samples=24))
assert {(m['preset'], m['mode']) for m in measurement['metrics']} == {(p, m) for p in ['2d', '3d', 'mixed'] for m in ['human', 'ai']}
assert raw['childProcessRss'] == measurement['childRss'] == measurement['fullPerformanceQualification'] == 'NOT_RUN'

prior_path = 'artifacts/engine-functional/r17-source-worker-cpu-record/record-j3tgagsh/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']
verify(prior['protectedHashes'])
preparation_path = 'artifacts/engine-functional/r17-deferred-runners-preparation/prepared-e4b6qwhz/preparation.json'
boundary_preparation_path = 'artifacts/engine-functional/r17-deferred-runners-preparation/prepared-d_5f_tr8/preparation.json'
preparation, boundary_preparation = read(preparation_path), read(boundary_preparation_path)
assert preparation['priorRecord'] == ref(prior_path) and preparation['unusedModulesObservedBefore'] == 3
assert preparation['status'] == 'FROZEN_BEFORE_PRODUCT_EDITS' and boundary_preparation['status'] == 'FROZEN_BEFORE_REPAIR'
contracts = preparation['contracts'] + [boundary_preparation['contract'], ref('docs/design/R17-DEFERRED-RUNNERS-CHECKER-CORRECTION-v1.json')]
for c in contracts: assert c == ref(c['receipt'])
for p in [preparation, boundary_preparation]: assert p['baseline'] == ref(p['baseline']['receipt'])
cold_before = baseline(preparation['baseline']['receipt'], 1)
boundary_before = baseline(boundary_preparation['baseline']['receipt'], 2)

support = {
    'coldUnusedRunners': gate('artifacts/engine-functional/R17/P88-01-deferred-runners-cold/run-1oncfI/result.json', 1),
    'sourceBoundary': gate('artifacts/engine-functional/R17/P88-02-deferred-runner-source-boundary/run-qlIzfX/result.json', 2),
    'lifecycleAndPrivateDelivery': gate('artifacts/engine-functional/R17/P88-02-deferred-runners-lifecycle/run-7wrZDc/result.json', 10),
    'originalReplay': gate('artifacts/engine-functional/R17/P88-02-native-source-replay/run-oVzZh8/result.json', 3),
    'originalInputLog': gate('artifacts/engine-functional/R17/P88-02-native-input-log/run-t82ZZf/result.json', 5),
    'dependencyGuard': gate('artifacts/r10-architecture/P68-01/run-yhDIk4/result.json', 4),
    'originalAuthoring': gate(measurement['functionalParity']['receipt'], 4),
}
assert [c['id'] for c in cold_before['cases']] == [c['id'] for c in support['coldUnusedRunners']['cases']]
assert [c['id'] for c in boundary_before['cases']] == [c['id'] for c in support['sourceBoundary']['cases']]
for point in ['before', 'after']: assert all(value == 0 for value in support['coldUnusedRunners']['cases'][0]['details'][point].values())
assert support['originalAuthoring']['cases'][1]['details']['semanticChanges'] == 72 and support['originalAuthoring']['cases'][1]['details']['failures'] == 0
types_path = 'artifacts/engine-functional/r17-deferred-runners-verification/run-6MSW0H/result.json'
types = read(types_path)
assert types['status'] == 'PASS' and types['diagnostics'] == types['lintExitCode'] == 0 and len(types['roots']) == 8
verify({**types['hashes'], **types['artifactHashes']})
support['typeLint'] = {**ref(types_path), 'status': 'PASS', 'scope': 'Five production and three current assertion roots with actual transitive TypeScript sources and lint', 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
raw_lifecycle_path = 'artifacts/engine-functional/R17/P88-02-deferred-runners-lifecycle/run-W9MKE0/result.json'
raw_lifecycle = read(raw_lifecycle_path)
assert raw_lifecycle['status'] == 'FAIL' and len(raw_lifecycle['failures']) == 1 and not raw_lifecycle['skips']
assert raw_lifecycle['failures'][0]['id'] == 'private-esbuild-delivery-actual-three-command-first-use' and 'NATIVE_UI_BACKEND_UNAVAILABLE' in raw_lifecycle['failures'][0]['error']
assert [c['id'] for c in raw_lifecycle['cases']] == [c['id'] for c in support['lifecycleAndPrivateDelivery']['cases']]
verify(raw_lifecycle['artifactHashes'])
raw_types_path = 'artifacts/engine-functional/r17-deferred-runners-verification/run-zSS0vG/result.json'
raw_types = read(raw_types_path)
assert raw_types['status'] == 'FAIL' and raw_types['diagnostics'] == 3 and raw_types['lintExitCode'] == 1
verify(raw_types['artifactHashes'])

base = ROOT / 'artifacts/engine-functional/r17-deferred-runners-record'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)); relative = out.relative_to(ROOT).as_posix()
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path); status = copy.deepcopy(old)
before_rows = {c['path']: c for c in boundary_preparation['changes']}
before_rows['studio/workspace/studio-command-registry.ts'] = preparation['changes'][0]
changes = {}
for i, (p, c) in enumerate(before_rows.items()):
    assert sha(c['beforeSnapshot']) == c['beforeSha256']
    after = out / f'{i}-after.ts'; shutil.copyfile(ROOT / p, after)
    changes[p] = dict(beforeSha256=c['beforeSha256'], beforeSnapshot=ref(c['beforeSnapshot']), afterSha256=sha(p), afterSnapshot=ref(after))
    if p in status['sourceChanges']: assert status['sourceChanges'][p]['afterSha256'] == c['beforeSha256']
    else: status['sourceChanges'][p] = dict(beforeSha256=c['beforeSha256'], beforeSnapshot=c['beforeSnapshot'])
    status['sourceChanges'][p]['afterSha256'] = sha(p)
for i, p in enumerate(boundary_preparation['newPaths']):
    assert p not in status['sourceChanges']
    after = out / f'new-{i}-after.ts'; shutil.copyfile(ROOT / p, after)
    changes[p] = dict(new=True, afterSha256=sha(p), afterSnapshot=ref(after))
    status['sourceChanges'][p] = dict(new=True, afterSha256=sha(p))
assert len(changes) == 5 and len(status['sourceChanges']) == 57

# Actual original parser/limit blocks are preserved verbatim after relocation.
test_before = absolute(before_rows['studio/workspace/runtime-project-test-service.ts']['beforeSnapshot']).read_text(encoding='utf8')
test_after = absolute('studio/workspace/native-test-admission.ts').read_text(encoding='utf8')
assert test_before[test_before.index('const record ='):test_before.index('type Sample =')] in test_after
replay_before = absolute(before_rows['studio/workspace/native-project-replay-service.ts']['beforeSnapshot']).read_text(encoding='utf8')
replay_after = absolute('studio/workspace/native-replay-admission.ts').read_text(encoding='utf8')
parser = replay_before[replay_before.index('export const NATIVE_REPLAY_LIMITS'):replay_before.index('function canonical')]
parser = parser.replace("const digest = (bytes: string | Buffer) =>\n  createHash('sha256').update(bytes).digest('hex');\n", '')
assert parser in replay_after
preservation = dict(identity='r17-admission-source-relocation-inspection/1', status='INSPECTED_NOT_BEHAVIORAL_ACCEPTANCE', originalTestParserAndLimitsExactText=True, originalReplayParserAndLimitsExactText=True, preservedBeforeSnapshots=[changes[p]['beforeSnapshot'] for p in ['studio/workspace/runtime-project-test-service.ts', 'studio/workspace/native-project-replay-service.ts']], afterSnapshots=[changes[p]['afterSnapshot'] for p in boundary_preparation['newPaths']], qualification='NOT_RUN', formalAdmission=False)
write(relative + '/source-preservation.json', preservation)
boundary_gate = read(support['sourceBoundary']['receipt'])
boundary_actor = absolute(next(p for p in boundary_gate['artifactHashes'] if p.endswith('replay-stdout.txt'))).parent
report_inventory = []
for mode in ['replay', 'test']:
    for directory in ['native-replays', 'test-results']:
        path = boundary_actor / mode / '.aigame/local' / directory
        assert not path.exists(), str(path)
        report_inventory.append(dict(path=path.relative_to(ROOT).as_posix(), exists=False))
write(relative + '/rejected-boundary-report-inventory.json', dict(observations=report_inventory, scope='Post-actor inspection of the exact two owned first-load source-conflict roots', qualification='NOT_RUN', formalAdmission=False))

historical = {}
for key, item in status['support'].items():
    r = read(item['receipt'])
    drift = [p for p, h in {**r.get('hashes', {}), **r.get('artifactHashes', {})}.items() if sha(p) != h]
    if drift:
        historical[key] = drift; item['currentWholeRecordedClosure'] = False
        item['applicability'] = 'Preserved at its recorded source epoch. Deferred command runners and synchronous admission extraction alter the source closure; current scoped evidence is in deferredRunners support.'
previous_raw = copy.deepcopy(status['currentRawControlMeasurement'])
previous_raw['currentWholeRecordedClosure'] = False
previous_raw['applicability'] = 'Prior source epoch preserved; comparison is descriptive, not isolated causal savings or qualification.'
budget_report = dict(identity='r17-current-original-source-P95-budget/1', status='FAIL' if any(c['status'] == 'FAIL' for c in budget_cases) else 'PASS', sourceMeasurement=ref(measurement_path), raw=measurement['raw'], cases=budget_cases, failures=[c for c in budget_cases if c['status'] == 'FAIL'], skips=[], originalBudgetUnchanged=True, scope='CURRENT_SOURCE_MODE_ORIGINAL_OPERATION_P95_ONLY_NOT_FULL_PERFORMANCE_QUALIFICATION', childRss='NOT_RUN', qualification='NOT_RUN', formalAdmission=False)
write(relative + '/budget-report.json', budget_report)
status['support'].update({'deferredRunners/' + k: v for k, v in support.items()})
status['supplementalContracts'].extend(contracts)
status['originalFrozenContractSourceDrift'] = [dict(path=p, frozenSha256=h, currentSha256=sha(p)) for p, h in read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p) != h]
status['currentRawControlMeasurement'] = dict(raw=measurement['raw'], sourceMeasurement=ref(measurement_path), fixedWarmPerPathPerPreset=8, measuredPerPathPerPreset=24, journeyCycles=3, metrics=measurement['metrics'], currentWholeRecordedClosure=True, thresholdChanged=False, budgetReport=ref(relative + '/budget-report.json'), budgetStatus=budget_report['status'], childRss='NOT_RUN', queueDepth='NOT_RUN', fullPerformanceQualification='NOT_RUN', rssScope='Original control parent at sample boundaries only; actual MCP/shared-host/worker child RSS, complete peaks and cause attribution NOT_RUN.')
followup = dict(identity='r17-deferred-runners-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), preparations=[ref(preparation_path), ref(boundary_preparation_path)], contracts=contracts, baselines=[preparation['baseline'], boundary_preparation['baseline']], baselineCasesFailed=3, sourceChanges=changes, support=support, historicalWholeClosureDrift=historical, sourcePreservation=ref(relative + '/source-preservation.json'), rejectedSourceBoundaryReportInventory=ref(relative + '/rejected-boundary-report-inventory.json'), preservedCheckerFailures=[ref(raw_lifecycle_path), ref(raw_types_path)], checkerCorrection=dict(coldOriginalUnchanged=True, originalLifecycleUnchanged=True, sameCaseIdsAndAssertions=True, lifecycleV2AddsActualComponentFieldEquality=True, trustedDeliveryResourcesExplicit=True, chronology='Cold v2 lint-only correction was authored before the correction note; its first gate executed after the note. Lifecycle v2 was authored and executed after the note. The note status must not be read as proof of a pre-edit cold checker freeze.'), currentMeasurement=ref(measurement_path), originalBudget=ref(relative + '/budget-report.json'), previousRawControl=previous_raw, claim='Ordinary source registry/edit/search/SDK/test discovery loads zero unused async executors. Exact synchronous bounded replay/test admission stays before import; actual first-load source changes reject and preserve external bytes with no successful reports. Actual first use, module reuse, busy/cancel/dispose/failure recovery and private esbuild delivery pass. Original replay/input-log and full 72-change/192-sample source journeys remain checked.', limits='Demand loading is verified, not whole startup/RSS qualification. Prepared data is invocation-owned; public SDK/protocol/solver/external-I/O rollback contracts unchanged. Raw prior failures and epoch-bound metrics remain preserved. No causal savings inferred from before/after machine runs.', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup)
status['preservedFailures'].extend([preparation['baseline'], boundary_preparation['baseline'], ref(raw_lifecycle_path), ref(raw_types_path)])
if budget_report['status'] == 'FAIL': status['preservedFailures'].append(ref(relative + '/budget-report.json'))
status['implementation'].append('Existing async native replay/project test/installed test executors load on demand. Original bounded synchronous replay/test reading and parsing now have small admission modules; invocation-owned prepared data and exact original source checks preserve conflict boundaries across first import. Current actual source/private delivery and original journeys pass scoped functional checks.')
status['limitations'].append('Deferred runners establish zero three unused executor loads and lifecycle/source-conflict preservation. Current fixed source P95 remains reported against original 1000ms; control/child RSS, complete startup cause attribution and formal R17/R18 admission remain unqualified. Prior CPU samples describe their earlier source epoch.')
status['next'] = [
    'Use current original source P95 outcomes to continue generic authoring cost work without changing budgets, isolation, approval, audit or source semantics. Capture actual control/child RSS under a frozen observer before full performance qualification.',
    'Continue remaining descriptor/schema and build/replay/test return admission under frozen contracts and before-change failure baselines.',
    'R16 root cause, complete GPU frame association and original failures remain unresolved; physical second output remains DEFERRED_NOT_RUN. Formal accepted 33/48 and R17/R18 dependencies remain unchanged.'
]
status['record'] = relative + '/record.json'
assert status['cases'] == old['cases'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies']

documents = prior['documents']; before_hashes = {p: sha(p) for p in documents}
ledger = copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(ROOT / p, out / Path(p).name)
    assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument'] == ref(status_path)
write(status_path, status)
for p in documents:
    d = read(p); port = d['r17IndependentConstructionSourceDrift']; port['statusDocument'] = ref(status_path); port['sourceChanges'] = status['sourceChanges']; write(p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents:
    current, previous = read(p), read(out / Path(p).name)
    port, before_port = current.pop('r17IndependentConstructionSourceDrift'), previous.pop('r17IndependentConstructionSourceDrift')
    assert current == previous, p
    assert port.pop('statusDocument') == ref(status_path); before_port.pop('statusDocument')
    assert port.pop('sourceChanges') == status['sourceChanges']; before_port.pop('sourceChanges')
    assert port == before_port, p
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(prior['protectedHashes'])
for item in support.values():
    r = read(item['receipt']); verify({**r.get('hashes', {}), **r.get('artifactHashes', {})})
verify({**measurement['hashes'], **measurement['artifactHashes']})
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, c in changes.items(): assert sha(p) == c['afterSha256']
record = dict(identity='r17-deferred-runners-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, productChanges=5, sourceChanges=57, scopedCases=sum(len(s['cases']) for s in support.values() if 'cases' in s), baselineFailuresPreserved=3, currentP95FailedPaths=len(budget_report['failures']), originalSemanticChanges=72, originalSamples=192, mirrors=len(mirrors), protectedPaths=len(prior['protectedHashes']), exactCurrentHashesVerified=True), qualification='NOT_RUN', formalAdmission=False)
write(relative + '/record.json', record)
print(json.dumps(dict(record=relative + '/record.json', status=record['status'], checks=record['checks'], formalProgress=status['formalProgress'])))
