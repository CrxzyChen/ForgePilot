"""Record actual paired main allocation evidence, without promoting qualification."""
import copy,hashlib,json,shutil,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))
spec=read(BASE/'contract.json');prior=read(spec['previousRecord']);assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
audit=read(BASE/'audit-result.json');assert audit['status']=='PASS_PAIRED_MAIN_ALLOCATION_ONLY'
for p,h in audit['hashes'].items():assert sha(p)==h,p
analysis=read(BASE/'analysis.json');metrics=analysis['allocation'];matrix=audit['matrix'];documents=prior['documents']
original=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions'];assert original==prior['unchangedOriginalLedgerPort']
port=dict(identity='r16-current-ui-main-allocation-pair/1',status=analysis['decision'],audit=ref(BASE/'audit-result.json'),analysis=ref(BASE/'analysis.json'),collection=ref(analysis['gate']),contract=ref(BASE/'contract.json'),hardwareInventory=ref(BASE/'hardware-before.json'),
    productSources=prior['port']['productSources'],sourceBuildDifference='705 mapped actual main modules; exactly the two pre-adoption validator/host modules differ. Current normal Studio source in candidate; all other modules identical.',
    independentParents=6,order=spec['order'],cycles=18,distinctFrames=2160,audioPairs=576,processBoundaries=42,committedTicks=matrix['totalTicks'],sampledTicks=matrix['sampledTicks'],allocation=metrics,
    scope='Main-process cumulative sampled allocation over two full ordinary Workbench cycles after one full warm cycle in each independent parent. Original120 distinct changing captures,32 audio voices,DPI transitions and all per-cycle retirements retained. All six scheduled parents counted, no rerun or sample selection.',
    normalization='Both raw weighted bytes and per actual committed tick are reported. Fixed open/close/capture overhead remains in normalized cost. Medians and three fixed pairs; this does not establish statistical significance or allocations per UI publication.',
    frozenMateriality=spec['decision'],falseEvidenceControls=12,productChanged=False,currentProductOriginalIgnoredExecutions=0,originalSelectedRustLedgerChanged=False,currentOriginalLedgerPortIdentity=original['identity'],originalOraclesTolerancesAndBudgetsChanged=False,
    StudioMemoryLeakRootCause='UNRESOLVED',wholeStudioAllocationReduction='NOT_MEASURED',mainProcessAllocationReduction='MEASURED_CUMULATIVE_SAMPLING_DIAGNOSTIC',longRssQualification='NOT_RUN',fullR16Qualification='NOT_RUN',qualification='NOT_RUN',formalAdmission=False,
    nextRequiredValidation='Use current source evidence for a new natural-memory mechanism test. V8 sampling can induce GC; cumulative main allocation reduction cannot pass RSS or identify retained/leaked objects. Keep original steady16MiB and fixed9+30x3 method, calibration/peak/other R16 gaps and pending approvals unchanged.')
text=('2026-10-11: Current ordinary Studio main-process paired allocation measured in six independent parents, fixed B,C,C,B,B,C order; 705 mapped main sources differ only in the two adopted UI2 validator/host modules. '
    f'18 original full cycles/2160 distinct frames/{matrix["totalTicks"]} committed ticks/576 audio pairs/42 OS boundaries, all collection7cases and analysis3cases PASS. '
    f'Raw median sampled bytes {metrics["baselineMedianSampleBytes"]}->{metrics["candidateMedianSampleBytes"]}; median bytes per actual committed tick {metrics["baselineMedianBytesPerTick"]}->{metrics["candidateMedianBytesPerTick"]} ({metrics["reductionPercent"]}% reduction); fixed-pair direction {metrics["directionPairs"]}/3. '
    f'Frozen5% materiality verdict {analysis["decision"]}; independent recomputation and12 false-evidence controls PASS. '
    'V8 sampling can induce GC; this measures cumulative main allocation, not retained bytes/whole Studio allocation/natural RSS/leak causality. No product changes in this experiment; native/27 ledger112selected/109PASS/3FAIL/37current and formal33of48 unchanged. Original closing4FAIL, steady16MiB and longRSS NOT_RUN remain.')
append=dict(gaps=[text],evidencePointers=['/currentMainUiAllocationPair/audit/receipt'],diagnosticPointers=['/currentMainUiAllocationPair/analysis/receipt','/currentMainUiAllocationPair/collection/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in documents:before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(Path(spec['previousRecord']).parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-ui-main-allocation-pair-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,unchangedOriginalLedgerPort=original,priorRecord=spec['previousRecord'],qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-ui-main-allocation-pair-record.py',out/'verify-record.py')
for p in documents[:2]:
    data=read(ROOT/p);assert 'currentMainUiAllocationPair' not in data;data['currentMainUiAllocationPair']=port;data['currentR16ClosingAssembly']['mainUiAllocationPair']=port;write(ROOT/p,data)
data=read(ROOT/documents[2]);case=next(c for c in data['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
r=subprocess.run(['python','-X','utf8',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=120)
(out/'verification-stdout.txt').write_text(r.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(r.stderr,encoding='utf8');assert r.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
