"""Verify current capacity artifacts and register scoped evidence without acceptance promotion."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def ref(p):
    return dict(path=str(Path(p).resolve()), sha256=sha(p))

def gate(p):
    r = read(p)
    assert r['status'] == 'PASS' and r['failures'] == r['skips'] == r['changedInputs'] == []
    assert len(r['cases']) == 1 and r['cases'][0]['status'] == 'PASS'
    for f, h in (r['hashes'] | r['artifactHashes']).items():
        assert sha(f) == h, f
    return r

desktop_path, asset_path = map(Path, sys.argv[1:])
desktop, asset = gate(desktop_path), gate(asset_path)
assert desktop['scope'] == 'SCOPED_DESKTOP_CAPACITY'
assert asset['scope'] == 'SCOPED_CURRENT_ORDINARY_APPROVAL_CAPACITY'
profile_path = ROOT / 'docs/testing/R17-WORKBENCH-CAPACITY-PROFILE-v2.json'
profile = read(profile_path)
ui = desktop['cases'][0]['details']
assert ui['errors'] == [] and ui['sourceRestored'] is True
assert len(ui['cases']) == len(profile['scenarios']) == 3
for case, spec in zip(ui['cases'], profile['scenarios']):
    assert case['id'] == spec['id'] and case['status'] == 'PASS'
    d = case['details']
    assert d['files'] == spec['files'] and d['bytesPerFile'] == spec['bytesPerFile']
    assert d['appliedAndInverseRestored'] is True
    assert d['proposalMs'] <= profile['limits']['ordinaryColdProposalMs']
assert ui['sampledMainRssPeak'] <= profile['limits']['mainRssSafetyBytes']
assert ui['peakQualification'] == 'NOT_RUN_SAMPLED_WORKING_SET_ONLY'
process_path = next(p for p in desktop['artifactHashes'] if p.endswith('process.json'))
process = read(process_path)
assert process['exitCode'] == 0 and process['watchdogExpired'] is False
raw_ui_path = next(p for p in desktop['artifactHashes'] if p.endswith('ui-result.json'))
raw_ui = read(raw_ui_path)
assert raw_ui['cases'] == ui['cases'] and raw_ui['errors'] == []
expected_reads = 2 * sum(s['files'] for s in profile['scenarios'])
assert len(raw_ui['reads']) == expected_reads == 38
for row in raw_ui['reads']:
    assert row['kind'] == 'text'
    for side in row['sides'].values():
        assert side['actual'] == side['hash']
d = asset['cases'][0]['details']
assert d['encodedAssetBytes'] == 41952063 and d['actualApprovalWorkers'] == d['applications'] == 2
assert d['parentPreviewRegistryCreationsDuringApproval'] == 0
assert d['addressedInverseRestored'] and d['sourceRestored'] and d['assetUnchanged']
journey_path = next(p for p in asset['artifactHashes'] if p.endswith('journey.json'))
journey = read(journey_path)
assert 'error' not in journey and len(journey['approvals']) == 2
assert [r['id'] for r in journey['approvals']] == [journey['proposal']['id'], journey['inverse']['id']]
for row in journey['approvals']:
    assert row['workers'] == 1 and row['parentPreviewRegistryCreations'] == 0
    assert row['progress'] == ['building'] and row['sourcePreserved'] is True
protected = {str(ROOT / p): sha(ROOT / p) for p in [
    'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
status = read(status_path)
assert status['currentOrdinaryApprovalIsolation']['status'] == 'SCOPED_ORDINARY_APPROVAL_ISOLATION_VERIFIED'
base = ROOT / 'artifacts/engine-functional/r17-ordinary-approval-capacity'
out = Path(tempfile.mkdtemp(prefix='registration-', dir=base))
shutil.copyfile(status_path, out / 'status-before.json')
record = dict(status='SCOPED_CURRENT_ORDINARY_APPROVAL_CAPACITY_VERIFIED',
    desktop=ref(desktop_path), largeAsset=ref(asset_path), verifier=ref(__file__),
    contract=ref(ROOT / 'docs/testing/R17-ORDINARY-APPROVAL-CAPACITY-v1.json'), originalDesktopProfile=ref(profile_path),
    repair=status['currentOrdinaryApprovalIsolation']['record'],
    coverage=dict(desktopProfiles=3, exactFileReads=38, desktopForwardAndInverseApplications=6,
        legalAssetBytes=41952063, largeAssetForwardAndInverseApplications=2, actualLargeAssetApprovalWorkers=2,
        parentPreviewCreationsDuringLargeAssetApproval=0, skips=0),
    desktopSampledMainRssBytes=ui['sampledMainRssPeak'],
    protectedHashes=protected, qualification='NOT_RUN', formalAdmission=False,
    limitations='Scoped functional and capacity evidence only. Original desktop actor and all three profiles are unchanged. Large-asset supplement exercises actual current ordinary approval and addressed inverse; original historical MCP and snapshot evidence is preserved. Sampled main RSS is not process-tree peak or bounded growth. No latency, physical input, full18-cell matrix or whole-round qualification.',
    launchCorrection=dict(failedCommand='node --import tsx scripts/engine/check-r17-workbench-capacity.mjs',
        error='ERR_MODULE_NOT_FOUND: tsx', actorsStarted=0,
        correction='Used the repository-supported node --experimental-strip-types invocation. No dependency installation or product change.'))
record_path = out / 'record.json'
record_path.write_text(json.dumps(record, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
status['currentOrdinaryApprovalCapacity'] = dict(status=record['status'], record=ref(record_path),
    coverage=record['coverage'], qualification='NOT_RUN', formalAdmission=False)
status['next'] = ('Current ordinary approval capacity is verified: unchanged3desktop profiles and original40MiBasset small-edit/addressed-inverse journey. '
    'Do not repeat this unchanged capacity coverage. Continue reconciling current-source original R17 case applicability and identify missing current performance/observer/memory evidence. '
    'The repaired3d common/full timing pair remains scoped; preserve its sole1.0031soutlier and all historical failures. '
    'GPU capture and second physical audio remain owner-deferred; formal33/48 and round dependencies unchanged.')
status_path.write_text(json.dumps(status, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
for p, h in protected.items():
    assert sha(p) == h, p
print(json.dumps(dict(record=str(record_path), status=record['status'], coverage=record['coverage'])))
