"""Append bounded resolve-stage diagnostic evidence without changing any acceptance fact."""
import copy,hashlib,json,shutil,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-color-resolve-order';BASE.mkdir(exist_ok=True)
PRIOR=ROOT/'artifacts/engine-functional/r16-color-candidate-native/record-qxa52sy2'
TP=ROOT/'artifacts/engine-functional/r16-color-candidate-native/target32-ck4i00bh'
SQ=ROOT/'artifacts/engine-functional/r16-color-msaa-quantization/prepared-g060xaap'
NP=ROOT/'artifacts/engine-functional/r16-gpu-msaa-resolve-format/capture-zy7yl544'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def digest(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ref(p):return dict(receipt=str(p.relative_to(ROOT)).replace('\\','/'),receiptSha256=digest(p))
prior=read(PRIOR/'record.json');assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items():assert digest(ROOT/p)==h,p
documents=prior['documents'];original=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions'];assert original==prior['unchangedOriginalLedgerPort']
for folder,expected in [(TP,'PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'),(SQ,'PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'),(NP,'PASS_EXACT_NEUTRAL_VARIED_SAMPLE_CAPTURE_AUDIT_ONLY')]:
 audit=read(folder/'audit-result.json');assert audit['status']==expected
 for p,h in audit['hashes'].items():assert digest(p)==h,p
port=dict(identity='r16-private-color-resolve-order-diagnostic/1',status='NEUTRAL_FIXED_FUNCTION_RESOLVE_DIFFERENCE_ISOLATED_NODE_GOLDEN_FAILURES_PRESERVED',
 targetPrecisionOriginalBodyAudit=ref(TP/'audit-result.json'),sampleQuantizationOriginalBodyAudit=ref(SQ/'audit-result.json'),neutralResolveAudit=ref(NP/'audit-result.json'),
 targetPrecisionComparison=ref(TP/'node-precision-comparison.json'),quantizationPrediction=ref(SQ/'quantization-order-arithmetic.json'),originalNodeCorrespondence=ref(SQ/'node-resolve-correspondence.json'),primarySpecificationContext=ref(SQ/'resolve-spec-context.json'),
 scopedAuditCaseCount=15,newDiagnosticActorCount=10,candidateOriginalBodyExecutions=8,candidateFullBodyPassCount=4,candidateFullBodyFailCount=4,diagnosticGpuContexts=58,
 compiledPlayerTestIdentities=412,compiledPlayerIgnoredIdentities=110,neutralColorCoverageCells=1285,neutralStoredSamplesAcrossEightFormats=41120,storedSampleF32Fields=164480,
 targetPrecision16To32FirstNodeDifferentPixels=0,targetPrecision32NodeGoldenDifferentPixels=155,quantizeFinalSamplesBeforeResolveNodeGoldenDifferentPixels=176,
 nodeFailureLocation='original animation_node_residency_test.rs:68 zero-pixel golden equality',nodeWarmWorkValidationAndRelease='NOT_REACHED',
 neutralSrgbStoredSamplesIdenticalBothGpus=True,neutralSrgbResolvedDifferentCells=298,neutralResolveStageDifferenceIsolated=True,
 firstOriginalNodeDifferentPixelsReproducedByIndependentNeutralResolveTable=294,originalNodeReconstructionDifferentPixels=0,originalNativeCorrespondenceSourceEpoch='prior b32 immutable source/test epoch',actualOriginalSceneMsaaSamplesReadBack=False,
 originalNodeCauseConclusion='Strong first-case correspondence to fixed-function MSAA resolve precision. Actual original scene stored samples not directly captured;other cases/defaultcurrentwholequalification not established.',
 productAdoptionDecision='NOT_ADOPTED_BOTH_PRECISION_AND_FINAL_SAMPLE_QUANTIZATION_CANDIDATES_FAIL_ORIGINAL_STRICT_NODE_GOLDEN',
 currentProductOriginalExecutions=0,currentProductOriginalOutcomesChanged=False,originalLedgerNativeProcessCountsChanged=False,currentOriginalLedgerPortIdentity=original['identity'],
 productSourceChanged=False,productCorrectionAdopted=False,originalOraclesTolerancesAndBudgetsChanged=False,baselineHistoricalHardware='UNKNOWN',driverDefectClaim=False,
 nextRequiredValidation='Read actual original-scene stored samples or establish a compatible generic resolve path while retaining exact golden. Do not rebase golden,relax tolerance or adopt failed prototypes.',
 publicProjectSdkAdmission=False,actualPresentedFrames='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
 scope='Two precision/resolve-order candidate batches execute full unchanged original morph/node bodies on bothGPUs. Four morph bodies pass,four node bodies fail originalgolden;later nodechecks NOT_REACHED. '
 'Neutral 1285 varied-sample cases capture all stored samples and resolved outputs. sRGB samples are identical acrossGPUs while298resolvedcells differ;five continuousclear colors reproduce every294prior originalcase0pixel delta. '
 'Actual originalscene samples were not captured;correspondence does not establish baselineGPU provenance,driver defect,currentproductwholequalification or RSSroot. No productadoption/nativeledger/formalpromotion. '
 'Initial analytical prediction miss and owned inefficient histogramhelper termination are preserved as0-native-actor diagnostics;frozen original assertions/oracles/budgets remain.')
append=dict(gaps=['2026-10-10: Float target16to32 with sameprivatebinary changes0first-nodepixels,retains155goldendeltas. Finalstoredsample quantize-before-resolve candidate retains176goldendeltas onbothGPUs. '
 'Allfour complete morphbody followups PASS,butfour strictnode followups FAIL atoriginalexactgolden;warm/work/releaseafterassertion NOT_REACHED. '
 'Neutral1285variedsamplecells independently capture storedsamples+resolved outputs:bothGPUs srgbstoredsamplesidentical,298resolvedcells differ. '
 'Five neutralclearcoverage outputs reconstruct every294originalcase0 NV/Irispixel delta with0reconstructionerror,againstpriorb32 nativeepoch;actualoriginal-sceneMSAAsamples notdirectlycaptured. '
 '8privatebodyactors+2neutralactors/58GPUcontexts,15scopedevidenceauditcases excludedfromunchanged native/27/formal33of48. '
 'No goldenrebase/tolerancechange/productadoption/defaultStudioGPU/RSSqualification. Genericcompatible resolve correction remains unresolved;physicalsecondoutput DEFERRED_NOT_RUN.'],
 evidencePointers=['/currentColorResolveOrderDiagnostic/neutralResolveAudit/receipt'],diagnosticPointers=['/currentColorResolveOrderDiagnostic/originalNodeCorrespondence/receipt','/currentColorResolveOrderDiagnostic/sampleQuantizationOriginalBodyAudit/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in documents:before[p]=digest(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(PRIOR/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-color-resolve-order-diagnostic-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),
 port=port,acceptanceAppend=append,unchangedOriginalLedgerPort=original,priorRecord=str(PRIOR/'record.json'),qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-color-resolve-order-record.py',out/'verify-record.py')
for p in documents[:2]:
 data=read(ROOT/p);assert 'currentColorResolveOrderDiagnostic'not in data
 data['currentColorResolveOrderDiagnostic']=port;data['currentR16ClosingAssembly']['colorResolveOrderDiagnostic']=port;write(ROOT/p,data)
data=read(ROOT/documents[2]);case=next(c for c in data['cases']if c['id']=='P86-02-C3')
for key,values in append.items():case.setdefault(key,[]).extend(values)
write(ROOT/documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
completed=subprocess.run(['python',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=120)
(out/'verification-stdout.txt').write_text(completed.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(completed.stderr,encoding='utf8')
assert completed.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
