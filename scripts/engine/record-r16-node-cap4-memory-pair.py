"""Append actual prefix evidence while preserving formal and native ledgers."""
import copy, hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(sys.argv[1]).resolve()
PRIOR=ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-7de6nyz8/record-hqewsm2e/record.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def write(p,v):Path(p).write_bytes((json.dumps(v,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))

spec=read(BASE/'contract.json');audit=read(BASE/'audit-result.json');prior=read(PRIOR)
assert audit['status']=='PASS_INDEPENDENT_FIXED_PAIR_DIAGNOSTIC_ONLY'
assert len(audit['cases'])==5 and all(c['status']=='PASS'for c in audit['cases'])
assert len(audit['controls'])==9 and all(c['status']=='PASS_REJECTED'for c in audit['controls'])
assert (audit['cycles'],audit['frames'],audit['audioPairs'],audit['processBoundaries'],audit['recomputedSeries'])==(78,9360,2496,158,72)
assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
assert read(BASE/'plot-environment-failure.json')['status']==read(BASE/'plot-bundled-environment-failure.json')['status']=='FAILED_BEFORE_PLOTTING'
for p,h in audit['hashes'].items():assert sha(ROOT/p)==h,p
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
docs=prior['documents'];original=read(ROOT/docs[0])['currentOriginalRustIgnoredExecutions']
assert original==prior['unchangedOriginalLedgerPort']
comparison=[dict(finalDpi=c['finalDpi'],treeRssGrowthMiB=c['growthMiB']['treeRss'],mainRssGrowthMiB=c['growthMiB']['mainRss'],rendererRssGrowthMiB=c['growthMiB']['rendererRss'],gpuProcessRssGrowthMiB=c['growthMiB']['gpuProcessRss'])for c in audit['comparisons']]
changes=[c['treeRssGrowthMiB']['candidateMinusDefault']for c in comparison]
observation='LOWER_IN_THIS_SINGLE_PAIR_ONLY'if all(v<0 for v in changes)else('WORSE_IN_THIS_SINGLE_PAIR'if all(v>0 for v in changes)else'MIXED_OR_NO_REDUCTION_IN_THIS_SINGLE_PAIR')
port=dict(identity='r16-current-node-cap4-single-memory-pair/1',status=audit['status'],
    contract=ref(BASE/'contract.json'),collection=ref(BASE/'result.json'),analysis=ref(BASE/'analysis.json'),audit=ref(BASE/'audit-result.json'),
    plotStatus='NOT_GENERATED_EXISTING_RENDERER_DEPENDENCIES_UNAVAILABLE',plotEnvironmentFailure=ref(BASE/'plot-environment-failure.json'),plotBundledEnvironmentFailure=ref(BASE/'plot-bundled-environment-failure.json'),
    actorOrder=['default','cap4'],actualWorkbenchParents=2,fixedWarmCyclesPerParent=9,fixedMeasuredCyclesPerParent=30,
    completeCycles=78,distinctComposedFrames=9360,committedTicks=audit['ticks'],audioStartStopPairs=2496,originalOsBoundaries=158,
    mainMaximumNewSpaceBytes=audit['mainMaximumNewSpaceBytes'],measuredSeries=72,comparison= comparison,descriptiveObservation=observation,
    sourceAndArtifactBindings=len(audit['hashes']),auditCases=5,rejectedCorruptions=9,actorRetries=0,
    productSourceChanged=False,productConfigurationAdopted=False,mainOnlyClaim=False,qualificationRepetitionsPerArm=0,
    actualOtherWorkerHeapSizing='NOT_RUN',bundledWorkerColdTaskPerformance='NOT_RUN',statisticalThroughput='NOT_RUN',
    nativeOriginalTestsExecuted=0,originalSelectedRustLedgerChanged=False,originalOraclesTolerancesAndBudgetsChanged=False,
    StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
    scope=audit['limitations'],next='Use every fixed-window result to decide whether the coupled-policy hypothesis deserves further construction;one chronological pair is insufficient for stable16MiB memory qualification,exclusiveattribution or defaultpolicy adoption.')
text=('2026-10-11: One current-source default/cap4 chronological Workbench pair completes all78originalcycles: '
      '9360changing composed captures,2496audio start/stop pairs,allnative/font/observer retirements and158OSboundaries. '
      'Each arm includes allfixed9warm+30measured cycles. Natural Mainspace samples follow originalRSSreads;startupflagremovedbeforerenderer. '
      'Five independent auditcases/ninefalse-promotionrejections and72median/slope series pass. Mainmaximumnewspacebytes='+str(audit['mainMaximumNewSpaceBytes'])+'. '
      'Per-final-DPI treeRSSlast3-minus-first3 median growthMiB='+str([c['treeRssGrowthMiB']for c in comparison])+'. Observation='+observation+'. '
      'This is one default-first pair withchronologicalconfounding,notthreequalificationrepetitions;per-processRSSsum mayinclude sharedpages,GPUprocessRSSisnotdeviceVRAM,andcountersarekeptseparate. '
      'No favorable replay,adaptivewarmup,forcedGC,profiling/trace,productpolicy orcausalleakclaim. '
      'OtherWorkeractualheapcapacity,bundledcoldtask/statisticalthroughput andwholeR16qualification remainNOT_RUN. '
      'Formal33/48,native112/109/3/37 and140selectedRustprocesses,original4closingFAIL,16MiBsteadybudget,physical-outputdeferral andpendingapproval unchanged.')
append=dict(gaps=[text],evidencePointers=['/currentNodeCap4MemoryPair/audit/receipt'],diagnosticPointers=['/currentNodeCap4MemoryPair/analysis/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in docs:
    before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(PRIOR.parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-node-cap4-memory-pair-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=docs,
    beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,
    unchangedOriginalLedgerPort=original,priorRecord=str(PRIOR),qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record)
for p in docs[:2]:
    d=read(ROOT/p);assert 'currentNodeCap4MemoryPair'not in d
    d['currentNodeCap4MemoryPair']=port;d['currentR16ClosingAssembly']['nodeCap4MemoryPair']=port;write(ROOT/p,d)
d=read(ROOT/docs[2]);case=next(c for c in d['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/docs[2],d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in docs[:2]:
    d=read(ROOT/p);assert d['currentOriginalRustIgnoredExecutions']==d['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']==original
    assert d.pop('currentNodeCap4MemoryPair')==d['currentR16ClosingAssembly'].pop('nodeCap4MemoryPair')==port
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
verification=dict(status='PASS_RECORDED_FIXED_MEMORY_PAIR_DIAGNOSTIC_ONLY',mirrors=27,artifactBindings=len(audit['hashes']),protectedPaths=len(prior['protectedHashes']),
    completeCycles=78,frames=9360,audioPairs=2496,series=72,formalProgress=33,originalLedgerChanged=False,productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(out/'post-write-verification.json',verification);record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=verification)))
