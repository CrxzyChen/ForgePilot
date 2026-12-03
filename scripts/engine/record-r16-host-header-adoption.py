"""Record exact header adoption and scoped checks without formal promotion."""
import copy, hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
CURRENT = Path(sys.argv[2]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))

def ref(p):
    return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\', '/'), receiptSha256=sha(p))

spec = read(BASE / 'contract.json')
intent = read(BASE / 'adoption-intent.json')
private = read(BASE / 'audit-v2-result.json')
current = read(CURRENT / 'current/result.json')
typing = read(BASE / 'candidate-typecheck.json')
lint = read(BASE / 'post-adoption-lint.json')
currency = read(CURRENT / 'source-currency-review.json')
assert private['status'] == 'PASS_PRIVATE_HEADER_CANDIDATE_ONLY'
assert len(private['cases']) == 6 and all(c['status'] == 'PASS' for c in private['cases'])
assert current['status'] == 'PASS' and len(current['cases']) == 4 and all(c['status'] == 'PASS' for c in current['cases'])
assert current['productChanged'] is True
assert current['projectVersion'] == 'game-project/10' and current['installedGameSdk'] == '2.0.0-preview.10'
counts = next(c['details'] for c in current['cases'] if c['id'] == 'fixed5000-snapshot-pairs-deep-clone-count')
assert counts['pairs'] == 5000 and counts['deepCloneCalls'] == 0
assert current['productSha256'] == current['hostSha256'] == intent['afterSha256'] == sha(spec['source'])
assert typing['status'] == lint['status'] == 'PASS' and not typing['diagnostics'] and lint['exitCode'] == 0
assert typing['mappedCandidateSha256'] == lint['sourceSha256'] == intent['afterSha256']
assert sha(BASE / 'before.ts') == spec['beforeSha256'] == intent['beforeSha256']
assert Path(spec['source']).read_bytes() == (BASE / 'candidate-product.ts').read_bytes()
assert currency['status'] == 'ONE_EXACT_SOURCE_ADOPTED_ALL_OTHER_BOUND_INPUTS_UNCHANGED'
assert len(currency['changedSources']) == 1
hashes = read(CURRENT / 'bindings.json')
for p, h in hashes.items():
    assert sha(p) == h, p
for p, h in private['hashes'].items():
    actual = sha(p)
    if actual != h:
        assert Path(p).resolve() == Path(spec['source']).resolve()
        assert h == spec['beforeSha256'] and actual == intent['afterSha256']
prior_path = Path(spec['priorRecord'])
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in prior['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
for p in [CURRENT / 'bindings.json', CURRENT / 'current/result.json', CURRENT / 'current/execution-start.json',
          BASE / 'post-adoption-lint.json', Path(__file__)]:
    hashes[str(p)] = sha(p)
audit = dict(identity='r16-current-host-header-adoption-audit/1',
             status='PASS_SCOPED_PRODUCT_ADOPTION_ONLY',
             cases=[dict(id=k, status='PASS') for k in [
                 'private-six-case-audit-and-eight-actual-host-semantic-cases-preserved',
                 'one-exact-product-source-and-current-canonical-host-four-case-execution',
                 'candidate736-transitive-TypeScript-and-adopted-product-lint',
                 'three-original-full-Workbench-cycles-current-by-exact-source-mapping',
                 'all-other-current-bindings-and-protected-original-criteria-oracles-budgets']],
             hashes=hashes, changedProductSources=[spec['source']],
             beforeSha256=spec['beforeSha256'], afterSha256=intent['afterSha256'],
             qualification='NOT_RUN', memoryLeakRootCause='UNRESOLVED', formalAdmission=False)
assert not (BASE / 'adoption-audit.json').exists()
write(BASE / 'adoption-audit.json', audit)
completion = dict(status='APPLIED_AND_CURRENT_PRODUCT_REGRESSIONS_VERIFIED',
                  source=spec['source'], beforeSha256=spec['beforeSha256'], afterSha256=intent['afterSha256'],
                  changedProductSources=[spec['source']], audit=ref(BASE / 'adoption-audit.json'),
                  publicIdentityGetterUnchanged=True, runtimeSdkOrBudgetsChanged=False,
                  qualification='NOT_RUN', memoryLeakRootCause='UNRESOLVED', formalAdmission=False)
assert not (BASE / 'adoption-completion.json').exists()
write(BASE / 'adoption-completion.json', completion)
documents = prior['documents']
original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert original == prior['unchangedOriginalLedgerPort']
port = dict(identity='r16-native-snapshot-header-adoption/1', status=completion['status'],
            contract=ref(BASE / 'contract.json'), privateAudit=ref(BASE / 'audit-v2-result.json'),
            audit=ref(BASE / 'adoption-audit.json'), adoption=ref(BASE / 'adoption-completion.json'),
            currentHostContract=ref(CURRENT / 'contract.json'), currentHostExecution=ref(CURRENT / 'current/result.json'),
            sourceCurrencyReview=ref(CURRENT / 'source-currency-review.json'),
            candidateTypecheck=ref(BASE / 'candidate-typecheck.json'), postAdoptionLint=ref(BASE / 'post-adoption-lint.json'),
            privateWorkbench=ref(BASE / 'workbench-v2/collection-receipt.json'),
            source='studio/runtime-host/native-session-host.ts', beforeSha256=spec['beforeSha256'], afterSha256=intent['afterSha256'],
            productSourceChanged=True, changedProductSources=1, publicIdentityGetterUnchanged=True,
            behavior='Render/audio envelopes copy only three validated primitive identity fields before payload access. Public identity reads retain their complete detached copy. Ordered ticks, frozen payload reuse, checkpoint/restore, failure and close handling remain unchanged.',
            ownership='Ephemeral three-scalar header per call; no retained cache or per-game branch. Worker presentation has empty components; this removes fixed small-observation copying, not a full-world copy or identified leak.',
            snapshotPairsPerArm=5000, baselineDeepCloneCalls=10000, candidateDeepCloneCalls=0, currentProductDeepCloneCalls=0,
            privateHostSemanticCases=8, currentCanonicalProductHostCases=4, privateAuditCases=6, postAdoptionAuditCases=5,
            actualWorkbenchCycles=3, distinctFrames=360, committedTicks=2269, audioPairs=96, processBoundaries=7,
            mainBuildModules=705, exactChangedMainBuildModules=1, withinParentStaticRowPairs=3, crossCurrentParentStaticRowPairs=3,
            typecheckTransitiveSources=736, sourceReuse='Exact candidate bytes adopted; other704main modules and all other bound sources, runtime/tool versions and fixtures unchanged. Reuse covers the recorded functional cycles only.',
            earlierWholeStudioMeasurements='PRIOR_SOURCE_EPOCH_NOT_AUTOMATIC_CURRENT_ADMISSION',
            limits='Not three-repetition cumulative allocation, retained heap/RSS, whole CPU/GPU/input performance, full visual parity or formal R16 acceptance. Descriptive micro timing is not a whole-Studio improvement percentage.',
            originalSelectedRustLedgerChanged=False, nativeRustSourceCurrency='UNAFFECTED', originalOraclesTolerancesAndBudgetsChanged=False,
            fullRssQualification='NOT_RUN', fullR16Qualification='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
text = ('2026-10-11: Adopted exact NativeSessionHost scalar snapshot header after6case private audit and ordinary fullWorkbench3cycles/360frames/2269ticks/96audio pairs/7process boundaries. '
        '5000snapshot pairs in baseline/candidate/current canonical product expose10000/0/0deep-clone calls;8private and4current host cases preserve public detached identity,immutable prior snapshots,16ordered ticks,checkpoint/restore and terminal retirement. '
        'Candidate736transitive TypeScript and current targeted product lint pass. All705main source-map modules bound:exactly one candidate module now equals product;other704and all other bound inputs unchanged. '
        'Scope is fixed small-observation overhead with emptycomponents,not whole-world copying. Earlier complete Studio memory/allocation parents are prior source epochs;none auto-promoted after adoption. '
        'No leak root cause,whole allocation materiality,RSS/performance qualification or formal admission claimed. Formal33/48,native112/109/3/37,original4closingFAIL,steady16MiB,physical second-output deferral and pending approvals unchanged.')
append = dict(gaps=[text], evidencePointers=['/currentNativeSnapshotHeader/audit/receipt'],
              diagnosticPointers=['/currentNativeSnapshotHeader/sourceCurrencyReview/receipt', '/currentNativeSnapshotHeader/currentHostExecution/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
before = {}
for p in documents:
    before[p] = sha(ROOT / p)
    shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(prior_path.parent / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-host-header-adoption-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION',
              documents=documents, beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']),
              port=port, acceptanceAppend=append, unchangedOriginalLedgerPort=original,
              priorRecord=str(prior_path), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
for p in documents[:2]:
    d = read(ROOT / p)
    assert 'currentNativeSnapshotHeader' not in d
    d['currentNativeSnapshotHeader'] = port
    d['currentR16ClosingAssembly']['nativeSnapshotHeader'] = port
    write(ROOT / p, d)
d = read(ROOT / documents[2])
case = next(c for c in d['cases'] if c['id'] == 'P86-02-C2')
for k, v in append.items():
    case.setdefault(k, []).extend(v)
write(ROOT / documents[2], d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents[:2]:
    after = read(ROOT / p)
    assert after['currentOriginalRustIgnoredExecutions'] == after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert after.pop('currentNativeSnapshotHeader') == after['currentR16ClosingAssembly'].pop('nativeSnapshotHeader') == port
    assert after == read(out / Path(p).name), p
old, new = read(out / Path(documents[2]).name), read(ROOT / documents[2])
old_case = next(c for c in old['cases'] if c['id'] == 'P86-02-C2')
new_case = next(c for c in new['cases'] if c['id'] == 'P86-02-C2')
for k, v in append.items():
    assert new_case[k] == old_case.get(k, []) + v
    if k in old_case:
        new_case[k] = copy.deepcopy(old_case[k])
    else:
        new_case.pop(k)
assert old == new
mirrors = read(out / 'mirror-inputs.json')
assert len(mirrors) == 27
for p in mirrors:
    assert (ROOT / p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, h in prior['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
for p, h in audit['hashes'].items():
    assert sha(p) == h, p
for value in port.values():
    if isinstance(value, dict) and 'receipt' in value:
        assert sha(ROOT / value['receipt']) == value['receiptSha256']
assert original['identity'] == 'r16-current-original-rust-ignored-executions/27'
assert original['selectedOriginalIgnoredIdentityCount'] == 112 and original['passedOriginalIgnoredIdentityCount'] == 109 and len(original['failedOriginalIgnoredIdentities']) == 3
assert original['currentByteBoundOriginalIgnoredIdentityCount'] == 37 and original['priorSourceEpochOriginalIgnoredIdentityCount'] == 75
assert original['physicalSecondOutput'] == 'DEFERRED_NOT_RUN' and original['formalAdmission'] is False
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
assert read(ROOT / 'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval'] is None
verification = dict(status='PASS_RECORDED_SCOPED_PRODUCT_HEADER_ADOPTION_ONLY', mirrors=27,
                    currentArtifactBindings=len(hashes), protectedPaths=len(prior['protectedHashes']),
                    productSourcesChanged=1, currentProductHostCases=4, formalProgress=33,
                    originalLedgerChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'post-write-verification.json', verification)
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=verification)))
