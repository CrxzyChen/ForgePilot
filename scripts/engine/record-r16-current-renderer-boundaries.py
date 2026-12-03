"""Append current precision and historical mechanism evidence, not acceptance."""
import copy,hashlib,json,shutil,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))
spec=read(BASE/'contract.json');prior=read(spec['priorRecord'])
assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
audit=read(BASE/'audit-result.json');assert audit['status']=='PASS_CURRENT_NATURAL_PRECISION_DIAGNOSTIC_ONLY'
for p,h in audit['hashes'].items():assert sha(p)==h,p
analysis=read(BASE/'analysis.json');documents=prior['documents'];original=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions'];assert original==prior['unchangedOriginalLedgerPort']
historical=read(spec['historicalReview']);assert historical['sourceEpoch']=='HISTORICAL_TRACE_NOT_CURRENT_STUDIO'
port=dict(identity=spec['identity'],status=analysis['status'],contract=ref(BASE/'contract.json'),collection=ref(analysis['collection']),analysis=ref(BASE/'analysis.json'),audit=ref(BASE/'audit-result.json'),historicalRendererGcReview=ref(spec['historicalReview']),
    historicalSourceEpoch=historical['sourceEpoch'],historicalChangedStudioSourceBindings=historical['changedStudioSourceBindings'],historicalNaturalGcCollections=184,historicalNaturalMajorGcCollections=173,
    historicalScope='Offline recomputation of existing original trace with zero new actors. Natural post-major live heap and capacity are separate counters, not an object retaining path or current Studio proof.',
    currentStartup='Default Electron startup with no js-flags; same current ordinary Studio build. No private nursery intervention or product configuration change.',
    cycles=39,fixedWarmupCycles=9,measuredCycles=30,frames=4680,ticks=analysis['ticks'],audioPairs=1248,processBoundaries=79,precisionReads=40,currentParents=1,sourceCurrentForDiagnostic=True,
    summary=analysis['summary'],metrics='All39 original closed samples and40 CDP heap/DOM precision records. Each original process-tree read precedes the added precision read. Report every sample and final-DPI medians/slopes; main V8 spaces kept separately.',
    staticGameRowPixelPairs=3,fullWorkbenchVisualParity='NOT_RUN',auditCases=5,falsePromotionRejections=8,limits=spec['limits'],
    productSourceChanged=False,productConfigurationAdopted=False,currentProductOriginalIgnoredExecutions=0,originalSelectedRustLedgerChanged=False,currentOriginalLedgerPortIdentity=original['identity'],originalOraclesTolerancesAndBudgetsChanged=False,
    StudioMemoryLeakRootCause='UNRESOLVED',fullRssQualification='NOT_RUN',fullR16Qualification='NOT_RUN',qualification='NOT_RUN',formalAdmission=False)
text=('2026-10-11: Current default-startup Renderer precision diagnostic completed one original39-cycle parent:9fixed warm+30measured,4680distinct frames/'+str(analysis['ticks'])+'ticks/1248audio pairs/79process boundaries/40precision reads. Original120frame/32voice/DPI/retirement/close assertions retained. '
    'All original immediate process-tree reads selected before added CDP heap/DOM observations; no trace,HeapProfiler,forcedGC,pressure,caps or product changes. Per-final-DPI results: '+json.dumps(analysis['summary'],separators=(',',':'))+'. '
    'Historical offline Renderer trace independently recomputed184 contiguous naturalGC pairs/173major;6changed Studio bindings explicitly exclude current-source reuse. Stable old post-major live sizes with larger nursery capacity do not identify current retaining paths. '
    'One diagnostic parent and boundary samples are not3qualification repetitions or complete peaks. RootcauseUNRESOLVED/fullRSSqualificationNOT_RUN;5auditcases/8false-promotion controls pass. Formal33/48,native/27 ledger112/109/3/37,original4closingFAIL,steady16MiB,device deferral and pending approvals unchanged.')
append=dict(gaps=[text],evidencePointers=['/currentRendererNaturalPrecision/audit/receipt'],diagnosticPointers=['/currentRendererNaturalPrecision/analysis/receipt','/currentRendererNaturalPrecision/historicalRendererGcReview/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in documents:before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(Path(spec['priorRecord']).parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-current-renderer-precision-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,unchangedOriginalLedgerPort=original,priorRecord=spec['priorRecord'],qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-current-renderer-boundaries-record.py',out/'verify-record.py')
for p in documents[:2]:
    d=read(ROOT/p);assert 'currentRendererNaturalPrecision'not in d;d['currentRendererNaturalPrecision']=port;d['currentR16ClosingAssembly']['rendererNaturalPrecision']=port;write(ROOT/p,d)
d=read(ROOT/documents[2]);case=next(c for c in d['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/documents[2],d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
r=subprocess.run(['python','-X','utf8',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=120)
(out/'verification-stdout.txt').write_text(r.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(r.stderr,encoding='utf8');assert r.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
