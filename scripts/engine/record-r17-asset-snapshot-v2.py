"""Record the asset snapshot migration and preserve explicit legacy comparisons."""
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = {}
def absolute(p): return ROOT/Path(p)
def read(p): return json.loads(absolute(p).read_text(encoding='utf8'))
def sha(p):
    path = absolute(p).resolve()
    if path not in CACHE:
        with path.open('rb') as stream: CACHE[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return CACHE[path]
def ref(p): return dict(path=str(absolute(p)), sha256=sha(p))
def verify(hashes):
    for p,h in hashes.items(): assert sha(p) == h, p
def gate(p, statuses):
    value = read(p)
    assert [c['status'] for c in value['cases']] == statuses
    assert value['changedInputs'] == value['skips'] == []
    verify({**value['hashes'], **value.get('artifactHashes', {})})
    return value

parent=ROOT/'artifacts/engine-functional/r17-asset-snapshot-record'
parent.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='record-',dir=parent))
selected={
    'largeAssetJourney': ('artifacts/engine-functional/R17/P88-01-large-asset-small-edit/run-NRv3X9/result.json',4),
    'assetControls': ('artifacts/engine-functional/R17/P88-01-asset-snapshot-v2/run-4FUdiB/result.json',11),
    'originalSourceOnly': ('artifacts/engine-functional/R17/P88-01-source-snapshot/run-cARu5D/result.json',7),
    'legacyOwnedRecovery': ('artifacts/engine-functional/R17/P88-01-source-legacy-recovery/run-TkO3fO/result.json',1),
}
receipts={}
for name,(p,n) in selected.items():
    value=gate(p,['PASS']*n)
    assert value['status']=='PASS' and value['failures']==[]
    receipts[name]={**ref(p),'cases':n,'scope':value['scope']}
verification_path='artifacts/engine-functional/r17-asset-snapshot-verification/run-690uwh/result.json'
verification=read(verification_path)
assert verification['status']=='PASS' and verification['diagnostics']==verification['lintExitCode']==0
verify({**verification['hashes'],**verification['artifactHashes']})
guard_path='artifacts/r10-architecture/P68-01/run-yB890L/result.json'
guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4 and all(c['status']=='PASS' for c in guard['cases'])
verify({**guard['hashes'],**guard.get('artifactHashes',{})})

baseline_path='artifacts/engine-functional/R17/P88-01-large-asset-small-edit/run-OFOu2F/result.json'
baseline=read(baseline_path)
assert [c['status'] for c in baseline['cases']]==['PASS','FAIL','FAIL','FAIL']
assert baseline['status']=='FAIL' and baseline['scope']=='BASELINE'
for p,snapshot in baseline['sourceSnapshots'].items(): assert sha(Path(baseline_path).parent/snapshot)==baseline['hashes'][p],p
verify(baseline['artifactHashes'])

old_path='artifacts/engine-functional/R17/P88-01-changeset-source/run-sw1tuH/result.json'
old=gate(old_path,['FAIL','PASS','FAIL','PASS','PASS'])
inverse_path='artifacts/engine-functional/R17/P88-01-source-inverse-flag/run-NUxpEv/result.json'
gate(inverse_path,['FAIL'])
preactor_path=Path(next(p for p in old['hashes'] if p.endswith('preactor.json')))
preactor=read(preactor_path)
comparisons=[]
for case in ['initial-source-over-32-mib','candidate-source-over-32-mib']:
    project=preactor_path.parent/case
    total=next(p['sourceBytes'] for p in preactor['projects'] if p['id']==case)
    catalog=read(project/'assets/native-resources.json')
    asset_paths={r['projectPath'] for r in catalog['resources']}
    asset_bytes=sum((project/p).stat().st_size for p in asset_paths)
    source_bytes=total-asset_bytes
    assert asset_bytes>0 and source_bytes+1<=33554432
    comparisons.append(dict(case=case,oldTotalBytes=total,declaredAssetBytes=asset_bytes,newSourceBytes=source_bytes,
                            originalResult='FAIL',interpretation='Old total-project threshold is intentionally not the v2 source threshold. Original assertion and FAIL are retained. New initial/candidate/inverse source-only overrun cases enforce the full 32 MiB source ceiling.'))
protected=read('artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json')['protectedHashes']
verify(protected)
record=dict(identity='r17-asset-source-snapshot-record/2',status='SCOPED_LARGE_ASSET_AUTHORING_AND_SAFETY_VERIFIED',
            contract=ref('docs/design/R17-ASSET-SNAPSHOT-CONTRACT-v2.json'),profile=ref('docs/testing/R17-LARGE-ASSET-SMALL-EDIT-PROFILE-v2.json'),
            baseline=ref(baseline_path),receipts=receipts,typeLint=ref(verification_path),dependencyGuard=ref(guard_path),
            legacyTotalBudgetComparison=ref(old_path),legacyInverseTotalBudgetComparison=ref(inverse_path),comparisons=comparisons,
            preservedObserverFailure=ref('artifacts/engine-functional/R17/P88-01-asset-snapshot-v2/run-l0QFBM/result.json'),
            observerCorrection='Growth injection originally reopened the file through its own patched open and counted the wrong descriptor; use the original open plus ftruncate. FileHandle.close is an own method, so verify actual EBADF after cancellation rather than a prototype spy. Original failures remain; actual growth, cancellation and retirement expectations unchanged.',
            productSources={p:sha(p) for p in ['studio/workspace/changesets/source-snapshot.ts','studio/workspace/changesets/asset-source-snapshot.ts','studio/workspace/changesets/index.ts']},
            coverage='Valid 41952063-byte PNG admitted by current compiler/decoder; direct/shared preview and actual MCP approve/apply/addressed rollback preserve asset bytes. Streamed private copies, complete identity, conflict rejection, cancellation, actual growth and selected/source capacity checked. v1 source-only API and real 17-file legacy recovery retained.',
            limitations=['Old total-budget assertions remain FAIL, explicitly mapped to the versioned metric change; they are not relabeled PASS.', '32 MiB source and selected-byte limits, 64 MiB per asset, 256 MiB aggregate assets, 4096 files and traversal limits remain.', 'Working-memory/latency qualification, full MCP-envelope capacity, pagination and broader atomic transaction profiles remain NOT_RUN or unimplemented. No renderer or SDK expansion.'],
            next=['Measure current source/bundled authoring parity and costs only where this snapshot change affects prior evidence.', 'Continue v2 preview pagination and complete-envelope capacity implementation with frozen failure baselines.', 'R16 GPU frame association/retention and deferred second physical output remain separate; R17 construction does not admit its formal dependency.'],
            qualification='NOT_RUN',formalAdmission=False,formalProgress=dict(accepted=33,total=48))
record_path=out/'record.json'
record_path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
status_path=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before=status_path.read_bytes();(out/'status-before.json').write_bytes(before)
status=json.loads(before);status['currentAssetSourceSnapshot']=ref(record_path)
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(record_path),currentPassingCases=23,dependencyGuardCases=4,preservedLegacyFailCases=3,formalProgress='33/48',qualification='NOT_RUN')))
