"""Record diagnostic startup evidence without changing performance admission."""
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
    with absolute(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p):
    p = absolute(p)
    return dict(receipt=p.relative_to(ROOT).as_posix(), receiptSha256=sha(p))
def write(p, value): absolute(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p

gate_path = 'artifacts/engine-functional/R17/P88-01-source-worker-cpu/run-u0kCBK/result.json'
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 3 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert all(c['status'] == 'PASS' for c in gate['cases'])
verify({**gate['hashes'], **gate['artifactHashes']})
observations = []
for c in gate['cases']:
    observation = read(c['details']['report'])
    assert observation['actualAwaitingApproval'] and observation['naturalExitZero'] and observation['scratchCleaned'] and observation['sourceWrites'] == 0
    assert sha(observation['profile']) == observation['profileSha256'] and sha(observation['worker']) == observation['workerSha256']
    assert observation['qualification'] == 'NOT_RUN' and not observation['formalAdmission']
    phases = {p['phase']: p['ms'] for p in observation['timeline']}
    assert 0 < phases['building'] < phases['result'] < phases['closed']
    observations.append(dict(preset=observation['preset'], report=ref(c['details']['report']), profile=ref(observation['profile']), preBuildingMs=phases['building'], resultMs=phases['result'], closedMs=phases['closed'], topSampleWeights=observation['topSelf'], interpretation='Raw main-thread sample timeDeltas attributed to a sampled stack; blocking/wait time can be included. Not isolated per-function CPU, allocation, RSS or end-to-end qualification.'))
assert {o['preset'] for o in observations} == {'2d', '3d', 'mixed'}
prior_path = 'artifacts/engine-functional/r17-current-control-record/record-hbncwz5u/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']
verify(prior['protectedHashes'])
base = ROOT / 'artifacts/engine-functional/r17-source-worker-cpu-record'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
relative = out.relative_to(ROOT).as_posix()
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path)
status = copy.deepcopy(old)
contract_path = 'docs/design/R17-SOURCE-WORKER-CPU-DIAGNOSTIC-v1.json'
support = {**ref(gate_path), 'status': 'PASS', 'scope': gate['scope'], 'cases': gate['cases'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
followup = dict(identity='r17-source-worker-cpu-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), contract=ref(contract_path), diagnostic=support, observations=observations, productEdits=0, currentSourceMode=True, currentP95FailuresUnchanged=True, claim='Current exact source worker reaches its building message after 672-712ms in these three diagnostic actors. This interval includes module loading and registry construction. It narrows the next cost investigation to startup/initialization but does not establish a specific fix or memory cause.', externalBindingLimit='Recorded source/Node/TypeScript bytes are bound. Complete external package/dynamic runtime and child resource ownership qualification is not established by CPU samples.', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup)
status['supplementalContracts'].append(ref(contract_path))
status['support']['currentControl/sourceWorkerCpu'] = support
status['limitations'].append('Three current source-worker V8 sampling actors locate a 672-712ms pre-building interval including module load/registry construction. Main-thread sample weights can include blocking waits and do not prove isolated CPU, specific causal savings, complete external dependency qualification or child/control RSS. The actual end-to-end current three AI P95 failures remain unchanged.')
status['next'][0] = 'Investigate and reduce generic source-worker module loading/registry construction under a frozen implementation contract, keeping one-shot isolation, exact schema/parser behavior, approval, audit and OS mutex semantics. Recheck unchanged original 72-change/8-warm/24-measured P95 and capture actual control/child RSS before full qualification.'
status['record'] = relative + '/record.json'
assert status['cases'] == old['cases'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies'] and status['sourceChanges'] == old['sourceChanges'] and status['currentRawControlMeasurement'] == old['currentRawControlMeasurement']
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
    assert current['r17IndependentConstructionSourceDrift'].pop('statusDocument') == ref(status_path)
    previous['r17IndependentConstructionSourceDrift'].pop('statusDocument')
    assert current == previous, p
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(prior['protectedHashes'])
verify({**gate['hashes'], **gate['artifactHashes']})
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
record = dict(identity='r17-source-worker-cpu-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, productSourceUnchanged=True, currentP95FailuresUnchanged=True, mirrors=len(mirrors), protectedPaths=len(prior['protectedHashes']), diagnosticCases=3, exactCurrentHashesVerified=True), qualification='NOT_RUN', formalAdmission=False)
write(relative + '/record.json', record)
print(json.dumps(dict(record=relative + '/record.json', status=record['status'], diagnosticCases=3, formalProgress=status['formalProgress'])))
