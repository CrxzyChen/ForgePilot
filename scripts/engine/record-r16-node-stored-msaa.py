"""Record actual native MSAA sample proof and terminal prototype failures with unchanged qualification."""
import copy,hashlib,json,shutil,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-node-stored-msaa'
PRIOR=ROOT/'artifacts/engine-functional/r16-color-resolve-order/record-x1lvu4fc'
V=BASE/'prepared-4rssk8m7'
D=ROOT/'artifacts/engine-functional/r16-node-dx12-stored-msaa/prepared-4g_bxgyi'
C=ROOT/'artifacts/engine-functional/r16-color-deterministic-resolve/prepared-qe5io2mu'
S=ROOT/'artifacts/engine-functional/r16-color-source16-native/prepared-qj2_dcjb'
A=ROOT/'artifacts/engine-functional/r16-resolve-precision-screen/analysis-8bt4nigz'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def digest(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ref(p):return dict(receipt=str(p.relative_to(ROOT)).replace('\\','/'),receiptSha256=digest(p))
prior=read(PRIOR/'record.json');assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items():assert digest(ROOT/p)==h,p
documents=prior['documents'];original=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions'];assert original==prior['unchangedOriginalLedgerPort']
for folder in [V,D,C,S]:
 a=read(folder/'audit-result.json');assert a['status']in ['PASS_ACTUAL_NATIVE_STORED_SAMPLE_OUTCOME_AUDIT_ONLY','PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY']
 for p,h in a['hashes'].items():assert digest(p)==h,p
port=dict(identity='r16-current-source-private-native-node-stored-msaa-diagnostic/1',status='ACTUAL_FIRST_NODE_NATIVE_MSAA_RESOLVE_GPU_DIFFERENCE_ISOLATED_VULKAN_DX12_SAME_NO_CORRECTION_ADOPTED',
 actualVulkanSceneAudit=ref(V/'audit-result.json'),actualDx12SceneAudit=ref(D/'audit-result.json'),deterministicResolveCandidateAudit=ref(C/'audit-result.json'),sourceOnlyHalfNativeOutputAudit=ref(S/'audit-result.json'),predeclaredAnalyticPrecisionScreen=ref(A/'result.json'),
 scopedAuditCaseCount=20,newPrivateOriginalBodyActors=10,nativeBodyPassCount=5,nativeBodyFailCount=5,diagnosticGpuContexts=61,compiledPlayerTestIdentities=412,compiledPlayerIgnoredIdentities=110,
 currentProductRustCopiesPerActualSceneProbe=293,actualStoredSceneSampleReadbacks=4,actualStoredRgbaSamples=14745600,storedSampleBytes=58982400,
 actualStoredSamplesEqualAcrossGpus=True,actualFirstNodeResolvedDifferentPixels=294,actualFirstSceneControlDifferentPixels=0,actualFirstNodeResolveStageDifferenceIsolated=True,
 actualFirstNodeNeutralResolveTablePredictionDifferentPixels=0,actualVulkanDx12StoredAndResolvedBytesEqualWithinGpu=True,
 nativeNodeOutcomesEachBackend=['FAIL','PASS'],nvidiaStrictNodeLaterWarmWorkValidationRelease='NOT_REACHED',irisThreeCaseNodeWarmWorkValidationRelease='FULL_ORIGINAL_BODY_PASSED',
 genericDeterministicMixedResolveCandidateOutcomes=['PASS','FAIL','PASS','FAIL'],genericResolveCandidateNodeGoldenDifferentPixels=155,
 nativeOutputSourceOnlyHalfCandidateOutcomes=['PASS','FAIL'],nativeSourceOnlyNvidiaSmileMean=0.0996923828125,nativeSourceOnlyIrisSmileMean=0.10103190104166666,nativeSourceOnlyIrisJawOracle='NOT_REACHED',
 predeclaredAnalyticPrecisionHypotheses=37,fullyMatchedIrisNeutralHypotheses=0,bestAnalyticIrisDifferentCells=165,actualPhysicalDriverAlgorithm='UNPROVEN',driverDefectClaim=False,
 productAdoptionDecision='NOT_ADOPTED_SWITCHING_BACKEND_DOES_NOT_RESOLVE_LEGACY_GOLDEN_GENERIC_RESOLVE_AND_SOURCE_ONLY_PROTOTYPES_RETAIN_ORIGINAL_FAILURES',
 currentProductOriginalExecutions=0,currentProductOriginalOutcomesChanged=False,originalLedgerNativeProcessCountsChanged=False,currentOriginalLedgerPortIdentity=original['identity'],
 productSourceChanged=False,productCorrectionAdopted=False,originalOraclesTolerancesAndBudgetsChanged=False,baselineOriginalDeviceProvenance='UNKNOWN',
 nextRequiredValidation='Preserve strict golden/original failure;resolve reference applicability or validate a general compatible colour path. No GPU-specific/game-specific branch,postfailure tolerance or silent baseline rewrite. Continue independent R16 memory/default-host gaps.',
 publicProjectSdkAdmission=False,actualPresentedFrames='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
 scope='Current product source copied privately adds first-capture readback and explicitly selectedDx12 onlyforAPIcomparison. Alloriginaltestbodies/golden/assertions/budgets unchanged. '
 'VulkanandDx12 each read bothGPUsactualfirst-scenesamples:3,686,400RGBA samples eachGPU are equal,while294resolvedpixelsdiffer. Instrumented controlpixels unchanged;independentneutral table reconstructsactualoutputs exactly. '
 'VulkanandDx12 outputs/storedsamples are identicalwithineachGPU,switchingAPI doesnotfix strictNVgolden. Exactphysicalarithmetic/driverdefect/baselinehardware notproven. '
 'Genericuniform-identity/fixedlinear candidate passesfullmorphboth butfailsnodeboth155pixels. Source-onlyhalf+nativeoutput passesNVmorphbutfailsIrissmile.10103190104166666>.1 beforejaworacle. '
 '37predeclaredanalyticprecisionvariantsallretainneutralIrisdifferences;no inferredmodelclaimedactualdriverimplementation. '
 '10privateoriginal-bodyprocesses/61GPUcontexts excludedfromnative/27/formal33;no productadoption/currentdefaultbinary/SDK/host/GPUperformance/RSSqualification.')
append=dict(gaps=['2026-10-10: Current-source private native first-node MSAAsamples captured onbothGPUsunderVulkanandDx12. Eachcapture14,745,600bytes/3,686,400RGBA samples. '
 'Storedsamplebytes identicalacrossGPUs,butresolvedcase0 differs294pixels/max1;instrumentedcontrols0differences,andneutralresolve predictions0differences onactualscene. '
 'VulkanandDx12 stored/resolvedbytes identicalwithineachGPU;switchingbackend doesnotfixNVgolden. EachAPI NVfullnodeFAIL/Irissameoriginal3casefullnodePASS;NVlaterchecks NOT_REACHED. '
 'Deterministicuniform-identity/fixedlinear candidate fullmorphbothPASS/nodesbothFAIL155pixels. Nativeoutput/CPUhalfsources NVfullmorphPASS(.0996923828125smile),IrisFAIL(.10103190104166666>.1)beforejaw. '
 'All37predeclaredanalyticaldriverprecisionhypotheses retainneutral mismatches;actualdriveralgorithm/universalreference applicability remain unresolved. '
 '20supportauditcases/10privatebodyactors/61GPUcontexts,no productcorrection orbaseline/tolerance/budgetrewrite. Originalnative/27 ledger/33of48/secondoutput DEFERRED_NOT_RUN/defaultStudioGPU/RSSgaps unchanged.'],
 evidencePointers=['/currentNodeStoredMsaaDiagnostic/actualVulkanSceneAudit/receipt'],diagnosticPointers=['/currentNodeStoredMsaaDiagnostic/actualDx12SceneAudit/receipt','/currentNodeStoredMsaaDiagnostic/sourceOnlyHalfNativeOutputAudit/receipt','/currentNodeStoredMsaaDiagnostic/predeclaredAnalyticPrecisionScreen/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in documents:before[p]=digest(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(PRIOR/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-actual-native-node-stored-msaa-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),
 port=port,acceptanceAppend=append,unchangedOriginalLedgerPort=original,priorRecord=str(PRIOR/'record.json'),qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-node-stored-msaa-record.py',out/'verify-record.py')
for p in documents[:2]:
 data=read(ROOT/p);assert 'currentNodeStoredMsaaDiagnostic'not in data
 data['currentNodeStoredMsaaDiagnostic']=port;data['currentR16ClosingAssembly']['nodeStoredMsaaDiagnostic']=port;write(ROOT/p,data)
data=read(ROOT/documents[2]);case=next(c for c in data['cases']if c['id']=='P86-02-C3')
for key,values in append.items():case.setdefault(key,[]).extend(values)
write(ROOT/documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
completed=subprocess.run(['python',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=120)
(out/'verification-stdout.txt').write_text(completed.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(completed.stderr,encoding='utf8')
assert completed.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
