"""Admit unchanged current authoring evidence, preserving failed P95 budgets."""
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
    with absolute(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p):
    p = absolute(p)
    return dict(receipt=p.relative_to(ROOT).as_posix(), receiptSha256=sha(p))
def write(p, value): absolute(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p

assert len(sys.argv) == 2, 'Pass the completed current control measurement result'
measurement_path = sys.argv[1]
measurement = read(measurement_path)
assert measurement['identity'] == 'r17-current-control-measurement/1' and measurement['status'] == 'RECORDED_AND_SOURCE_VERIFIED'
verify({**measurement['hashes'], **measurement['artifactHashes']})
assert measurement['currentSourceMode'] and not measurement['budgetChanged']
gate_ref = measurement['functionalParity']
assert sha(gate_ref['receipt']) == gate_ref['receiptSha256']
gate = read(gate_ref['receipt'])
assert gate['status'] == 'PASS' and len(gate['cases']) == 4 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert [c['id'] for c in gate['cases']] == ['fixture-control', 'P88-01-C1', 'raw-control-measurement', 'fixed-inputs-and-budget']
assert all(c['status'] == 'PASS' for c in gate['cases'])
verify({**gate['hashes'], **gate['artifactHashes']})
assert measurement['raw']['receiptSha256'] == sha(measurement['raw']['receipt'])
raw_ref = ref(measurement['raw']['receipt'])
raw = read(measurement['raw']['receipt'])
samples = raw['samples']
assert len(samples) == 192 and measurement['warmSamples'] == 48 and measurement['measuredSamples'] == 144 and measurement['semanticJourneys'] == 72
contract_path = 'docs/design/R17-CURRENT-CONTROL-MEASUREMENT-v1.json'
parent_path = 'docs/design/R17-AUTHORING-CONTRACT-v1.json'
budget = read(parent_path)['budget']
assert (budget['fixedWarmOperations'], budget['measuredOperationsPerPreset'], budget['independentJourneyCycles'], budget['warmSemanticOperationP95Ms']) == (8, 24, 3, 1000)
assert len(measurement['metrics']) == 6
budget_cases = []
for metric in measurement['metrics']:
    preset, mode = metric['preset'], metric['mode']
    warm = [s for s in samples if (s['preset'], s['path'], s['phase']) == (preset, mode, 'warm')]
    selected = [s for s in samples if (s['preset'], s['path'], s['phase']) == (preset, mode, 'measured')]
    assert len(warm) == 8 and len(selected) == metric['samples'] == 24
    assert all(s['status'] == 'PASS' and math.isfinite(s['ms']) and s['ms'] >= 0 for s in warm + selected)
    p95 = sorted(s['ms'] for s in selected)[math.ceil(.95 * len(selected)) - 1]
    assert p95 == metric['p95Ms'] and metric['budgetMs'] == 1000
    status = 'PASS' if p95 <= 1000 else 'FAIL'
    assert metric['budgetStatus'] == status
    assert metric['parentRssPeak'] == max(s[key]['rss'] for s in selected for key in ['memoryBefore', 'memoryAfter'])
    assert metric['firstToLastParentRssDelta'] == selected[-1]['memoryAfter']['rss'] - selected[0]['memoryBefore']['rss']
    budget_cases.append(dict(id=f'P88-01/current-source/{preset}/{mode}/original-P95-1000ms', status=status, p95Ms=p95, budgetMs=1000, samples=24))
assert {(m['preset'], m['mode']) for m in measurement['metrics']} == {(p, m) for p in ['2d', '3d', 'mixed'] for m in ['human', 'ai']}
assert raw['childProcessRss'] == measurement['childRss'] == 'NOT_RUN'
assert measurement['fullPerformanceQualification'] == 'NOT_RUN'
assert gate['cases'][1]['details']['semanticChanges'] == 72 and gate['cases'][1]['details']['failures'] == 0

prior_path = 'artifacts/engine-functional/r17-changeset-metadata-record/record-ogbcxb7a/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']
verify(prior['protectedHashes'])
interruption_path = 'artifacts/engine-functional/r17-current-control-measurement/run-wtf4HF/interruption.json'
interruption = read(interruption_path)
assert interruption['status'] == 'INTERRUPTED_NOT_QUALIFIED' and interruption['toolHandleMissing'] and interruption['matchingNodeProcessesObserved'] == 0
assert not interruption['completeRawSamplesPresent'] and interruption['budgetConclusion'] == 'NOT_RUN'

base = ROOT / 'artifacts/engine-functional/r17-current-control-record'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
relative = out.relative_to(ROOT).as_posix()
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path)
status = copy.deepcopy(old)
budget_report = dict(identity='r17-current-original-source-P95-budget/1', status='FAIL' if any(c['status'] == 'FAIL' for c in budget_cases) else 'PASS', sourceMeasurement=ref(measurement_path), raw=raw_ref, cases=budget_cases, failures=[c for c in budget_cases if c['status'] == 'FAIL'], skips=[], originalBudgetUnchanged=True, scope='CURRENT_SOURCE_MODE_ORIGINAL_OPERATION_P95_ONLY_NOT_FULL_PERFORMANCE_QUALIFICATION', childRss='NOT_RUN', qualification='NOT_RUN', formalAdmission=False)
write(relative + '/budget-report.json', budget_report)
support = {**ref(gate_ref['receipt']), 'status': 'PASS', 'scope': gate['scope'], 'cases': gate['cases'], 'currentWholeRecordedClosure': True, 'supplementalByteBindings': ref(measurement_path), 'qualification': 'NOT_RUN', 'formalAdmission': False}
status['support']['currentControl/sourceAuthoringParity'] = support
previous_raw = copy.deepcopy(status['currentRawControlMeasurement'])
status['currentRawControlMeasurement'] = dict(raw=raw_ref, sourceMeasurement=ref(measurement_path), fixedWarmPerPathPerPreset=8, measuredPerPathPerPreset=24, journeyCycles=3, metrics=measurement['metrics'], currentWholeRecordedClosure=True, thresholdChanged=False, budgetReport=ref(relative + '/budget-report.json'), budgetStatus=budget_report['status'], childRss='NOT_RUN', queueDepth='NOT_RUN', fullPerformanceQualification='NOT_RUN', rssScope='Original control parent observed at sample boundaries. Parent shared interleaved human/AI work; actual MCP/shared-host/worker child RSS and complete peaks NOT_RUN.')
followup = dict(identity='r17-current-control-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), contract=ref(contract_path), measurement=ref(measurement_path), sourceAuthoringParity=support, originalBudget=ref(relative + '/budget-report.json'), previousRawControl=previous_raw, preservedInterruption=ref(interruption_path), productEdits=0, fixedInputsUnchanged=True, parentRssOnly=True, childRss='NOT_RUN', causeAttribution='NOT_ESTABLISHED_BY_THIS_FULL_CURRENT_WORKLOAD', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup)
status['supplementalContracts'].append(ref(contract_path))
if budget_report['status'] == 'FAIL': status['preservedFailures'].append(ref(relative + '/budget-report.json'))
status['limitations'].append('Current original source-mode human/MCP 72-change parity and all 192 raw samples are reverified after admission changes. Original 1000ms P95 failures remain explicit in currentControl budget report; no bundled substitution or favorable sample rerun. Parent boundary RSS is not actual MCP/shared-host/worker child RSS or full memory peak qualification. Interrupted preceding attempt remains unqualified.')
status['next'] = [
    'Use the current original source P95 failures to measure and fix actual authoring costs without changing inputs, budgets, isolation, approval, audit or source semantics. Capture actual control/child RSS under a frozen observer before full qualification.',
    'Continue remaining descriptor/schema and build/replay/test returned-result admission under frozen contracts and before-change baselines.',
    'R16 root cause, GPU frame association and original failures remain unresolved; second physical output remains DEFERRED_NOT_RUN. Formal R17/R18 dependencies and accepted progress 33/48 remain unchanged.'
]
status['record'] = relative + '/record.json'
assert status['cases'] == old['cases'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies'] and status['sourceChanges'] == old['sourceChanges']

documents = prior['documents']
before_hashes = {p: sha(p) for p in documents}
ledger = copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(ROOT / p, out / Path(p).name)
    assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument'] == ref(status_path)
write(status_path, status)
for p in documents:
    d = read(p)
    d['r17IndependentConstructionSourceDrift']['statusDocument'] = ref(status_path)
    write(p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents:
    current = read(p)
    previous = read(out / Path(p).name)
    port = current['r17IndependentConstructionSourceDrift']
    before_port = previous['r17IndependentConstructionSourceDrift']
    assert port.pop('statusDocument') == ref(status_path)
    before_port.pop('statusDocument')
    assert current == previous, p
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(prior['protectedHashes'])
verify({**measurement['hashes'], **measurement['artifactHashes'], **gate['hashes'], **gate['artifactHashes']})
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
record = dict(identity='r17-current-control-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, productSourceUnchanged=True, mirrors=len(mirrors), protectedPaths=len(prior['protectedHashes']), functionalCases=4, semanticChanges=72, originalMeasuredSamples=144, originalWarmSamples=48, currentP95FailedPaths=len(budget_report['failures']), exactCurrentHashesVerified=True), qualification='NOT_RUN', formalAdmission=False)
write(relative + '/record.json', record)
print(json.dumps(dict(record=relative + '/record.json', status=record['status'], originalP95BudgetStatus=budget_report['status'], failedPaths=len(budget_report['failures']), formalProgress=status['formalProgress'])))
