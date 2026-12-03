"""Append actual prefix evidence while preserving formal and native ledgers."""
import copy, hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(sys.argv[1]).resolve()
PRIOR=ROOT/'artifacts/engine-functional/r16-node-cap4-workbench-prefix/prepared-5w9w9A/record-n8cfquo9/record.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def write(p,v):Path(p).write_bytes((json.dumps(v,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))

spec=read(BASE/'contract.json');audit=read(BASE/'audit-result.json');prior=read(PRIOR)
assert audit['status']=='PASS_EIGHT_ELECTRON_BROWSER_SOURCE_TASK_PARENTS_ONLY'
assert len(audit['cases'])==6 and all(c['status']=='PASS'for c in audit['cases'])
assert len(audit['controls'])==8 and all(c['status']=='PASS_REJECTED'for c in audit['controls'])
assert (audit['actualTaskParents'],audit['modePairs'],audit['sdkCasesPerMode'],audit['failedBootstrapParents'])==(8,4,79,2)
assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in audit['hashes'].items():assert sha(ROOT/p)==h,p
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
docs=prior['documents'];original=read(ROOT/docs[0])['currentOriginalRustIgnoredExecutions']
assert original==prior['unchangedOriginalLedgerPort']
port=dict(identity='r16-current-node-cap4-electron-cold-tasks/1',status=audit['status'],
    contract=ref(BASE/'contract.json'),actualTaskResult=ref(BASE/'result.json'),audit=ref(BASE/'audit-result.json'),
    reusedDefaultTaskResult=ref(Path(spec['earlierDefaultTasks'])/'result.json'),
    preservedReadyBootstrapFailure=ref(Path(spec['preservedFailedBootstrap'])/'bootstrap-stall-observation.json'),
    preservedArgumentBootstrapFailure=ref(Path(spec['earlierDefaultTasks'])/'cap4-argument-admission-failure.json'),
    actualTaskParents=8,modePairs=4,failedBootstrapParents=2,originalTaskRetries=0,passedDefaultParentsReusedWithoutReplay=4,
    actualElectronVersion=audit['versions']['electron'],actualNodeVersion=audit['versions']['node'],
    actualTaskCoverage=audit['rows'],sdkCasesPerMode=79,sdkTaskScope=audit['SDKScope'],compilerScratchPostRunAvailability=audit['compilerScratchPostRunAvailability'],
    sourceAndArtifactBindings=len(audit['hashes']),auditCases=6,rejectedCorruptions=8,productSourceChanged=False,productConfigurationAdopted=False,
    originalNodeCliTestsReplayed=False,actualElectronPerWorkerHeapSizing='NOT_RUN',statisticalThroughput='NOT_RUN',bundledWorkerPathEquivalence='NOT_RUN',
    nativeOriginalTestsExecuted=0,originalSelectedRustLedgerChanged=False,originalOraclesTolerancesAndBudgetsChanged=False,
    mainOnlyClaim=False,StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
    scope=audit['scope'],next='A current-source default/cap4 fixed memory comparison may test the coupled-policy hypothesis;no product cap4 or bundled/cold-Worker performance qualification is admitted.')
text=('2026-10-11: Eight successful actual Electron44.1.1 Browser/Node24.19.0 no-window parents retain original source SDK/model/completion/Windows-lock task assertions in default andcap4. '
      'SDK79cases/20negative-type examples per mode;model249sphere artifact,cancel/reopen10/active0;completion138MiBunrelatedhistory,2000latest-onlyinvalidations andlate-dispose;Windowscrossprocessbusy,prepared/appliedcrashrollback andlegacyownerhandling allpass. '
      'Original compiler/lock children useElectronrun-as-node mode while parents are realBrowserprocesses;children are separateNodeCLIroles anddo notinherit startupcap4. '
      'One readinessbootstrap andone cap4argumentparse failure are retained,bothbefore originaltask admission. Fourpasseddefaultparentsreused,zerooriginaltaskretries. '
      'Six independent auditcases/eightcorruptionrejections pass;four SDKscratchinputsremoved byunchangedhost afteroriginalhashchecks remainexplicitlyunavailable. '
      'SourceWorkerfactoriesonly;bundledWorkerpathequivalence,actualperWorkerheapcapacity,statisticalthroughput/fixedmemoryqualification remainNOT_RUN. '
      'No flag adopted orcausalleakclaim. Formal33/48,native112/109/3/37 and140selectedRustprocesses,original4closingFAIL,16MiBsteadybudget,physical-outputdeferral andpendingapproval unchanged.')
append=dict(gaps=[text],evidencePointers=['/currentNodeCap4ElectronColdTasks/audit/receipt'],diagnosticPointers=['/currentNodeCap4ElectronColdTasks/actualTaskResult/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in docs:
    before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(PRIOR.parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-node-cap4-electron-cold-tasks-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=docs,
    beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,
    unchangedOriginalLedgerPort=original,priorRecord=str(PRIOR),qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record)
for p in docs[:2]:
    d=read(ROOT/p);assert 'currentNodeCap4ElectronColdTasks'not in d
    d['currentNodeCap4ElectronColdTasks']=port;d['currentR16ClosingAssembly']['nodeCap4ElectronColdTasks']=port;write(ROOT/p,d)
d=read(ROOT/docs[2]);case=next(c for c in d['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/docs[2],d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in docs[:2]:
    d=read(ROOT/p);assert d['currentOriginalRustIgnoredExecutions']==d['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']==original
    assert d.pop('currentNodeCap4ElectronColdTasks')==d['currentR16ClosingAssembly'].pop('nodeCap4ElectronColdTasks')==port
    assert d==read(out/Path(p).name),p
old,new=read(out/Path(docs[2]).name),read(ROOT/docs[2])
oc=next(c for c in old['cases']if c['id']=='P86-02-C2');nc=next(c for c in new['cases']if c['id']=='P86-02-C2')
for k,v in append.items():
    assert nc[k]==oc.get(k,[])+v
    if k in oc:nc[k]=copy.deepcopy(oc[k])
    else:nc.pop(k)
assert old==new
mirrors=read(out/'mirror-inputs.json');assert len(mirrors)==27
for p in mirrors:assert(ROOT/p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes(),p
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
for p,h in audit['hashes'].items():assert sha(ROOT/p)==h,p
for value in port.values():
    if isinstance(value,dict)and'receipt'in value:assert sha(ROOT/value['receipt'])==value['receiptSha256']
assert original['identity']=='r16-current-original-rust-ignored-executions/27'
assert(original['selectedOriginalIgnoredIdentityCount'],original['passedOriginalIgnoredIdentityCount'],len(original['failedOriginalIgnoredIdentities']),original['currentByteBoundOriginalIgnoredIdentityCount'],original['scopedNativeTestProcesses'])==(112,109,3,37,140)
assert original['physicalSecondOutput']=='DEFERRED_NOT_RUN'
assert read(ROOT/'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval']is None
assert read(ROOT/'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval']is None
verification=dict(status='PASS_RECORDED_ELECTRON_SOURCE_COLD_TASKS_ONLY',mirrors=27,artifactBindings=len(audit['hashes']),protectedPaths=len(prior['protectedHashes']),
    actualTaskParents=8,failedBootstrapParents=2,passedDefaultParentsReused=4,formalProgress=33,originalLedgerChanged=False,productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(out/'post-write-verification.json',verification);record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=verification)))
