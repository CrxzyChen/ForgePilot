"""Preserve a rejected startup parameter and verify no long run or promotion."""
import copy,hashlib,json,shutil,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,d):Path(p).write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))
prep=read(BASE/'preparation.json');contract=read(BASE/'contract.json');result=read(BASE/'result.json')
for p,h in prep['hashes'].items():assert sha(p)==h,p
assert contract['identity']=='r16-nursery-cap8-synthetic-worker-preflight/1'and contract['order']==['default','cap8']
assert result['status']=='FAIL_SYNTHETIC_NATIVE_WORKER_OR_RENDERER_BOUND'and result['distribution']=='WORKER_NURSERY_CHANGED_BY_PROCESS_FLAG'
assert result['mainEffect']=='INSUFFICIENT_CHURN_SEPARATION'
assert result['productChanged']is False and result['qualification']=='NOT_RUN'and result['gameCycles']==0
hashes=copy.deepcopy(prep['hashes']);rows=[]
for mode in ['default','cap8']:
    value=read(BASE/(mode+'.json'));process=read(BASE/(mode+'-process.json'))
    assert process['exit']==0 and not process.get('error')and value['status']=='PASS'
    assert value['workerLimits']==dict(maxYoungGenerationSizeMb=8,maxOldGenerationSizeMb=512,stackSizeMb=8)
    assert value['startup']==('--max-semi-space-size=8'if mode=='cap8'else'')and value['rendererSwitch']==''
    assert value['productChanged']is value['forcedGc']is False and value['gameCycles']==0
    maxima={}
    for role in ['main','worker','renderer']:
        samples=value[role]['spaces'];assert len(samples)==64 and[s['round']for s in samples]==list(range(64))
        maximum=max(next(s['space_size']for s in r['spaces']if s['space_name']=='new_space')for r in samples)
        assert maximum==value[role]['maximumNewSpaceBytes'];maxima[role]=maximum
    row=next(r for r in result['rows']if r['mode']==mode)
    assert row['exit']==0 and row['status']=='PASS'
    for role in maxima:assert row[role+'MaximumNewSpaceBytes']==maxima[role]
    rows.append(dict(mode=mode,pid=process['pid'],maxima=maxima,workerLimits=value['workerLimits'],versions=value['versions']))
assert rows[0]['versions']==rows[1]['versions']
assert rows[0]['maxima']==dict(main=16777216,worker=8388608,renderer=16777216)
assert rows[1]['maxima']==dict(main=16777216,worker=16777216,renderer=16777216)
for p in BASE.iterdir():
    if p.is_file():hashes[str(p)]=sha(p)
hashes[str(Path(__file__).resolve())]=sha(__file__)
audit=dict(identity='r16-nursery-cap8-preflight-audit/1',status='PASS_REJECTED_PRIVATE_PARAMETER_ONLY',cases=[dict(id=x,status='PASS')for x in['exact-frozen-input-and-actor-bindings','two-terminal-synthetic-actors-with-original64-round-work','independent-new-space-maxima-recomputation','configured8MiB-worker-observed16MiB-and-negative-preflight-preserved','zero-game-cycles-no-product-or-qualification-promotion']],
    rows=rows,sourcePreflightStatus=result['status'],decision='NO_FULL_WORKBENCH_CAP8_LONG_RUN_AFTER_PREFLIGHT_FAILURE',newGameCycles=0,productChanged=False,qualification='NOT_RUN',formalAdmission=False,hashes=hashes,
    limits='Selected synthetic Worker only; not every Studio Worker or current actual Workbench capacities. Equal main maxima do not establish cap effectiveness. No heap/RSS/CPU/default-delivery/root-cause claim.')
assert not(BASE/'audit-result.json').exists();write(BASE/'audit-result.json',audit)
prior_path=Path(prep['currentRendererRecord']);prior=read(prior_path);assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
documents=prior['documents'];original=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions'];assert original==prior['unchangedOriginalLedgerPort']
port=dict(identity=contract['identity'],status=result['status'],preparation=ref(BASE/'preparation.json'),contract=ref(BASE/'contract.json'),result=ref(BASE/'result.json'),audit=ref(BASE/'audit-result.json'),
    defaultMainNewSpaceBytes=16777216,candidateMainNewSpaceBytes=16777216,defaultWorkerNewSpaceBytes=8388608,candidateWorkerNewSpaceBytes=16777216,configuredWorkerYoungGenerationMiB=8,defaultRendererNewSpaceBytes=16777216,candidateRendererNewSpaceBytes=16777216,
    mainEffect='INSUFFICIENT_CHURN_SEPARATION',workerEffect='WORKER_NURSERY_CHANGED_BY_PROCESS_FLAG',decision=audit['decision'],syntheticParents=2,churnRoundsPerRolePerParent=64,gameCycles=0,
    scope=audit['limits'],productSourceChanged=False,productConfigurationAdopted=False,originalSelectedRustLedgerChanged=False,qualification='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',formalAdmission=False)
text=('2026-10-11: Moderate private --js-flags=--max-semi-space-size=8 synthetic preflight rejected before full Workbench: two actors exit0 with all64rounds main/Worker/blank-renderer; same Electron44.1.1. Main16->16MiB gives no separation, renderer16->16MiB after switch removal, but selected native-configured8MiB Worker new_space8->16MiB. Original preflight FAIL and5case integrity/recomputation audit preserved; no cap8 long run,product config change or claim that other Workers are unchanged. Source-bound current39-cycle Renderer diagnosis retained. RootcauseUNRESOLVED/qualificationNOT_RUN; formal33/48,native112/109/3/37,original4closingFAIL,16MiB budget and pending approvals unchanged.')
append=dict(gaps=[text],evidencePointers=['/currentCap8NurseryPreflight/audit/receipt'],diagnosticPointers=['/currentCap8NurseryPreflight/result/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in documents:before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(prior_path.parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-rejected-cap8-preflight-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=prior['protectedHashes'],port=port,acceptanceAppend=append,unchangedOriginalLedgerPort=original,priorRecord=str(prior_path),qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record)
for p in documents[:2]:
    d=read(ROOT/p);assert 'currentCap8NurseryPreflight'not in d;d['currentCap8NurseryPreflight']=port;d['currentR16ClosingAssembly']['cap8NurseryPreflight']=port;write(ROOT/p,d)
d=read(ROOT/documents[2]);case=next(c for c in d['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/documents[2],d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in documents[:2]:
    after=read(ROOT/p);assert after['currentOriginalRustIgnoredExecutions']==original
    assert after.pop('currentCap8NurseryPreflight')==after['currentR16ClosingAssembly'].pop('cap8NurseryPreflight')==port
    assert after==read(out/Path(p).name)
before_acceptance=read(out/Path(documents[2]).name);after_acceptance=read(ROOT/documents[2]);old_case=next(c for c in before_acceptance['cases']if c['id']=='P86-02-C2');new_case=next(c for c in after_acceptance['cases']if c['id']=='P86-02-C2')
for k,v in append.items():
    assert new_case[k]==old_case.get(k,[])+v
    if k in old_case:new_case[k]=old_case[k]
    else:new_case.pop(k)
assert before_acceptance==after_acceptance
mirrors=read(out/'mirror-inputs.json');assert len(mirrors)==27
for p in mirrors:assert(ROOT/p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes()
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
for p,h in audit['hashes'].items():assert sha(p)==h,p
assert read(ROOT/'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval']is None
assert read(ROOT/'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval']is None
verification=dict(status='PASS_RECORDED_REJECTED_PARAMETER_ONLY',mirrors=27,artifactBindings=len(hashes),protectedPaths=len(prior['protectedHashes']),formalProgress=33,originalLedgerChanged=False,productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(out/'post-write-verification.json',verification);record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=verification)))
