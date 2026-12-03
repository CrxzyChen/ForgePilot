"""Record the actual v2 large-asset failure baseline, never grant capacity PASS."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GATE = ROOT/'artifacts/engine-functional/R17/P88-01-large-asset-small-edit/run-OFOu2F/result.json'
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p): return dict(path=str(p), sha256=sha(p))

gate = read(GATE)
assert gate['scope'] == 'BASELINE' and gate['status'] == 'FAIL'
assert [c['status'] for c in gate['cases']] == ['PASS','FAIL','FAIL','FAIL']
assert gate['changedInputs'] == gate['skips'] == []
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items(): assert sha(ROOT/p) == h, p
for p,snapshot in gate['sourceSnapshots'].items(): assert sha(GATE.parent/snapshot) == gate['hashes'][p], p
preactor_path = Path(next(p for p in gate['hashes'] if p.endswith('preactor.json')))
preactor = read(preactor_path)
assert preactor['actorsStarted'] == 0 and preactor['encodedBytes'] == 41952063
assert preactor['decodedBytes'] == 41943040
observations_path = preactor_path.with_name('observations.json')
observations = read(observations_path)['observations']
assert [o['entry'] for o in observations] == ['direct','shared','mcp']
assert all('CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED' in (o.get('code','')+o['message']) for o in observations)
assert observations[-1]['sourceUnchanged'] and observations[-1]['assetUnchanged']
record = dict(identity='r17-large-asset-small-edit-baseline/2', status='FAILURE_BASELINE_RECORDED_IMPLEMENTATION_REQUIRED',
              contract=ref(ROOT/'docs/testing/R17-LARGE-ASSET-SMALL-EDIT-PROFILE-v2.json'), baseline=ref(GATE), preactor=ref(preactor_path), observations=ref(observations_path),
              preservedFirstBaseline=ref(ROOT/'artifacts/engine-functional/R17/P88-01-large-asset-small-edit/run-ZDhvMP/result.json'),
              correction='The initial failure stopped before inverse creation. Corrected the unreachable inverse call to the registered change.propose_rollback tool and verified discovery before the final baseline. Original failure remains; scenario IDs, asset and expected behavior unchanged.',
              findings=dict(compilerAndActualImageDecoder='PASS',directPreview='FAIL',sharedWorkerPreview='FAIL',mcpProposal='FAIL',mcpApprovalApplyRollback='NOT_RUN',error='CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED',sourceSnapshots=len(gate['sourceSnapshots']),assetEncodedBytes=preactor['encodedBytes'],assetDecodedBytes=preactor['decodedBytes']),
              verification=dict(targetedTypeDiagnostics=0,targetedLintExitCode=0),
              next='Implement versioned asset/source snapshot separation, bounded streaming and full conflict identity; then rerun these exact scenarios including the currently unreachable apply/rollback. Preserve existing source/transaction/permission regressions and measure working memory separately.',
              productSourceChanged=False,qualification='NOT_RUN',formalAdmission=False,formalProgress=dict(accepted=33,total=48))
record_path=preactor_path.with_name('current-baseline-record.json')
assert not record_path.exists()
record_path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
status_path=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before=status_path.read_bytes();preactor_path.with_name('status-before.json').write_bytes(before)
status=json.loads(before);status['currentLargeAssetSmallEdit']=ref(record_path)
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(record_path),compiler='PASS',authoringPathsFailed=3,productChanged=False,formalProgress='33/48')))
