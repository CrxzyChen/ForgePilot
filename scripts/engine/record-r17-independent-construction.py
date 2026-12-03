"""Record scoped R17 construction and R16 source drift without formal promotion."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def write(p, value):
    Path(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def ref(path):
    p = Path(path)
    if not p.is_absolute():
        p = ROOT / p
    return dict(receipt=str(p.relative_to(ROOT)).replace('\\', '/'), receiptSha256=sha(p))
def gate(path):
    r = read(path)
    return dict(**ref(path), status=r['status'], scope=r['scope'], cases=[dict(id=c['id'], status=c['status']) for c in r['cases']], failures=len(r['failures']), skips=r['skips'], qualification=r['qualification'], formalAdmission=False)

parity_path, journey_path = map(Path, sys.argv[1:3])
parity, journey = read(parity_path), read(journey_path)
assert parity['status'] == journey['status'] == 'PASS'
assert len(parity['cases']) == 4 and len(journey['cases']) == 3
prior_path = ROOT / 'artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
protected = copy.deepcopy(prior['protectedHashes'])
for p, h in protected.items():
    assert sha(ROOT / p) == h, p
contract_path = ROOT / 'docs/design/R17-AUTHORING-CONTRACT-v1.json'
contract = read(contract_path)
approval_path = ROOT / contract['constructionAuthority']['receipt']
assert sha(approval_path) == contract['constructionAuthority']['receiptSha256']
assert read(approval_path)['userReply'] == '批准独立施工先行'
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['status'] == 'APPROVED_INDEPENDENT_CONSTRUCTION_ONLY'

base = ROOT / 'artifacts/engine-functional/r17-independent-construction-record'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
before_selected = read(ROOT / 'artifacts/engine-functional/r17-selected-source-validation-change/before.json')['files']
before_logs = read(ROOT / 'artifacts/engine-functional/r17-native-input-log-implementation/before.json')
changes = {}
for p, old in before_selected.items():
    changes[p] = dict(beforeSha256=old['beforeSha256'], beforeSnapshot=old['snapshot'].replace('\\', '/'), afterSha256=sha(ROOT / p))
for p in ['studio/workspace/runtime-control-service.ts', 'studio/server/engine-mcp-server.ts']:
    old = before_logs[p]
    changes[p] = dict(beforeSha256=old['sha256'], beforeSnapshot=old['snapshot'].replace('\\', '/'), afterSha256=sha(ROOT / p))
for p in ['studio/workspace/native-authoring-source-validation.ts', 'studio/workspace/native-project-replay-service.ts', 'studio/runtime-host/native-input-recording.ts', 'schemas/native-project-replay.schema.json', 'schemas/native-input-log.schema.json']:
    changes[p] = dict(new=True, afterSha256=sha(ROOT / p))
for p, c in changes.items():
    if 'beforeSnapshot' in c:
        assert sha(ROOT / c['beforeSnapshot']) == c['beforeSha256']

paths = dict(contract='artifacts/engine-functional/R17/P87-01/run-k8aAfv/result.json',
    admittedFixture='artifacts/engine-functional/R17/fixture-v5-admission/run-kKmbWS/result.json',
    authoringParity=str(parity_path), selectedSourceAdmission='artifacts/engine-functional/R17/selected-source-admission/run-DMYb3O/result.json',
    transactionRecovery='artifacts/engine-functional/R17/P88-01-source-recovery/run-LMF4b9/result.json',
    controlTickSeparation='artifacts/engine-functional/R17/P88-01-control-tick-separation/run-Yq5Eck/result.json',
    nativeReplay='artifacts/engine-functional/R17/P88-02-native-source-replay/run-NRajbm/result.json',
    nativeInputLog='artifacts/engine-functional/R17/P88-02-native-input-log/run-pWygDP/result.json',
    portablePlayer='artifacts/engine-functional/R17/P88-02-independent-build/run-GvMXzM/result.json',
    completedJourneys=str(journey_path))
support = {k: gate(ROOT / p if not Path(p).is_absolute() else p) for k, p in paths.items()}
assert all(g['status'] == 'PASS' and not g['failures'] and not g['skips'] for g in support.values())
current_closures = ['authoringParity', 'selectedSourceAdmission', 'nativeReplay', 'nativeInputLog', 'completedJourneys']
for k in current_closures:
    r = read(ROOT / support[k]['receipt'])
    for p, h in {**r['hashes'], **r['artifactHashes']}.items():
        assert sha(ROOT / p if not Path(p).is_absolute() else p) == h, (k, p)
    support[k]['currentWholeRecordedClosure'] = True
for k in set(support) - set(current_closures):
    support[k]['currentWholeRecordedClosure'] = False
    support[k]['applicability'] = 'Passed at its recorded source epoch. Preserve exact artifacts; later additive native ports/formatting do not silently readmit the whole source closure.'

samples_path = next(Path(p) for p in parity['artifactHashes'] if p.endswith('raw-samples.json'))
samples = read(samples_path)['samples']
metrics = []
for preset in ['2d', '3d', 'mixed']:
    for mode in ['human', 'ai']:
        rows = [s for s in samples if s['preset'] == preset and s['path'] == mode and s['phase'] == 'measured']
        assert len(rows) == 24 and all(s['status'] == 'PASS' for s in rows)
        times = sorted(s['ms'] for s in rows)
        p95 = times[22]
        metrics.append(dict(preset=preset, mode=mode, samples=len(rows), p95Ms=p95, budgetMs=contract['budget']['warmSemanticOperationP95Ms'], budgetStatus='PASS' if p95 <= contract['budget']['warmSemanticOperationP95Ms'] else 'FAIL', parentRssPeak=max(s['memoryAfter']['rss'] for s in rows), firstToLastParentRssDelta=rows[-1]['memoryAfter']['rss'] - rows[0]['memoryBefore']['rss']))
contract_drift = []
for p, h in contract['sourceHashes'].items():
    q = ROOT / p if not Path(p).is_absolute() else Path(p)
    actual = sha(q) if q.is_file() else None
    if actual != h:
        contract_drift.append(dict(path=p, frozenSha256=h, currentSha256=actual))
case_support = {
    'P87-01': ['contract'], 'P87-02': ['admittedFixture', 'authoringParity'],
    'P88-01-C1': ['authoringParity'], 'P88-01-C2': ['selectedSourceAdmission'],
    'P88-01-C3': ['transactionRecovery'], 'P88-01-C4': ['controlTickSeparation', 'authoringParity'],
    'P88-02-C1': ['nativeReplay', 'nativeInputLog', 'completedJourneys'],
    'P88-02-C2': ['nativeReplay', 'nativeInputLog'], 'P88-02-C3': ['nativeReplay', 'nativeInputLog', 'portablePlayer'],
    'P88-02-C4': ['nativeInputLog', 'authoringParity', 'completedJourneys'],
}
casebook = []
for c in contract['caseParameters']:
    keys = case_support.get(c['id'], case_support.get(c['task'], []))
    casebook.append(dict(id=c['id'], task=c['task'], scenario=c['scenario'], expected=c['expected'], formalStatus='NOT_RUN', independentConstructionStatus='SCOPED_SUPPORT_RECORDED' if keys else 'NOT_RUN', support=keys, formalAdmission=False))
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert not status_path.exists(), 'Use a versioned follow-up recorder rather than overwriting a prior construction record'
status = dict(identity='r17-independent-construction-status/1', status='SCOPED_FUNCTIONAL_CONSTRUCTION_RECORDED_PERFORMANCE_GAPS_REMAIN', ownerApproval=ref(approval_path),
    contract=ref(contract_path), supplementalContracts=[ref('docs/design/R17-NATIVE-REPLAY-CONTRACT-v1.json'), ref('docs/design/R17-NATIVE-INPUT-LOG-CONTRACT-v1.json')],
    plan='engine-functional-r11-r18/1', formalProgress=dict(accepted=33, total=48, R16='3/6', R17='0/6'), formalDependencies=dict(R17=['R16'], R18=['R17']),
    sourceChanges=changes, originalFrozenContractSourceDrift=contract_drift, frozenContractRewritten=False, support=support, cases=casebook,
    verification=dict(dependencyGuard=ref('artifacts/r10-architecture/P68-01/run-yQtHO9/result.json'), actualTsCargoGuardCases=4, targetedTypecheck=ref('artifacts/engine-functional/r17-native-input-log-implementation/typecheck-final.txt'), typecheckRootFiles=14, diagnostics=0, additionalJourneyParityScriptTypecheckDiagnostics=0, targetedOxlintExitCode=0),
    implementation=['Shared human/AI selected manifest, shape and material candidate validation before source commit.', 'Real partial source transaction recovery preserves external conflicts.', 'Bounded native-project-replay/1 independent SDK execution with addressed script failures and optional exact committed-Tick hashes.', 'Explicit native-input-log/1 recording, quiescent guarded export and replay; default disabled; overflow releases inputs while simulation continues.'],
    currentRawControlMeasurement=dict(raw=ref(samples_path), fixedWarmPerPathPerPreset=8, measuredPerPathPerPreset=24, journeyCycles=3, metrics=metrics, childRss='NOT_RUN', queueDepth='NOT_RUN', fullPerformanceQualification='NOT_RUN', thresholdChanged=False),
    fixtureCorrections=['Original source/1 forgot runtime manifest output; preserve invalid fixture baseline.', 'source/2 missing mandatory bound audio listener; preserve rejected baseline.', 'source/3 animation instance semantic prefix invalid; preserve admission failure.', 'source/4 compiler/headless valid; Player binding and mixed 2D camera missing.', 'source/5 preserves seed, eight changes and three journeys and adds valid declared physical binding plus mixed primary 2D camera. No unknown version/backend fallback.'],
    preservedFailures=[ref('artifacts/engine-functional/R17/P87-01/run-msHkCC/result.json'), ref('artifacts/engine-functional/R17/P88-01-control-tick-separation/run-o7rXpj/result.json'), ref('artifacts/engine-functional/R17/P88-01-control-tick-separation/run-lEckJf/result.json'), ref('artifacts/engine-functional/R17/P88-02-port-baseline/run-fnPk41/result.json'), ref('artifacts/engine-functional/R17/P88-02-port-baseline/run-cLD2rD/result.json')],
    limitations=['Source-mode MCP warm semantic latency still requires its unchanged 1000ms budget; failures remain explicit. Bundled-worker/default-delivery qualification not substituted.', 'Snapshot counters include cold admission; measured later Tick delta is zero. No assertion that cold snapshots are zero or that snapshots equal full history.', 'Frozen fixture does not select complete solver persistence; checkpoint/save-reopen remain unavailable, not source inverse rollback.', 'Portable Player validation is headless semantic component equality against the exact packaged binary. No window/GPU/physical audio or current Rust-source qualification.', 'R16 leak root cause remains UNRESOLVED; real second output remains DEFERRED_NOT_RUN. Original R16 4FAIL and selected Rust 3FAIL preserved.', 'R17 P89 integration/full closing and R18 remain NOT_RUN; no installation, publication or active client replacement.'],
    next=['Investigate measured AI proposal control cost and qualify actual bundled default worker path without changing frozen budgets.', 'Complete remaining independent raw-cost/boundary checks; keep R16 gaps and source currency explicit.', 'Formal R17 and R18 work remain governed by original dependencies.'], qualification='NOT_RUN', formalAdmission=False, record=ref(out / 'record.json') if (out / 'record.json').exists() else str(out.relative_to(ROOT)).replace('\\', '/') + '/record.json')
write(status_path, status)
port = dict(identity='r17-independent-construction-source-drift/1', authorization=ref(approval_path), statusDocument=ref(status_path), sourceChanges=changes,
    affectedWholeClosures='Any previous R16/R11-R17 report binding these changed files is historical for its whole source closure; no blanket readmission or formal promotion.', unchangedDomains=['Game SDK bytes/version', 'TS/Cargo dependency contract', 'Rust runtime/Player sources and canonical executables', 'R16 criteria/original ignored assertions/selected ledger', 'Formal plan/roadmap/dependencies/budgets'],
    oldR16RootCause='UNRESOLVED', physicalSecondOutput='DEFERRED_NOT_RUN', qualification='NOT_RUN', formalAdmission=False)
docs = prior['documents']
original = copy.deepcopy(read(ROOT / docs[0])['currentOriginalRustIgnoredExecutions'])
assert original == prior['unchangedOriginalLedgerPort']
before_docs = {}
for p in docs:
    before_docs[p] = sha(ROOT / p)
    shutil.copyfile(ROOT / p, out / Path(p).name)
    d = read(ROOT / p)
    assert 'r17IndependentConstructionSourceDrift' not in d
    d['r17IndependentConstructionSourceDrift'] = port
    write(ROOT / p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in docs:
    after = read(ROOT / p)
    assert after.pop('r17IndependentConstructionSourceDrift') == port
    assert after == read(out / Path(p).name), p
for p in docs[:2]:
    assert read(ROOT / p)['currentOriginalRustIgnoredExecutions'] == original
for p, h in protected.items():
    assert sha(ROOT / p) == h, p
for p, c in changes.items():
    assert sha(ROOT / p) == c['afterSha256']
mirrors = read(prior_path.parent / 'mirror-inputs.json')
for p in mirrors:
    assert (ROOT / p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
record = dict(identity='r17-independent-construction-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), sourceChanges=changes, support=support, documents=docs,
    beforeDocumentHashes=before_docs, afterDocumentHashes={p:sha(ROOT / p) for p in docs}, statusDocument=ref(status_path), protectedHashes=protected, unchangedOriginalLedgerPort=original,
    checks=dict(currentWholeClosures=current_closures, originalCasesPreserved=24, originalIgnoredLedgerUnchanged=True, mirrors=len(mirrors), protectedPaths=len(protected), formalProgressUnchanged=True), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
print(json.dumps(dict(record=str(out / 'record.json'), statusDocument=str(status_path), status=record['status'], metrics=metrics, originalContractDrift=len(contract_drift), formalAdmission=False)))
