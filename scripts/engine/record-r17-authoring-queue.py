"""Attach actual queue observations without changing product or formal cases."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p): return dict(receipt=p, receiptSha256=sha(p))
def write(p, d): (ROOT / p).write_bytes((json.dumps(d, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
prior_path = 'artifacts/engine-functional/r17-typescript-first-use-record/record-cprea98t/record.json'
prior = read(prior_path); assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']
gate_path = 'artifacts/engine-functional/R17/P88-01-authoring-queue/run-HoTscI/result.json'
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 2 and not gate['failures'] and not gate['skips']
for p, h in {**gate['hashes'], **gate['artifactHashes'], **prior['protectedHashes']}.items(): assert sha(p) == h, p
details = gate['cases'][0]['details']
assert details['submitted'] == 19 and details['overloaded'] == 1 and details['cancelled'] == 18
assert 0 <= details['cancelToConfirmedClosedMs'] <= 2000 and details['sourceWrites'] == details['persistedProposals'] == 0
assert gate['cases'][1]['details']['freshAwaitingApproval'] and gate['cases'][1]['details']['preabortRejected']
base = ROOT / 'artifacts/engine-functional/r17-authoring-queue-record'; base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
out_relative = str(out.relative_to(ROOT)).replace('\\', '/')
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path); status = copy.deepcopy(old)
support = {**ref(gate_path), 'status': 'PASS', 'scope': gate['scope'], 'cases': gate['cases'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
contract_path = 'docs/design/R17-AUTHORING-QUEUE-CONTRACT-v1.json'
followup = dict(identity='r17-authoring-queue-followup/1', priorRecord=ref(prior_path), support=support, contract=ref(contract_path), productChanges=0, submitted=19, overloaded=1, cancelled=18, cancelToConfirmedClosedMs=details['cancelToConfirmedClosedMs'], budgetMs=2000, sourceWrites=0, persistedProposals=0, freshLaterProposal=True, childRss='NOT_RUN', directInternalQueueDepth='NOT_RUN', scope='Actual source-mode shared service, overload and early cancellation only. This does not establish cancellation during a long active calculation or ordinary bundled queue timing.', qualification='NOT_RUN', formalAdmission=False)
status['support']['authoringQueue'] = support
status['supplementalContracts'].append(ref(contract_path))
status['followups'].append(followup)
status['record'] = out_relative + '/record.json'
assert status['cases'] == old['cases'] and status['sourceChanges'] == old['sourceChanges'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies']
documents = prior['documents']; before_hashes = {p: sha(p) for p in documents}
for p in documents:
    shutil.copyfile(ROOT / p, out / Path(p).name)
    assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument'] == ref(status_path)
write(status_path, status)
for p in documents:
    d = read(p); d['r17IndependentConstructionSourceDrift']['statusDocument'] = ref(status_path); write(p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents:
    current = read(p); previous = read(out_relative + '/' + Path(p).name)
    port = current.pop('r17IndependentConstructionSourceDrift'); before = previous.pop('r17IndependentConstructionSourceDrift')
    assert current == previous, p
    assert port.pop('statusDocument') == ref(status_path); before.pop('statusDocument'); assert port == before
for p, h in prior['protectedHashes'].items(): assert sha(p) == h, p
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert (ROOT / p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
record = dict(identity='r17-authoring-queue-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, productSourceUnchanged=True, formalProgressUnchanged=True, mirrors=len(mirrors)), qualification='NOT_RUN', formalAdmission=False)
write(out_relative + '/record.json', record)
print(json.dumps(dict(record=out_relative + '/record.json', status=record['status'], cancelToClosedMs=details['cancelToConfirmedClosedMs'], formalProgress=status['formalProgress'])))
