"""Append bounded R17 construction evidence, preserving all formal/R16 facts."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, obj):
    Path(p).write_bytes((json.dumps(obj, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def absolute(p):
    p = Path(p)
    return p if p.is_absolute() else ROOT / p
def ref(p):
    p = absolute(p)
    return {'receipt':str(p.relative_to(ROOT)).replace('\\','/'), 'receiptSha256':sha(p)}
def verify_gate(p, expected_cases):
    p = absolute(p)
    r = read(p)
    assert r['status'] == 'PASS' and len(r['cases']) == expected_cases
    assert not r['failures'] and not r['skips'] and all(c['status'] == 'PASS' for c in r['cases'])
    for file, digest in {**r['hashes'], **r['artifactHashes']}.items():
        assert sha(absolute(file)) == digest, file
    return {**ref(p), 'status':r['status'], 'scope':r['scope'], 'cases':[{'id':c['id'],'status':c['status']} for c in r['cases']], 'currentWholeRecordedClosure':True, 'failures':0, 'skips':[], 'qualification':'NOT_RUN', 'formalAdmission':False}

bundle_path, selection_path, log_path, types_path = map(absolute, sys.argv[1:5])
prior_path = ROOT / 'artifacts/engine-functional/r17-independent-construction-record/record-dxew_9kk/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
protected = prior['protectedHashes']
for file, digest in protected.items():
    assert sha(ROOT/file) == digest, file
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
old_status = read(status_path)
assert sha(status_path) == prior['statusDocument']['receiptSha256'], 'Use the next version for a subsequent update'
bundle = verify_gate(bundle_path, 4)
selection = verify_gate(selection_path, 9)
logs = verify_gate(log_path, 5)
types = read(types_path)
assert types['status'] == 'PASS' and types['diagnostics'] == types['lintExitCode'] == 0
for file, digest in types['inputs'].items():
    assert sha(absolute(file)) == digest, file
for file, digest in types['artifacts'].items():
    assert sha(types_path.parent/file) == digest
guard_path = ROOT / 'artifacts/r10-architecture/P68-01/run-RBkCnR/result.json'
assert read(guard_path)['status'] == 'PASS' and len(read(guard_path)['cases']) == 4
selection_contract = ROOT / 'docs/design/R17-NATIVE-INPUT-LOG-SELECTION-CONTRACT-v1.json'
contract = read(selection_contract)
baseline_path = ROOT / contract['baseline']['receipt']
assert sha(baseline_path) == contract['baseline']['receiptSha256']
assert len(read(baseline_path)['failures']) == 6
before_path = ROOT / 'artifacts/engine-functional/r17-native-input-log-implementation/prepared-xns4kgt8/before.json'
before = read(before_path)
assert sha(ROOT / before['snapshot']) == before['beforeSha256']
assert before['beforeSha256'] == old_status['sourceChanges'][before['source']]['afterSha256']
base = ROOT / 'artifacts/engine-functional/r17-selection-bundled-followup-record'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
shutil.copyfile(status_path, out / status_path.name)
samples_path = next(absolute(p) for p in read(bundle_path)['artifactHashes'] if p.endswith('raw-samples.json'))
raw = read(samples_path)
assert len(raw['samples']) == 192
launch_path = absolute(raw['launch'])
launch = read(launch_path)
assert sha(launch_path) == raw['launchSha256']
assert read(Path(launch['root'])/'package.json')['type'] == 'module'
metrics = []
for preset in ['2d','3d','mixed']:
    for mode in ['human','ai']:
        rows = [s for s in raw['samples'] if s['preset']==preset and s['path']==mode and s['phase']=='measured']
        warm = [s for s in raw['samples'] if s['preset']==preset and s['path']==mode and s['phase']=='warm']
        assert len(rows)==24 and len(warm)==8 and all(s['status']=='PASS' for s in rows+warm)
        times = sorted(s['ms'] for s in rows)
        metrics.append({'preset':preset,'mode':mode,'samples':24,'p95Ms':times[22],'budgetMs':1000,'budgetStatus':'PASS' if times[22]<=1000 else 'FAIL','parentRssPeak':max(s['memoryAfter']['rss'] for s in rows),'firstToLastParentRssDelta':rows[-1]['memoryAfter']['rss']-rows[0]['memoryBefore']['rss']})
stage_path = ROOT / 'artifacts/engine-functional/R17/P88-01-control-stage-diagnostic/run-JkvPwz/result.json'
profile_path = ROOT / 'artifacts/engine-functional/r17-proposal-worker-cpu/run-if2qSA/report.json'
assert read(stage_path)['status']=='PASS'
profile = read(profile_path)
assert sha(profile['worker'])==profile['workerSha256'] and sha(profile['profile'])==profile['profileSha256']
status = copy.deepcopy(old_status)
historical_drift = {}
for key, support in status['support'].items():
    if not support.get('currentWholeRecordedClosure'):
        continue
    r = read(ROOT / support['receipt'])
    changed = [file for file, digest in {**r['hashes'],**r['artifactHashes']}.items() if sha(absolute(file))!=digest]
    if changed:
        support['currentWholeRecordedClosure'] = False
        support['applicability'] = 'Preserved at its recorded source epoch. Native recording selection admission has changed; no whole-source readmission. Existing scoped facts and original artifacts remain.'
        historical_drift[key] = changed
status['support']['bundledAuthoringParity'] = bundle
status['support']['recordingSelection'] = selection
status['support']['nativeInputLogCurrent'] = logs
status['sourceChanges'][before['source']]['afterSha256'] = sha(ROOT / before['source'])
status['supplementalContracts'].append(ref(selection_contract))
status['implementation'].append('Native input-log v1 preflights the selected scene manifest, rejects persistence/non-default recipes before replacing preview, and rechecks opened persistence before any Tick. Existing non-recorded selected restart remains supported.')
followup = {'identity':'r17-selection-bundled-followup/1','priorRecord':ref(prior_path),'priorStatusSnapshot':ref(out/status_path.name),'sourceChange':{**before,'afterSha256':sha(ROOT / before['source'])},'selection':selection,'inputLogRegression':logs,'bundledControl':{'support':bundle,'launch':ref(launch_path),'ordinaryExistingDeliveryMetadata':'Four control entries including mutex worker; explicit ESM package metadata from existing Studio packager. Private binaries only; no installation or active client replacement.','raw':ref(samples_path),'metrics':metrics,'childRss':'NOT_RUN','queueDepth':'NOT_RUN','fullPerformanceQualification':'NOT_RUN','budgetChanged':False},'stageDiagnostic':ref(stage_path),'workerCpuDiagnostic':ref(profile_path),'diagnosticApplicability':'Earlier exact authoring bundle before the isolated recording-selection fix; diagnostic timing only, not formal admission or causal whole-performance qualification.','historicalWholeClosureDrift':historical_drift,'verification':{'targeted':ref(types_path),'dependencyGuard':ref(guard_path)},'preservedFailures':[ref(baseline_path),ref('artifacts/engine-functional/R17/P88-01-bundled-source-parity/run-QxZKXo/result.json'),ref('artifacts/engine-functional/r17-selection-followup-verification/run-w7jEay/result.json'),ref('artifacts/engine-functional/r17-selection-followup-verification/run-7nctxz/result.json'),ref('artifacts/engine-functional/r17-selection-followup-verification/run-K6XEEA/result.json')],'qualification':'NOT_RUN','formalAdmission':False}
status['followups'] = [followup]
status['next'] = ['Reduce measured cold proposal-worker startup cost while preserving process isolation, approval, audit and source validation; frozen 1000ms budget remains.','Complete child-process RSS, queue and remaining independent boundary qualification.','Continue R16 outstanding work; formal R17 and R18 still require original dependencies.']
status['record'] = str((out/'record.json').relative_to(ROOT)).replace('\\','/')
assert status['formalProgress']==old_status['formalProgress'] and status['formalDependencies']==old_status['formalDependencies']
assert status['cases']==old_status['cases']
write(status_path,status)
docs = prior['documents']
original_ledger = copy.deepcopy(read(ROOT/docs[0])['currentOriginalRustIgnoredExecutions'])
before_hashes = {}
for file in docs:
    p = ROOT / file
    before_hashes[file] = sha(p)
    shutil.copyfile(p,out/p.name)
    d = read(p)
    assert d['r17IndependentConstructionSourceDrift']['statusDocument']['receiptSha256']==prior['statusDocument']['receiptSha256']
    d['r17IndependentConstructionSourceDrift']['statusDocument']=ref(status_path)
    d['r17IndependentConstructionSourceDrift']['sourceChanges']=status['sourceChanges']
    write(p,d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for file in docs:
    d = read(ROOT/file)
    old = read(out/Path(file).name)
    port = d.pop('r17IndependentConstructionSourceDrift')
    old_port = old.pop('r17IndependentConstructionSourceDrift')
    assert d == old, file
    assert port.pop('statusDocument')==ref(status_path)
    old_port.pop('statusDocument')
    assert port.pop('sourceChanges')==status['sourceChanges']
    old_port.pop('sourceChanges')
    assert port==old_port
for file in docs[:2]:
    assert read(ROOT/file)['currentOriginalRustIgnoredExecutions']==original_ledger
for file, digest in protected.items():
    assert sha(ROOT/file)==digest, file
mirrors = read(ROOT/'artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for file in mirrors:
    assert (ROOT/file).read_bytes()==(ROOT/'public/engine-functional'/file).read_bytes(),file
record = {'identity':'r17-selection-bundled-followup-record/1','status':'RECORDED_AND_POST_WRITE_VERIFIED','priorRecord':ref(prior_path),'statusDocument':ref(status_path),'documents':docs,'beforeDocumentHashes':before_hashes,'afterDocumentHashes':{file:sha(ROOT/file) for file in docs},'protectedHashes':protected,'followup':followup,'checks':{'originalCasesPreserved':24,'originalIgnoredLedgerUnchanged':True,'formalProgressUnchanged':True,'mirrors':len(mirrors),'protectedPaths':len(protected)},'qualification':'NOT_RUN','formalAdmission':False}
write(out/'record.json',record)
print(json.dumps({'record':str(out/'record.json'),'status':record['status'],'metrics':metrics,'formalProgress':status['formalProgress'],'formalAdmission':False}))
