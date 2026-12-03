"""Record bounded source diagnostics, shared MCP selection and mapped work."""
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
def baseline(p,count):
    r=read(p); assert r['scope']=='BASELINE' and r['status']=='FAIL' and len(r['cases'])==len(r['failures'])==count and not r['skips'] and not r['changedInputs']
    assert set(r['sourceSnapshots'])==set(r['hashes'])
    for source,snapshot in r['sourceSnapshots'].items(): assert sha(absolute(p).parent/snapshot)==r['hashes'][source],source
    verify(r['artifactHashes']); return r

prior_path='artifacts/engine-functional/r17-changeset-diff-record/record-3_0hlpzc/record.json'
prior=read(prior_path); assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
status_path='docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path)==prior['statusDocument']['receiptSha256']; verify(prior['protectedHashes'])
preparation_path='artifacts/engine-functional/r17-diagnostic-return-preparation/prepared-yupape1g/preparation.json'; preparation=read(preparation_path)
mcp_preparation_path='artifacts/engine-functional/r17-diagnostic-mcp-preparation/prepared-ya_y0ho0/preparation.json'; mcp_preparation=read(mcp_preparation_path)
mapped_preparation_path='artifacts/engine-functional/r17-diagnostic-mapped-preparation/prepared-ggww87ih/preparation.json'; mapped_preparation=read(mapped_preparation_path)
assert preparation['status']=='FROZEN_BEFORE_PRODUCT_EDITS' and mcp_preparation['status']=='FROZEN_BEFORE_MCP_PRODUCT_EDITS' and mapped_preparation['status']=='FROZEN_BEFORE_GENERATOR_PRODUCT_EDITS'
for item in [*preparation['contracts'],mcp_preparation['contract'],mapped_preparation['contract']]: assert sha(item['receipt'])==item['receiptSha256']
for item in [preparation['baseline'],mcp_preparation['baseline'],mapped_preparation['baseline']]: assert sha(item['receipt'])==item['receiptSha256']
before=baseline(preparation['baseline']['receipt'],2); observations=read(next(iter(before['artifactHashes'])))['observations']
assert len(observations)==2 and sum(o['status']=='ACCEPTED' and o['rows']==16000 and o['returnedBytes']>1048576 for p in observations for o in p['outcomes'])==4
old_baseline_path='artifacts/engine-functional/R17/P88-02-diagnostic-return/run-CWpAUx/result.json'; baseline(old_baseline_path,2)
mcp_before=baseline(mcp_preparation['baseline']['receipt'],1); assert read(next(iter(mcp_before['artifactHashes'])))['observations'][0]['pathAdvertised'] is False
mapped_before=baseline(mapped_preparation['baseline']['receipt'],1); assert read(next(iter(mapped_before['artifactHashes'])))['observation']['actualMappedPositionSplits']==32000
assert sha(mapped_preparation['beforeSnapshot'])==mapped_preparation['beforeSha256']

support={
 'diagnosticReturn':gate('artifacts/engine-functional/R17/P88-02-diagnostic-return/run-1zMxv6/result.json',2),
 'parserParity':gate('artifacts/engine-functional/R17/P88-02-diagnostic-parser-parity/run-Q2ggsr/result.json',1),
 'counterBoundaries':gate('artifacts/engine-functional/R17/P88-02-diagnostic-counter/run-Rfv2q2/result.json',5),
 'mcpSelection':gate('artifacts/engine-functional/R17/P88-02-diagnostic-mcp-selection/run-9FIVyz/result.json',1),
 'mcpErrors':gate('artifacts/engine-functional/R17/P88-02-diagnostic-mcp-errors/run-sH3zbX/result.json',2),
 'mappedWork':gate('artifacts/engine-functional/R17/P88-02-diagnostic-mapped-work/run-qidxNr/result.json',1),
 'coldLoading':gate('artifacts/engine-functional/R17/P88-02-diagnostic-cold-loading/run-adf5bg/result.json',1),
 'languagePositions':gate('artifacts/engine-functional/R16/language-position-work/run-eV9NKw/result.json',4),
 'dependencyGuard':gate('artifacts/r10-architecture/P68-01/run-PTUGuA/result.json',4),
 'changesetRegressions':gate('artifacts/engine-functional/R17/P88-01-changeset-regressions/run-0EgvPP/result.json',3),
}
assert [c['id'] for c in before['cases']]==[c['id'] for c in support['diagnosticReturn']['cases']]
assert [c['id'] for c in mcp_before['cases']]==[c['id'] for c in support['mcpSelection']['cases']]
assert [c['id'] for c in mapped_before['cases']]==[c['id'] for c in support['mappedWork']['cases']]
for c in support['diagnosticReturn']['cases']:
    assert c['details']['sourceWrites']==0 and len(c['details']['outcomes'])==2
    for o in c['details']['outcomes']: assert o['status']=='REJECTED' and o['code']=='WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED' and o['details']['maxReturnedDiagnosticBytes']==1048576
parity=support['parserParity']['cases'][0]['details']; assert parity['selectionsCompared']==12 and parity['rowsCompared']==16 and parity['sourceWrites']==0
for c in support['counterBoundaries']['cases']: assert c['details']['counterOnly']
mapped=support['mappedWork']['cases'][0]['details']; assert mapped['actualMappedPositionSplits']==11294 and mapped['originalEagerMappedPositionSplits']==32000 and mapped['budgetStillRejects'] and mapped['mappingOnly']
cold=support['coldLoading']['cases'][0]['details']; assert cold['unusedCompilerLoads']==0 and cold['firstActualParserLoads']==1 and cold['intentionalOwnedFixtureSourceWrites']==1
domain_path=support['changesetRegressions']['cases'][0]['details']['receipt']; domain=read(domain_path); assert domain['passed'] and domain['commands']==5; verify(domain['sources'])
assert len(support['changesetRegressions']['cases'][2]['details']['checks'])==8
type_path='artifacts/engine-functional/r17-diagnostic-return-verification/run-95nXsi/result.json'; types=read(type_path)
assert types['status']=='PASS' and types['diagnostics']==types['lintExitCode']==0 and len(types['roots'])==11
verify({**types['hashes'],**types['artifactHashes']})
support['typeLint']={**ref(type_path),'status':'PASS','scope':'Three product roots and eight scoped assertion scripts, TypeScript and lint','roots':types['roots'],'currentWholeRecordedClosure':True,'qualification':'NOT_RUN','formalAdmission':False}
type_failure_path='artifacts/engine-functional/r17-diagnostic-return-verification/run-1IGOiw/result.json'; failed_types=read(type_failure_path)
assert failed_types['status']=='FAIL' and failed_types['diagnostics']==2 and failed_types['lintExitCode']==1; verify(failed_types['artifactHashes'])
contracts=['docs/design/R17-DIAGNOSTIC-RETURN-CONTRACT-v1.json','docs/design/R17-DIAGNOSTIC-COMPILER-BINDINGS-v2.json','docs/design/R17-DIAGNOSTIC-MCP-SELECTION-v1.json','docs/design/R17-DIAGNOSTIC-MAPPED-WORK-v1.json','docs/design/R17-DIAGNOSTIC-MAPPED-OBSERVER-TYPING-v2.json']

base=ROOT/'artifacts/engine-functional/r17-diagnostic-return-record'; base.mkdir(parents=True,exist_ok=True); out=Path(tempfile.mkdtemp(prefix='record-',dir=base)); relative=str(out.relative_to(ROOT)).replace('\\','/')
shutil.copyfile(ROOT/status_path,out/Path(status_path).name); old=read(status_path); status=copy.deepcopy(old); changes={}
for index,c in enumerate([*preparation['changes'],*mcp_preparation['changes']]):
    assert sha(c['beforeSnapshot'])==c['beforeSha256']; candidate=out/f'{index}-after.ts'; shutil.copyfile(ROOT/c['path'],candidate)
    changes[c['path']]=dict(beforeSha256=c['beforeSha256'],beforeSnapshot=ref(c['beforeSnapshot']),afterSha256=sha(c['path']),afterSnapshot=ref(candidate))
new_path=preparation['newProductPaths'][0]; candidate=out/'2-after.ts'; shutil.copyfile(ROOT/new_path,candidate)
changes[new_path]=dict(new=True,afterSha256=sha(new_path),afterSnapshot=ref(candidate)); assert len(changes)==3
historical={}
for key,item in status['support'].items():
    r=read(item['receipt']); bindings={**r.get('hashes',{}),**r.get('artifactHashes',{})}; drift=[p for p,h in bindings.items() if sha(p)!=h]
    if drift:
        historical[key]=drift; item['currentWholeRecordedClosure']=False
        item['applicability']='Preserved at its recorded source epoch. Bounded diagnostic mapping and MCP selection change the host/worker closure; no current whole-source, runtime/window or performance readmission is inferred.'
for p,c in changes.items():
    if p in status['sourceChanges']:
        assert status['sourceChanges'][p]['afterSha256']==c['beforeSha256']; status['sourceChanges'][p]['afterSha256']=c['afterSha256']
    else: status['sourceChanges'][p]={k:v for k,v in c.items() if k!='afterSnapshot'}
assert len(status['sourceChanges'])==54
status['support'].update({'diagnosticReturn/'+k:v for k,v in support.items()})
status['supplementalContracts'].extend(ref(p) for p in contracts)
status['originalFrozenContractSourceDrift']=[dict(path=p,frozenSha256=h,currentSha256=sha(p)) for p,h in read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p)!=h]
status['currentRawControlMeasurement']['currentWholeRecordedClosure']=False
status['currentRawControlMeasurement']['applicability']='Original measurements preserved. No current 72-journey, P95 or control/child RSS measurement in this diagnostic followup.'
status['verification']['currentWholeRecordedClosure']=False; status['verification']['applicability']='Initial verification preserved; current scoped checks are in diagnosticReturn support.'
intermediate_paths=['artifacts/engine-functional/R17/P88-02-diagnostic-return/run-05RAy3/result.json','artifacts/engine-functional/R17/P88-02-diagnostic-return/run-6zfZfX/result.json','artifacts/engine-functional/R17/P88-02-diagnostic-mapped-work/run-qYwiZu/result.json','artifacts/engine-functional/R17/P88-02-diagnostic-parser-parity/run-yHPl8S/result.json','artifacts/engine-functional/R17/P88-02-diagnostic-mcp-selection/run-vW9Eke/result.json','artifacts/engine-functional/R17/P88-02-diagnostic-mcp-errors/run-WyQUHO/result.json']
followup=dict(identity='r17-diagnostic-return-followup/1',priorRecord=ref(prior_path),priorStatusSnapshot=ref(out/Path(status_path).name),preparation=ref(preparation_path),mcpPreparation=ref(mcp_preparation_path),mappedPreparation=ref(mapped_preparation_path),contracts=[ref(p) for p in contracts],baseline=preparation['baseline'],mcpBaseline=mcp_preparation['baseline'],mappedBaseline=mapped_preparation['baseline'],budgetBaselineCasesFailed=2,directAndCommandAcceptedBefore=4,sourceChanges=changes,support=support,historicalWholeClosureDrift=historical,compilerBindingCorrection=dict(rawPriorBaseline=ref(old_baseline_path),priorCompilerByteBinding='NOT_ESTABLISHED_BY_V1_RECEIPT',correctedBaseline=preparation['baseline'],installedVersion='5.9.3'),observerTypingCorrection=dict(preservedVerificationFailure=ref(type_failure_path),oldExecutedCheckerSnapshotBoundBy=mapped_preparation['baseline'],caseAndAssertionsUnchanged=True,productEditsForTyping=0),intermediateReceipts=[{**ref(p),'currentWholeRecordedClosure':False,'applicability':'Preserved raw intermediate PASS; final scoped checks bind current implementation.'} for p in intermediate_paths],intermediateHelperSnapshot=ref('artifacts/engine-functional/r17-diagnostic-return-intermediate/saved-igvfm96s/intermediate.json'),claim='Source diagnostic arrays admit exact aggregate JSON UTF-8 <=1048576 bytes. No partial/truncated success; actual Studio and MCP return localized structured errors and the same admitted rows. MCP optional path enables a subsequent smaller query. Source diagnostic mapping yields incrementally and stops after rejection, preserving the original parser and cold installed-compiler behavior.',limitBytes=1048576,mappedPositionSplits=dict(before=32000,after=11294,scope='Actual mapping observation only, not whole compiler allocation or RSS'),currentPerformanceMeasurement='NOT_RUN',completeBudgetEnforcement='NOT_IMPLEMENTED',qualification='NOT_RUN',formalAdmission=False)
status['followups'].append(followup); status['preservedFailures'].extend([ref(old_baseline_path),preparation['baseline'],mcp_preparation['baseline'],mapped_preparation['baseline'],ref(type_failure_path)])
status['implementation'].append('Source diagnostic arrays now enforce aggregate 1 MiB JSON UTF-8 before returning or appending each mapped row; over-budget results remain structured failures with the current path. The actual MCP tools/list advertises optional path and tools/call forwards it to Studio, enabling admitted selection after aggregate failure. Incremental parser row mapping preserves exact diagnostic semantics and stops unused mappings on rejection.')
obsolete='Ordinary source and aggregate file-diff bounds are implemented with scoped current direct/shared cases. Returned 1 MiB diagnostics, summary/description size, complete returned DTO limits and child/control RSS qualification remain unimplemented or unmeasured.'
assert obsolete in status['limitations']; status['limitations'].remove(obsolete)
status['limitations'].extend([
 'Ordinary source, aggregate file-diff and source-diagnostic array bounds have scoped implementation evidence. Summary/description size, build/replay/test error details, complete command/MCP envelopes and control/child RSS qualification remain unimplemented or unmeasured.',
 'The source diagnostic limit counts the returned ProjectDiagnostic array, not the complete duplicated MCP text/structured envelope. The compiler still parses/emits its selected source and can allocate raw diagnostics; enumeration and full compiler work/RSS are not qualified by this cap. Mapping work alone is observed as 32000 to 11294 source-position splits.',
 'Counter-only exact JSON boundary rows are not compiler output or compiler acceptance. Original cold-load assertions ran unchanged; their one intended owned fixture scene edit is separate from read-only diagnostic cases, which write zero original source bytes.',
 'Diagnostic baseline v1 omitted external compiler byte bindings and is not complete compiler-identity evidence. The corrected baseline froze TypeScript 5.9.3 package/module bytes before edits. Observer typing/lint failures and exact old checker snapshots remain preserved.'
])
status['next']=['Continue independent summary/description and remaining returned-result admission under frozen contracts and actual before-change baselines; measure current control/child RSS and unchanged P95 budgets.','R16 root cause, full GPU frame association and original failures remain unresolved; second physical output remains DEFERRED_NOT_RUN.','Formal R17/R18 dependencies and accepted progress 33/48 remain unchanged.']
status['record']=relative+'/record.json'; assert status['cases']==old['cases'] and status['formalProgress']==old['formalProgress'] and status['formalDependencies']==old['formalDependencies']

documents=prior['documents']; before_hashes={p:sha(p) for p in documents}; ledger=copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(ROOT/p,out/Path(p).name); assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument']==ref(status_path)
write(status_path,status)
for p in documents:
    d=read(p); port=d['r17IndependentConstructionSourceDrift']; port['statusDocument']=ref(status_path); port['sourceChanges']=status['sourceChanges']; write(p,d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in documents:
    current=read(p); previous=read(out/Path(p).name); port=current.pop('r17IndependentConstructionSourceDrift'); before_port=previous.pop('r17IndependentConstructionSourceDrift'); assert current==previous,p
    assert port.pop('statusDocument')==ref(status_path); before_port.pop('statusDocument'); assert port.pop('sourceChanges')==status['sourceChanges']; before_port.pop('sourceChanges'); assert port==before_port
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions']==ledger
verify(prior['protectedHashes']); mirrors=read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes(),p
for p,c in changes.items(): assert sha(p)==c['afterSha256']
record=dict(identity='r17-diagnostic-return-record/1',status='RECORDED_AND_POST_WRITE_VERIFIED',priorRecord=ref(prior_path),statusDocument=ref(status_path),documents=documents,beforeDocumentHashes=before_hashes,afterDocumentHashes={p:sha(p) for p in documents},protectedHashes=prior['protectedHashes'],followup=followup,checks=dict(originalCasesPreserved=24,formalProgressUnchanged=True,originalLedgerUnchanged=True,mirrors=len(mirrors),protectedPaths=len(prior['protectedHashes']),scopedCases=sum(len(s['cases']) for s in support.values() if 'cases' in s),counterOnlyCases=5,exactCurrentHashesVerified=True),qualification='NOT_RUN',formalAdmission=False)
write(relative+'/record.json',record); print(json.dumps(dict(record=relative+'/record.json',status=record['status'],productChanges=3,sourceChanges=len(status['sourceChanges']),formalProgress=status['formalProgress'])))
