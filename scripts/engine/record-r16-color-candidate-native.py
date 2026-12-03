"""Record lower-memory color candidates with exact scope and unchanged formal facts."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-color-candidate-native'
CAPTURE = BASE / 'prepared-bm7ulaeu'
PRIOR = ROOT / 'artifacts/engine-functional/r16-color-compact/record-p70sc7bo'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

def ref(p):
    return dict(receipt=str(p.relative_to(ROOT)).replace('\\', '/'), receiptSha256=digest(p))

prior = read(PRIOR / 'record.json'); assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in prior['protectedHashes'].items(): assert digest(ROOT / p) == h, p
documents = prior['documents']; original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']; assert original == prior['unchangedOriginalLedgerPort']
audit=read(CAPTURE/'audit-result.json');assert audit['status']=='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'
for p,h in audit['hashes'].items():assert digest(p)==h,p
assert [o['nativeStatus']for o in audit['outcomes']]==['PASS','FAIL','PASS','FAIL']
port=dict(identity='r16-private-color-candidate-original-bodies/1',status='FULL_MORPH_PASSES_BOTH_GPUS_FLOAT16_GLOBAL_OUTPUT_NOT_ADOPTED_NODE_GOLDEN_REGRESSION',
    originalBodyAudit=ref(CAPTURE/'audit-result.json'),nativeReceipt=ref(CAPTURE/'result.json'),captureContract=ref(CAPTURE/'contract.json'),
    compiledIdentityProof=ref(CAPTURE/'test-list-identity-proof.json'),inventoryScopeCorrection=ref(CAPTURE/'inventory-scope-correction.json'),
    preservedCompileFailure=ref(BASE/'prepared-k2qi0dz7/failure-classification.json'),nodeOutputClassification=ref(CAPTURE/'node-output-stage-classification.json'),
    scopedAuditCaseCount=5,diagnosticActorCount=4,candidateOriginalBodyExecutions=4,candidateFullBodyPassCount=2,candidateFullBodyFailCount=2,diagnosticGpuContexts=28,
    originalBodyOutcomes=audit['outcomes'],compiledPlayerTestIdentities=412,compiledPlayerIgnoredIdentities=110,sourceWideLexical677NotReclassifiedAsCompiled=True,
    global112OriginalSelectedLedgerPreserved=True,selectedVariant='source16-target16',sourceColorAllocationMultiplier=2,colorTargetPayloadMultiplier=2.2,
    productAdoptionDecision='NOT_ADOPTED_GLOBAL_FLOAT16_OUTPUT_REGRESSES_NODE_GOLDEN_EQUALITY',nodeCandidateCrossAdapterDifferentPixels=0,nodeGoldenDifferentPixels=155,nodeMaximumByteDelta=1,
    completeMorphSeekOverrideRebuildAndInvalidResourcesPassedBothGpus=True,completeNodeWarmWorkValidationAndReleaseAfterGoldenCheck='NOT_REACHED',
    currentProductOriginalExecutions=0,currentProductOriginalOutcomesChanged=False,originalLedgerNativeProcessCountsChanged=False,
    productSourceChanged=False,productCorrectionAdopted=False,originalOraclesTolerancesAndBudgetsChanged=False,currentOriginalLedgerPortIdentity=original['identity'],
    nextRequiredValidation='Separate output precision/transfer changes in untextured strict node case;preserve original zero-pixel golden equality. No default global Float16 adoption.',
    publicProjectSdkAdmission=False,actualPresentedFrames='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
    scope='Full original named morph and strict node bodies compiled privately against the unadopted candidate on both GPUs. Original bodies/assertions/fixtures/golden bytes unchanged. '
        'Morph full seek/override/rebuild/invalid-resource/expression checks pass. Both strict node cases fail at original golden equality before warm/release assertions,155pixels/max1. '
        'Candidate node images identical acrossGPUs and contain noGLBtexture uploads. Output precision/transfer not separately causal-proven. '
        '677lexical/global112source counts not compiledPlayer inventory:exact product/candidate lists412tests/110ignored. Scope-correction failure before0named actors preserved. '
        'No currentproduct case promotion,SDK/host/presented-frame/StudioGPU/RSS qualification or product adoption.')
append=dict(gaps=['2026-10-10: Float16candidate now executes complete original morph and strict node bodies on both GPUs. Morph full body passes includingseek/override/rebuild/five invalid-resource guards/threeexpression oracles. '
    'Strict node rejects both GPUs at original zero-pixel golden assertion:155pixels/max1;warm/work/tamper/release afterthat assertion remainNOT_REACHED. '
    'Untextured candidate node outputs are crossGPUbyte-identical,but differfromoldgolden. GlobalFloat16output notadopted;outputprecision/transfer stage needs separate validation. '
    'Compiled currentproduct/privatecandidate inventories are identical412tests/110ignored;677lexical/global112counts notreclassified ascompiled. Initialcompiler-env/fixture failure and pre-native inventory scope failure preserved. '
    '4private candidate original-body processes excluded from unchanged native/27 ledger/formal33of48;no currentproduct/SDK/host/presentation/StudioGPU/RSS qualification.'],
    evidencePointers=['/currentColorCandidateOriginalBodies/originalBodyAudit/receipt'],diagnosticPointers=['/currentColorCandidateOriginalBodies/nodeOutputClassification/receipt','/currentColorCandidateOriginalBodies/inventoryScopeCorrection/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)); before = {}
for p in documents:
    before[p] = digest(ROOT / p); shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(PRIOR / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-color-candidate-original-body-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents, beforeDocumentHashes=before,
    protectedHashes=copy.deepcopy(prior['protectedHashes']), port=port, acceptanceAppend=append, unchangedOriginalLedgerPort=original,
    priorRecord=str(PRIOR / 'record.json'), qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record); shutil.copyfile(ROOT / 'scripts/engine/verify-r16-color-candidate-native-record.py', out / 'verify-record.py')
for p in documents[:2]:
    data = read(ROOT / p); assert 'currentColorCandidateOriginalBodies' not in data
    data['currentColorCandidateOriginalBodies'] = port; data['currentR16ClosingAssembly']['colorCandidateOriginalBodies'] = port; write(ROOT / p, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, values in append.items(): case.setdefault(key, []).extend(values)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=120)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
