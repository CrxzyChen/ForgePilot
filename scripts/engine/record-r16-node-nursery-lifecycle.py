"""Append one private startup intervention; do not adopt config or qualify RSS."""
import copy,hashlib,json,shutil,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))
spec=read(BASE/'contract.json');prior=read(spec['priorRecord']);assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
audit=read(BASE/'audit-result.json');assert audit['status']=='PASS_NATURAL_COUPLED_NURSERY_DIAGNOSTIC_ONLY'
for p,h in audit['hashes'].items():assert sha(p)==h,p
analysis=read(BASE/'analysis.json');documents=prior['documents'];original=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions'];assert original==prior['unchangedOriginalLedgerPort']
cap=read(spec['startupCapability']);assert cap['distribution']=='WORKER_NURSERY_CHANGED_BY_PROCESS_FLAG'
port=dict(identity='r16-coupled-node-nursery-natural-lifecycle/1',status=analysis['decision'],contract=ref(BASE/'contract.json'),collection=ref(analysis['collection']),analysis=ref(BASE/'analysis.json'),audit=ref(BASE/'audit-result.json'),startupCapability=ref(spec['startupCapability']),functionalPrefix=ref(BASE/'functional-admission.json'),
    configuration='Private Electron startup --js-flags=--max-semi-space-size=1; remove js-flags before renderer initialization. Current normal Studio source and build unchanged in both long arms. This also affects Browser Node Worker isolates despite existing8MiB worker resource limits.',
    startupObservedBytes=dict(defaultMain=16777216,candidateMain=2097152,defaultWorker=8388608,candidateWorker=2097152,defaultRenderer=16777216,candidateRenderer=16777216),
    actualWorkerSpaces='NOT_MEASURED_IN_FULL_WORKBENCH',staticRowPixels=ref(BASE/'static-pixels.json'),withinParentStaticRowPairs=9,crossParentStaticRowComparisons=6,fullWorkbenchVisualParity='NOT_RUN',fullWorkbenchParents=3,functionalPrefixCycles=3,defaultWarmupCycles=9,defaultMeasuredCycles=30,candidateWarmupCycles=9,candidateMeasuredCycles=30,
    actualCycles=81,distinctFrames=9720,committedTicks=analysis['totalTicks'],audioPairs=2592,processBoundaries=165,comparison=analysis['comparison'],decisionDpiCount=analysis['decisionDpiCount'],maximumObservedMainNewSpaceBytes=[p['maximumObservedMainNewSpaceBytes']for p in analysis['parents']],maximumClosedTreeRssBytes=[p['maximumClosedTreeRss']for p in analysis['parents']],
    scope='One coupled Node nursery default-versus-private-flag natural39-cycle pair after a separate three-cycle functional prefix. Original120 distinct frames,32 voices,DPI transitions,resource retirement and2s close checks retained. All9warm and30measured samples,per-DPI medians/slopes and separate process cohorts included. No HeapProfiler,tracing or forced GC.',
    limits=spec['limits'],frozenInterventionScreen=spec['interventionDecision'],falsePromotionControls=12,
    preservedStartupFailures=['artifacts/engine-functional/r16-ui-main-allocation-pair/startup-t8sgnapr/failure-summary.json','artifacts/engine-functional/r16-ui-main-allocation-pair/startup-v2-zfp03g_5/result.json'],
    deliverySupport=analysis['deliverySupport'],productSourceChanged=False,productConfigurationAdopted=False,currentProductOriginalIgnoredExecutions=0,originalSelectedRustLedgerChanged=False,currentOriginalLedgerPortIdentity=original['identity'],originalOraclesTolerancesAndBudgetsChanged=False,
    wholeClosedTreeGrowthDirection='WORSE_IN_ALL_THREE_FINAL_DPI_COMPARISONS',productAdoptionDecision='DO_NOT_ADOPT_FROM_THIS_EXPERIMENT',
    StudioMemoryLeakRootCause='UNRESOLVED',fullRssQualification='NOT_RUN',fullR16Qualification='NOT_RUN',qualification='NOT_RUN',formalAdmission=False,
    nextRequiredValidation='Follow the frozen mechanism screen without claiming leak/root resolution. A private launch flag is not default product delivery support; actual Node Worker capacities,performance/CPU/input/cold-start tradeoffs,complete peaks,three qualification repetitions,calibration and other R16 gaps remain. Preserve original16MiB steady budget and failed receipts.')
text=('2026-10-11: Natural-memory private coupled Node nursery intervention completed: one cap1 three-cycle functional prefix then current default39 and private-flag39; '
    f'81 original full cycles/9720 distinct frames/{analysis["totalTicks"]}ticks/2592 audio pairs/165 boundaries, all per-cycle assertions retained. '
    f'Frozen per-final-DPI Browser growth screen: {json.dumps(analysis["comparison"],separators=(",",":"))}; decision {analysis["decision"]}. '
    'Startup capability observes main16->2MiB,NodeWorker8->2MiB,renderer16->16MiB. This is coupled main/Worker intervention; actual full-Workbench Worker spaces not measured. Current normal source/build identical; no product source/config adoption. '
    'All9warm+30measured records retained,per-DPI slopes/medians and all process cohorts included; no HeapProfiler,tracing or forcedGC. Boundary samples are not complete peaks; one pair is not3qualification repetitions; root cause remainsUNRESOLVED and qualificationNOT_RUN. '
    'Whole closed-tree RSS growth is greater under the private flag in all three final-DPI comparisons; do not adopt this setting as a Studio memory fix. '
    'Earlier ESM-ready timeout and8MiB-cap preflight with no observed difference/insufficient evidence remain preserved. Independent math and12 false-promotion controls PASS. Formal33/48,native/27 ledger112/109/3/37,original4closingFAIL,steady16MiB and pending approvals unchanged.')
append=dict(gaps=[text],evidencePointers=['/currentNodeNurseryMemoryIntervention/audit/receipt'],diagnosticPointers=['/currentNodeNurseryMemoryIntervention/analysis/receipt','/currentNodeNurseryMemoryIntervention/startupCapability/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in documents:before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(Path(spec['priorRecord']).parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-node-nursery-lifecycle-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,unchangedOriginalLedgerPort=original,priorRecord=spec['priorRecord'],qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-node-nursery-lifecycle-record.py',out/'verify-record.py')
for p in documents[:2]:
    data=read(ROOT/p);assert 'currentNodeNurseryMemoryIntervention'not in data;data['currentNodeNurseryMemoryIntervention']=port;data['currentR16ClosingAssembly']['nodeNurseryMemoryIntervention']=port;write(ROOT/p,data)
data=read(ROOT/documents[2]);case=next(c for c in data['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
r=subprocess.run(['python','-X','utf8',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=120)
(out/'verification-stdout.txt').write_text(r.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(r.stderr,encoding='utf8');assert r.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
