"""Append actual prefix evidence while preserving formal and native ledgers."""
import copy, hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(sys.argv[1]).resolve()
PRIOR=ROOT/'artifacts/engine-functional/r16-node-cap4-role-preflight/prepared-0srVuo/record-w4m2y9ms/record.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def write(p,v):Path(p).write_bytes((json.dumps(v,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))

spec=read(BASE/'contract.json');audit=read(BASE/'audit-result.json');prior=read(PRIOR)
assert audit['status']=='PASS_CURRENT_WORKBENCH_FUNCTIONAL_PREFIX_ONLY'
assert len(audit['cases'])==5 and all(c['status']=='PASS'for c in audit['cases'])
assert len(audit['controls'])==7 and all(c['status']=='PASS_REJECTED'for c in audit['controls'])
assert (audit['cycles'],audit['frames'],audit['audioPairs'],audit['processBoundaries'])==(3,360,96,7)
assert audit['currentMappedModules']==918 and max(audit['mainSpaceBytes'])<=8388608
assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in audit['hashes'].items():assert sha(ROOT/p)==h,p
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
docs=prior['documents'];original=read(ROOT/docs[0])['currentOriginalRustIgnoredExecutions']
assert original==prior['unchangedOriginalLedgerPort']
port=dict(identity='r16-current-node-cap4-workbench-prefix/1',status=audit['status'],
    contract=ref(BASE/'contract.json'),terminal=ref(BASE/'collection-terminal.json'),
    actualWorkbenchResult=ref(BASE/'workbench-result.json'),audit=ref(BASE/'audit-result.json'),
    preservedPreparationAbort=ref(ROOT/'artifacts/engine-functional/r16-node-cap4-workbench-prefix/prepared-N5htLP/preparation-aborted.json'),
    preservedAuditFailure=ref(BASE/'audit-v1-optional-field-failure.json'),
    currentMappedModules=918,actualElectronVersion=audit['actualElectronVersion'],actualNodeVersion=audit['actualNodeVersion'],
    actualWorkbenchParents=1,completeCycles=3,distinctComposedFrames=360,committedTicks=audit['ticks'],audioStartStopPairs=96,
    originalOsBoundaries=7,mainSpaceBytes=audit['mainSpaceBytes'],startupSwitchRemovedBeforeRenderer=True,staticRowPixels=audit['staticRowPixels'],
    sourceAndArtifactBindings=len(audit['hashes']),auditCases=5,rejectedCorruptions=7,actorRetries=0,
    productSourceChanged=False,productConfigurationAdopted=False,mainOnlyClaim=False,
    otherActualElectronColdWorkerTaskHeapSizing='NOT_RUN',otherActualElectronColdWorkerTaskThroughput='NOT_RUN',
    nativeOriginalTestsExecuted=0,originalSelectedRustLedgerChanged=False,originalOraclesTolerancesAndBudgetsChanged=False,
    StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
    scope=audit['scope'],next='Current Electron cold SDK/model/completion/lock original tasks must retain semantic and lifecycle assertions before deciding on a new fixed memory cohort. No default cap4 policy adopted.')
text=('2026-10-11: One actual Electron44.1.1/Node24.19.0 current Workbench prefix passes all original three complete cycles: '
      '360distinct composed changing-frame captures,2241committedticks,96audio start/stop pairs,all liveDPI transitions and native/audio/font/observer retirements. '
      '918current mapped source modules match the immutable private build;consumed runtime resources are byte-bound without expanding app target junction into unrelated Cargo cache. '
      'One pre-actor preparation traversal abort and optional-field audit failure are retained;zero actor retries. '
      'Startup cap4 switch removed before renderer creation;natural Mainnew_space observations8/3/6.75MiB follow originalOSRSS reads. '
      'Three static within-parent row pairs match prior stable references. Fiveindependent auditcases/seven corruptionrejections pass. '
      'Otheractual Electroncold Worker task heap sizing/throughput remainNOT_RUN;separate Node24.11.1 task smoke does not fill that gap. '
      'No first-warm or fixed9+30x3memory qualification,no main-only/causal-leak claim or productpolicy adoption. '
      'Formal33/48,native112/109/3/37 and140selectedRustprocesses,original4closingFAIL,16MiBsteadybudget,physical-outputdeferral andpendingapproval unchanged.')
append=dict(gaps=[text],evidencePointers=['/currentNodeCap4WorkbenchPrefix/audit/receipt'],diagnosticPointers=['/currentNodeCap4WorkbenchPrefix/actualWorkbenchResult/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in docs:
    before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(PRIOR.parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-node-cap4-workbench-prefix-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=docs,
    beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,
    unchangedOriginalLedgerPort=original,priorRecord=str(PRIOR),qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record)
for p in docs[:2]:
    d=read(ROOT/p);assert 'currentNodeCap4WorkbenchPrefix'not in d
    d['currentNodeCap4WorkbenchPrefix']=port;d['currentR16ClosingAssembly']['nodeCap4WorkbenchPrefix']=port;write(ROOT/p,d)
d=read(ROOT/docs[2]);case=next(c for c in d['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/docs[2],d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in docs[:2]:
    d=read(ROOT/p);assert d['currentOriginalRustIgnoredExecutions']==d['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']==original
    assert d.pop('currentNodeCap4WorkbenchPrefix')==d['currentR16ClosingAssembly'].pop('nodeCap4WorkbenchPrefix')==port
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
verification=dict(status='PASS_RECORDED_CURRENT_WORKBENCH_PREFIX_ONLY',mirrors=27,artifactBindings=len(audit['hashes']),protectedPaths=len(prior['protectedHashes']),
    completeCycles=3,distinctFrames=360,actualAudioPairs=96,formalProgress=33,originalLedgerChanged=False,productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(out/'post-write-verification.json',verification);record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=verification)))
