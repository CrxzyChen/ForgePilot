"""Record ordinary aggregate diff admission without promoting a round."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def absolute(p):
    p=Path(p); return p if p.is_absolute() else ROOT/p
def read(p): return json.loads(absolute(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with absolute(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):
    p=absolute(p); return dict(receipt=str(p.relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))
def write(p,d): absolute(p).write_bytes((json.dumps(d,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
def verify(bindings):
    for p,h in bindings.items(): assert sha(p)==h,p
def gate(p,count):
    r=read(p); assert r['status']=='PASS' and len(r['cases'])==count and not r['failures'] and not r['skips'] and not r.get('changedInputs',[])
    assert all(c['status']=='PASS' for c in r['cases']); verify({**r['hashes'],**r.get('artifactHashes',{})})
    return{**ref(p),'status':'PASS','scope':r['scope'],'cases':r['cases'],'currentWholeRecordedClosure':True,'qualification':'NOT_RUN','formalAdmission':False}
def baseline(p):
    r=read(p); assert r['scope']=='BASELINE' and r['status']=='FAIL' and len(r['cases'])==len(r['failures'])==4 and not r['skips'] and not r['changedInputs']
    assert set(r['sourceSnapshots'])==set(r['hashes'])
    for source,snapshot in r['sourceSnapshots'].items(): assert sha(absolute(p).parent/snapshot)==r['hashes'][source],source
    verify(r['artifactHashes']); return r

prior_path='artifacts/engine-functional/r17-changeset-source-record/record-o22ksta9/record.json'
prior=read(prior_path); assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
status_path='docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path)==prior['statusDocument']['receiptSha256']; verify(prior['protectedHashes'])
preparation_path='artifacts/engine-functional/r17-changeset-diff-preparation/prepared-vy2ggu2_/preparation.json'
preparation=read(preparation_path); assert preparation['status']=='FROZEN_BEFORE_PRODUCT_EDITS'
for c in preparation['contracts']: assert sha(c['receipt'])==c['receiptSha256']
assert sha(preparation['baseline']['receipt'])==preparation['baseline']['receiptSha256']
before=baseline(preparation['baseline']['receipt']); observations=read(next(iter(before['artifactHashes'])))['observations']
assert len(observations)==4 and sum(o['status']=='ACCEPTED' and o['previewBytes']>262144 for p in observations for o in p['outcomes'])==8
old_baseline_path='artifacts/engine-functional/R17/P88-01-changeset-diff/run-PYAwL9/result.json'
old_baseline=baseline(old_baseline_path); old_observations=read(next(iter(old_baseline['artifactHashes'])))['observations']
assert sum(o['status']=='ACCEPTED' and o['previewBytes']>262144 for p in old_observations for o in p['outcomes'])==6
assert all(o.get('code')=='WORKSPACE_ARGUMENT_INVALID' for o in old_observations[1]['outcomes'])

support={
    'changesetDiff':gate('artifacts/engine-functional/R17/P88-01-changeset-diff/run-JB6PPF/result.json',8),
    'diffEncoding':gate('artifacts/engine-functional/R17/P88-01-diff-encoding-boundaries/run-DWIho5/result.json',4),
    'diffLegacyRecovery':gate('artifacts/engine-functional/R17/P88-01-diff-legacy-recovery/run-yNino3/result.json',2),
    'changesetRegressions':gate('artifacts/engine-functional/R17/P88-01-changeset-regressions/run-45Zpy0/result.json',3),
    'changesetAdmission':gate('artifacts/engine-functional/R17/P88-01-changeset-admission/run-VrZeeO/result.json',4),
    'emptyFileRecovery':gate('artifacts/engine-functional/R17/P88-01-changeset-empty-files/run-23ecSK/result.json',2),
    'changesetSource':gate('artifacts/engine-functional/R17/P88-01-changeset-source/run-SOW0C8/result.json',5),
    'sourceSnapshot':gate('artifacts/engine-functional/R17/P88-01-source-snapshot/run-MlsW8q/result.json',7),
    'sourceLegacyRecovery':gate('artifacts/engine-functional/R17/P88-01-source-legacy-recovery/run-ourvkO/result.json',1),
    'sourceInverseFlag':gate('artifacts/engine-functional/R17/P88-01-source-inverse-flag/run-rPtqot/result.json',1),
    'sourceWorkerManifest':gate('artifacts/engine-functional/R17/P88-01-source-worker-admission/run-hCcrGz/result.json',1),
    'authoringQueue':gate('artifacts/engine-functional/R17/P88-01-authoring-queue/run-x5uzL9/result.json',2),
    'authoringWorkingCancel':gate('artifacts/engine-functional/R17/P88-01-authoring-working-cancel/run-vetLNd/result.json',2),
    'dependencyGuard':gate('artifacts/r10-architecture/P68-01/run-ellrRO/result.json',4),
}
assert [c['id'] for c in before['cases']]==[c['id'] for c in support['changesetDiff']['cases'][:4]]
for c in support['changesetDiff']['cases'][:4]:
    assert c['details']['sourceWrites']==c['details']['persistedProposals']==0 and c['details']['scratchCleaned']
    assert len(c['details']['outcomes'])==2 and all(o['code']=='CHANGESET_DIFF_BUDGET_EXCEEDED' for o in c['details']['outcomes'])
for c in support['changesetDiff']['cases'][4:7]:
    assert c['details']['exactPreviewBytes']==262144 and c['details']['overPreviewBytes']==262145 and c['details']['textPreserved']
for c in support['diffEncoding']['cases']:
    assert c['details']['exactPreviewBytes']==262144 and c['details']['oneByteOverRejected'] and c['details']['actualDirectAndShared']
legacy=support['diffLegacyRecovery']['cases'][1]['details']
assert legacy['oldPreviewBytes']>262144 and legacy['inversePreviewBytes']>262144 and legacy['restoredOwnedPaths']==2 and legacy['approvalStillRequired'] and legacy['unrelatedSourcePreserved']
domain_path=support['changesetRegressions']['cases'][0]['details']['receipt']; domain=read(domain_path); assert domain['passed'] and domain['commands']==5; verify(domain['sources'])
assert len(support['changesetRegressions']['cases'][2]['details']['checks'])==8
type_path='artifacts/engine-functional/r17-changeset-diff-verification/run-uDmpTA/result.json'; types=read(type_path)
assert types['status']=='PASS' and types['diagnostics']==types['lintExitCode']==0 and len(types['roots'])==6
verify({**types['hashes'],**types['artifactHashes']})
support['typeLint']={**ref(type_path),'status':'PASS','scope':'Two product roots and four scoped assertion scripts, TypeScript and lint','roots':types['roots'],'currentWholeRecordedClosure':True,'qualification':'NOT_RUN','formalAdmission':False}

base=ROOT/'artifacts/engine-functional/r17-changeset-diff-record'; base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='record-',dir=base)); relative=str(out.relative_to(ROOT)).replace('\\','/')
shutil.copyfile(ROOT/status_path,out/Path(status_path).name); old=read(status_path); status=copy.deepcopy(old)
changes={}
for index,c in enumerate(preparation['changes']):
    assert sha(c['beforeSnapshot'])==c['beforeSha256']; candidate=out/f'{index}-after.ts'; shutil.copyfile(ROOT/c['path'],candidate)
    changes[c['path']]=dict(beforeSha256=c['beforeSha256'],beforeSnapshot=ref(c['beforeSnapshot']),afterSha256=sha(c['path']),afterSnapshot=ref(candidate))
new_path=preparation['newProductPaths'][0]; candidate=out/'1-after.ts'; shutil.copyfile(ROOT/new_path,candidate)
changes[new_path]=dict(new=True,afterSha256=sha(new_path),afterSnapshot=ref(candidate)); assert len(changes)==2
historical={}
for key,item in status['support'].items():
    r=read(item['receipt']); bindings={**r.get('hashes',{}),**r.get('artifactHashes',{})}; drift=[p for p,h in bindings.items() if sha(p)!=h]
    if drift:
        historical[key]=drift; item['currentWholeRecordedClosure']=False
        item['applicability']='Preserved at its recorded source epoch. Aggregate diff admission changes the host/worker closure; no current whole-source or performance readmission is inferred.'
for p,c in changes.items():
    if p in status['sourceChanges']:
        assert status['sourceChanges'][p]['afterSha256']==c['beforeSha256']; status['sourceChanges'][p]['afterSha256']=c['afterSha256']
    else: status['sourceChanges'][p]={k:v for k,v in c.items() if k!='afterSnapshot'}
assert len(status['sourceChanges'])==53
status['support'].update({'changesetDiff/'+k:v for k,v in support.items() if k not in ('authoringQueue','authoringWorkingCancel')})
status['support'].update({k:support[k] for k in ('authoringQueue','authoringWorkingCancel')})
status['supplementalContracts'].extend(preparation['contracts'])
status['originalFrozenContractSourceDrift']=[dict(path=p,frozenSha256=h,currentSha256=sha(p)) for p,h in read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p)!=h]
status['currentRawControlMeasurement']['currentWholeRecordedClosure']=False
status['currentRawControlMeasurement']['applicability']='Original measurements preserved. No current 72-journey, P95 or child/control RSS measurement in this aggregate diff followup.'
status['verification']['currentWholeRecordedClosure']=False
status['verification']['applicability']='Initial verification preserved; current scoped checks are in changesetDiff support.'
followup=dict(identity='r17-changeset-diff-followup/1',priorRecord=ref(prior_path),priorStatusSnapshot=ref(out/Path(status_path).name),preparation=ref(preparation_path),contracts=preparation['contracts'],baseline=preparation['baseline'],baselineCasesFailed=4,directAndSharedAcceptedBefore=8,sourceChanges=changes,support=support,historicalWholeClosureDrift=historical,baselineInputCorrection=dict(priorBaseline=ref(old_baseline_path),invalidCase='combined-before-and-after-exceed-preview',priorCaseScope='NOT_ACCEPTED_AS_OUTPUT_BUDGET_BASELINE',reason='Required baseHash omitted; corrected v2 supplies exact before SHA-256 without changing the source scale, case identity, budget or rejection assertion'),claim='Ordinary file-diff JSON is admitted as one aggregate <=262144-byte UTF-8 value, including both sides, metadata and escaping. Exact boundaries preserve text; over-budget previews reject without original source writes or persisted review. Real old applied oversized-preview inverse remains available through approval and exact owned recovery.',limitBytes=262144,currentPerformanceMeasurement='NOT_RUN',completeBudgetEnforcement='NOT_IMPLEMENTED',qualification='NOT_RUN',formalAdmission=False)
status['followups'].append(followup); status['preservedFailures'].extend([ref(old_baseline_path),preparation['baseline']])
status['implementation'].append('Ordinary ChangeSet aggregate file-diff JSON now rejects over 256 KiB before returning or persisting review, counting exact UTF-8 metadata, both text sides and escapes without assembling a second serialized aggregate copy. Existing binary/hash/null and file paging protocol remains. Actual single addressed old inverse retains reviewed owned-byte recovery.')
obsolete='Current ordinary source bounds are implemented and verified in scoped direct/shared/parent cases. Aggregate 256 KiB diff output, 1 MiB diagnostics, summary/description size and complete control/child RSS budgets remain unimplemented or unmeasured.'
assert obsolete in status['limitations']; status['limitations'].remove(obsolete)
status['limitations'].extend([
    'Ordinary source and aggregate file-diff bounds are implemented with scoped current direct/shared cases. Returned 1 MiB diagnostics, summary/description size, complete returned DTO limits and child/control RSS qualification remain unimplemented or unmeasured.',
    'The diff limit counts the existing file-diff JSON array. Individual binary/oversized text keeps the original hash/null and explicit file-read protocol; this is not a full-file-content budget or a complete ChangeSet DTO budget. Old applied inverses can retain an oversized original preview and are not ordinary diff-budget qualification.',
    'Diff baseline v1 before/after case lacked baseHash and is not accepted as missing-budget evidence. Corrected v2 froze the actual before hash before edits; all four original case identities and rejection assertions are preserved.'
])
status['next']=['Continue independent returned-diagnostic and description bounds under a frozen contract and actual before-change baseline; measure remaining child/control RSS scope.','R16 root cause, full GPU frame association and original failures remain unresolved; second physical output remains DEFERRED_NOT_RUN.','Formal R17/R18 dependencies and accepted progress 33/48 remain unchanged.']
status['record']=relative+'/record.json'
assert status['cases']==old['cases'] and status['formalProgress']==old['formalProgress'] and status['formalDependencies']==old['formalDependencies']

documents=prior['documents']; before_hashes={p:sha(p) for p in documents}; ledger=copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(ROOT/p,out/Path(p).name); assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument']==ref(status_path)
write(status_path,status)
for p in documents:
    d=read(p); port=d['r17IndependentConstructionSourceDrift']; port['statusDocument']=ref(status_path); port['sourceChanges']=status['sourceChanges']; write(p,d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in documents:
    current=read(p); previous=read(out/Path(p).name); port=current.pop('r17IndependentConstructionSourceDrift'); before_port=previous.pop('r17IndependentConstructionSourceDrift'); assert current==previous,p
    assert port.pop('statusDocument')==ref(status_path); before_port.pop('statusDocument')
    assert port.pop('sourceChanges')==status['sourceChanges']; before_port.pop('sourceChanges'); assert port==before_port
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions']==ledger
verify(prior['protectedHashes'])
mirrors=read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes(),p
for p,c in changes.items(): assert sha(p)==c['afterSha256']
record=dict(identity='r17-changeset-diff-record/1',status='RECORDED_AND_POST_WRITE_VERIFIED',priorRecord=ref(prior_path),statusDocument=ref(status_path),documents=documents,beforeDocumentHashes=before_hashes,afterDocumentHashes={p:sha(p) for p in documents},protectedHashes=prior['protectedHashes'],followup=followup,checks=dict(originalCasesPreserved=24,formalProgressUnchanged=True,originalLedgerUnchanged=True,mirrors=len(mirrors),protectedPaths=len(prior['protectedHashes']),scopedActualCases=sum(len(s['cases']) for s in support.values() if 'cases' in s),exactCurrentHashesVerified=True),qualification='NOT_RUN',formalAdmission=False)
write(relative+'/record.json',record)
print(json.dumps(dict(record=relative+'/record.json',status=record['status'],productChanges=2,sourceChanges=len(status['sourceChanges']),formalProgress=status['formalProgress'])))
