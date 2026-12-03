"""Append one precise natural counter diagnostic without changing qualification or dependencies."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
PRIOR = ROOT / 'artifacts/engine-functional/r16-current-player-default-suite/prepared-hn38izm3/record-j11wevy3/record.json'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))


def ref(p):
    return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\', '/'), receiptSha256=sha(p))


spec, audit, prior = read(BASE / 'contract.json'), read(BASE / 'audit-result.json'), read(PRIOR)
assert audit['status'] == 'PASS_INDEPENDENT_NATURAL_RENDERER_BOUNDARIES_ONLY'
assert len(audit['cases']) == 6 and all(c['status'] == 'PASS' for c in audit['cases'])
assert len(audit['controls']) == 9 and all(c['status'] == 'REJECTED' for c in audit['controls'])
assert (audit['cycles'], audit['frames'], audit['audioPairs'], audit['processBoundaries'], audit['recomputedSeries']) == (39, 4680, 1248, 79, 48)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in audit['hashes'].items():
    assert sha(p) == h, p
approval_path = ROOT / 'artifacts/engine-functional/r17-independent-construction-approval/approved-ejn4ki4e/approval.json'
approval = read(approval_path)
proposal_key = 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json'
proposal = read(ROOT / proposal_key)
assert approval['status'] == 'AUTHORIZED_BY_DIRECT_USER_REPLY'
assert proposal['status'] == 'APPROVED_INDEPENDENT_CONSTRUCTION_ONLY'
assert proposal['ownerApproval']['receiptSha256'] == sha(approval_path)
assert approval['proposalBeforeSha256'] == prior['protectedHashes'][proposal_key]
assert not any('R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json' in p for p in spec['hashes'])
protected = copy.deepcopy(prior['protectedHashes'])
protected[proposal_key] = sha(ROOT / proposal_key)
authorized_changes = [dict(path=proposal_key, beforeSha256=approval['proposalBeforeSha256'], afterSha256=protected[proposal_key], authorization=ref(approval_path))]
for p, h in protected.items():
    assert sha(ROOT / p) == h, p
docs = prior['documents']
original = read(ROOT / docs[0])['currentOriginalRustIgnoredExecutions']
assert original == prior['unchangedOriginalLedgerPort']
counter_summary = []
for g in audit['measuredByFinalDpi']:
    m = g['metrics']
    counter_summary.append(dict(finalDpi=g['finalDpi'], rendererRssGrowthMiB=m['rendererRss']['lastMinusFirstThreeMedian'] / 1048576,
        rendererPrivateGrowthMiB=m['rendererPrivate']['lastMinusFirstThreeMedian'] / 1048576,
        naturalHeapGrowthMiB={k:m['rendererHeap_' + k]['lastMinusFirstThreeMedian'] / 1048576 for k in ['usedSize', 'totalSize', 'embedderHeapUsedSize', 'backingStorageSize']},
        domCounterChanges={k:dict(firstThreeMedian=m['rendererDom_' + k]['firstThreeMedian'], lastThreeMedian=m['rendererDom_' + k]['lastThreeMedian'], difference=m['rendererDom_' + k]['lastMinusFirstThreeMedian']) for k in ['documents', 'nodes', 'jsEventListeners']}))
port = dict(identity=spec['identity'], status=audit['status'], contract=ref(BASE / 'contract.json'), collection=ref(BASE / 'result.json'),
    analysis=ref(BASE / 'analysis.json'), audit=ref(BASE / 'audit-result.json'), actualWorkbenchParents=1,
    startupMode='cap4 diagnostic only; flag removed before Renderer initialization', fixedWarmCycles=9, fixedMeasuredCycles=30,
    completeCycles=39, distinctComposedFrames=4680, committedTicks=audit['ticks'], audioStartStopPairs=1248, originalOsBoundaries=79,
    newMetric='Natural Runtime.getHeapUsage and Memory.getDOMCounters after every original OS close sample and Main space sample',
    fixedWindowCounterSummary=counter_summary, separatelyReportedCounterSeries=48, sourceAndArtifactBindings=len(audit['hashes']),
    independentAuditCases=6, rejectedCorruptions=9, actorRetries=0, staticOriginalPixelPairs=3,
    forcedGc=False, heapProfiler=False, heapSnapshots=False, allNativeAllocationsMeasured=False,
    separateR17ConstructionApproval=ref(approval_path), measurementInputsChangedByApproval=False,
    nativeOriginalTestsExecuted=0, originalSelectedRustLedgerChanged=False, originalOraclesTolerancesAndBudgetsChanged=False,
    productSourceChanged=False, productConfigurationAdopted=False, StudioMemoryLeakRootCause='UNRESOLVED',
    causalComparisonWithPriorPair=False, qualification='NOT_RUN', formalAdmission=False, scope=audit['limitations'])
note = ('2026-10-11: One new current-source cap4 Workbench diagnostic preserves all39originalcycles/4680changingframes/1248voicepairs/79OSboundaries and alloriginalretirements. '
    'Its new counter reads follow originalOS and Mainspace reads: precise natural Renderer V8used/total,embedder/backingstorage andDOMdocuments/nodes/listeners;no Renderer resource wrapper,strongretainer,forcedGC,snapshot,profile,pressure ortrim isadded. '
    'Allfixed9warm+30measured records retained. Six independent auditcases/ninefalse-attributioncontrols and48fixedseries recomputationsPASS;threeoriginalstaticRGBA pairsmatch. '
    'Per-final-DPI last3-minus-first3 median summary='+json.dumps(counter_summary, separators=(',', ':'))+'. '
    'Natural heap may include unreachable objects and these counters do not enumerate all nativeallocations or retainingpaths. This is oneinstrumentedactor,not acausalpair or performancequalification;overlappingcountersarenotsubtractedforattribution. '
    'Productsources/configuration,originalcases/budgets,formal33/48,R16 3/6,native112/109/3/37/140,originalfourclosingFAIL andphysicaloutputdeferral unchanged;leakrootcauseUNRESOLVED. '
    'During this actor the owner directly approved independent R17 construction. That separately authorized proposal-state change is bound explicitly,not a measurement-input or formal-dependency change;the exact-fit test proposal remains pending.')
append = dict(gaps=[note], evidencePointers=['/currentRendererNaturalBoundaries/audit/receipt'], diagnosticPointers=['/currentRendererNaturalBoundaries/analysis/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
before = {}
for p in docs:
    before[p] = sha(ROOT / p)
    shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(PRIOR.parent / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-current-renderer-natural-boundary-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=docs,
    beforeDocumentHashes=before, protectedHashes=protected, authorizedProtectedHashChanges=authorized_changes, port=port, acceptanceAppend=append,
    unchangedOriginalLedgerPort=original, priorRecord=str(PRIOR), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
for p in docs[:2]:
    d = read(ROOT / p)
    assert 'currentRendererNaturalBoundaries' not in d
    d['currentRendererNaturalBoundaries'] = port
    d['currentR16ClosingAssembly']['rendererNaturalBoundaries'] = port
    write(ROOT / p, d)
d = read(ROOT / docs[2])
case = next(c for c in d['cases'] if c['id'] == 'P86-02-C2')
for k, v in append.items():
    case.setdefault(k, []).extend(v)
write(ROOT / docs[2], d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in docs[:2]:
    d = read(ROOT / p)
    assert d['currentOriginalRustIgnoredExecutions'] == d['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert d.pop('currentRendererNaturalBoundaries') == d['currentR16ClosingAssembly'].pop('rendererNaturalBoundaries') == port
    assert d == read(out / Path(p).name), p
old, new = read(out / Path(docs[2]).name), read(ROOT / docs[2])
oc = next(c for c in old['cases'] if c['id'] == 'P86-02-C2')
nc = next(c for c in new['cases'] if c['id'] == 'P86-02-C2')
for k, v in append.items():
    assert nc[k] == oc.get(k, []) + v
    if k in oc:
        nc[k] = copy.deepcopy(oc[k])
    else:
        nc.pop(k)
assert old == new
mirrors = read(out / 'mirror-inputs.json')
assert len(mirrors) == 27
for p in mirrors:
    assert (ROOT / p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, h in protected.items():
    assert sha(ROOT / p) == h, p
for p, h in audit['hashes'].items():
    assert sha(p) == h, p
for v in port.values():
    if isinstance(v, dict) and 'receipt' in v:
        assert sha(ROOT / v['receipt']) == v['receiptSha256']
assert original['identity'] == 'r16-current-original-rust-ignored-executions/27'
assert (original['selectedOriginalIgnoredIdentityCount'], original['passedOriginalIgnoredIdentityCount'], len(original['failedOriginalIgnoredIdentities']), original['currentByteBoundOriginalIgnoredIdentityCount'], original['scopedNativeTestProcesses']) == (112, 109, 3, 37, 140)
assert original['physicalSecondOutput'] == 'DEFERRED_NOT_RUN'
assert read(ROOT / proposal_key)['ownerApproval']['receiptSha256'] == sha(approval_path)
assert read(ROOT / 'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval'] is None
verification = dict(status='PASS_RECORDED_PRECISE_NATURAL_BOUNDARIES_ONLY', mirrors=27, sourceAndArtifactBindings=len(audit['hashes']), protectedPaths=len(protected), authorizedChangedProtectedPaths=1,
    completeCycles=39, frames=4680, audioPairs=1248, series=48, formalProgress=33, originalIgnoredLedgerChanged=False, productChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'post-write-verification.json', verification)
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=verification)))
