"""Record one adopted source optimization without promoting memory qualification."""
import copy,hashlib,json,shutil,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-ui-json-owner/branded-gtlk332g'
PRIOR=ROOT/'artifacts/engine-functional/r16-node-stored-msaa/record-l6ycc2oq'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ref(p):return dict(receipt=str(p.relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))
prior=read(PRIOR/'record.json');assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
audit=read(BASE/'audit-result-final.json');assert audit['status']=='PASS_PRODUCT_SOURCE_ADOPTED_FUNCTIONAL_AND_MICRO_ALLOCATION_ONLY'
for p,h in audit['hashes'].items():assert sha(p)==h,p
adoption=read(BASE/'adoption.json');assert adoption['status']=='APPLIED_AND_CURRENT_PRODUCT_REGRESSIONS_VERIFIED'
documents=prior['documents'];original=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions'];assert original==prior['unchangedOriginalLedgerPort']
port=dict(identity='r16-native-ui-json-admission-adoption/1',status='ADOPTED_SOURCE_OPTIMIZATION_FUNCTIONAL_REGRESSIONS_PASS_LONG_RSS_NOT_RUN',adoption=ref(BASE/'adoption.json'),audit=ref(BASE/'audit-result-final.json'),microAllocationGate=ref(ROOT/'artifacts/engine-functional/R16/ui-json-owner/run-jrsd15/result.json'),nativeCandidateOriginalBodies=ref(ROOT/'artifacts/engine-functional/R16/ui-json-brand-native/run-xg4oN6/result.json'),actualCandidateWorkbench=ref(ROOT/'artifacts/engine-functional/R16/ui-json-workbench/run-WaEVsY/result.json'),
 productSourceChanged=True,productCorrectionAdopted=True,productSources=[dict(path=str(Path(r['path']).relative_to(ROOT)).replace('\\','/'),beforeSha256=r['beforeSha256'],sha256=r['afterSha256'])for r in adoption['changes']],
 mechanism='Exact native request/requestDecoded identities route fresh parser-owned JSON through a weak object brand. Existing validator admits exact field count and own names without transient descriptor objects only for those fresh data graphs. All value/geometry/text/capacity/source/token/sequence/order/focus/resource/delivery checks and detached frozen output copies remain. External overridden request/decoder graphs use the original strict descriptor path; getters never run. No strong payload cache or SDK/protocol change.',
 scope='Only shared UI2 value validator and runtime UI2 host changed; ordinary Player binaries/Rust/oracles/budgets/SDK selection unchanged. Removed unused private byte microprobe export; internal names/lint comments only relative to tested candidate. Actual two candidate modules verified in full Studio main source maps before private Workbench launch.',
 independentAllocationProcesses=6,measuredFreshJsonPublications=108000,semanticFullValueComparisons=600,malformedJsonCases=36,baselineMedianSampleBytes=audit['baselineMedianSampleBytes'],candidateMedianSampleBytes=audit['candidateMedianSampleBytes'],sampledAllocationReductionPercent=audit['sampledAllocationReductionPercent'],
 currentProductOriginalAndOverrideCases=16,privateOriginalAndOverrideCases=16,currentRepositoryTypecheck='PASS',targetedProductLint='PASS',actualWorkbenchCycles=3,actualDistinctFrames=360,actualCommittedTicks=audit['committedTicks'],actualAudioPairs=96,actualOsProcessBoundaries=7,actualStaticPixelPairs=3,
 preservedEarlierParentFailures=['artifacts/engine-functional/R16/ui-json-owner/run-o0iZJm/result.json','artifacts/engine-functional/R16/ui-json-brand-native/run-bQZm5l/result.json'],misloadedWorkbenchControl='artifacts/engine-functional/R16/ui-json-workbench/run-mPxhQ0/result.json',misloadedControlExcludedFromCandidateProof=True,
 currentProductOriginalIgnoredExecutions=0,originalSelectedRustLedgerChanged=False,currentOriginalLedgerPortIdentity=original['identity'],originalOraclesTolerancesAndBudgetsChanged=False,StudioMemoryLeakRootCause='UNRESOLVED',wholeStudioAllocationReduction='NOT_MEASURED',longRssQualification='NOT_RUN',fullR16Qualification='NOT_RUN',qualification='NOT_RUN',formalAdmission=False,
 nextRequiredValidation='Current product ordinary Workbench source optimization is implemented and functionally tested. Measure its actual allocation effect with source-bound paired product runs before another fixed9+30 memory qualification; cumulative micro allocations cannot establish RSS/leak causality. Continue independent default Studio GPU and R16 closing gaps; keep pending R17 and exact-fit approvals separate.')
assert port['malformedJsonCases']==read(ROOT/'artifacts/engine-functional/R16/ui-json-owner/run-jrsd15/result.json')['cases'][0]['details']['malformedJson']
append=dict(gaps=['2026-10-11: Adopted generic UI2 fresh-JSON ownership admission avoids transient descriptor allocations while retaining all values/source/identity/capacity/transition checks, detached frozen copies and strict external override admission. '
 'Six independent Node processes/108000 fresh publications: cumulative sampled allocation median146512920->45634456bytes(-68.8529476%). This is micro allocation, not whole Studio/RSS/root-cause evidence. '
 'Private original+override16cases and adopted current product16cases PASS. Actual source-bound full Studio candidate3originalcycles/360distinctframes/2283ticks/96audioPairs/7OSboundaries/3exactstaticpairs PASS; both main modules source-map-verified before launch. '
 'Full repositoryTS and two product-file lint PASS. Earlier preflight/semantic-fixture/oldCargo/SDK-path/auditor failures and misloaded green control remain; control excluded from candidate proof. '
 'Only TS validator/host changed; native/27 ledger112selected/109PASS/3FAIL/37current, original closing failures and formal33of48 unchanged. Long9+30Rss/wholeStudio allocation/peak/steady16MiB qualification NOT_RUN; memory leak root cause UNRESOLVED.'],evidencePointers=['/currentNativeUiJsonAdmission/audit/receipt'],diagnosticPointers=['/currentNativeUiJsonAdmission/adoption/receipt','/currentNativeUiJsonAdmission/actualCandidateWorkbench/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in documents:before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(PRIOR/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-ui-json-admission-adoption-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,unchangedOriginalLedgerPort=original,priorRecord=str(PRIOR/'record.json'),qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-ui-json-admission-record.py',out/'verify-record.py')
for p in documents[:2]:
 data=read(ROOT/p);assert 'currentNativeUiJsonAdmission'not in data;data['currentNativeUiJsonAdmission']=port;data['currentR16ClosingAssembly']['nativeUiJsonAdmission']=port;write(ROOT/p,data)
data=read(ROOT/documents[2]);case=next(c for c in data['cases']if c['id']=='P86-02-C2')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
r=subprocess.run(['python',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=120)
(out/'verification-stdout.txt').write_text(r.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(r.stderr,encoding='utf8');assert r.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
