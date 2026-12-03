"""Register the scoped repair only after inspecting current cases and artifacts."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p):
    p = Path(p).resolve()
    return dict(path=str(p), sha256=sha(p))
def verify_hashes(values):
    for p, h in values.items():
        assert sha(p) == h, p
def gate(path, count):
    d = read(path)
    assert d['status'] == 'PASS', path
    assert d['failures'] == d['skips'] == d['changedInputs'] == [], path
    assert len(d['cases']) == count and all(c['status'] == 'PASS' for c in d['cases']), path
    verify_hashes(d['hashes'] | d.get('artifactHashes', {}))
    return d

functional_path, gui_path, authority_path, checks_path, prepared_path, method_path = map(Path, sys.argv[1:])
functional, gui, authority = gate(functional_path, 30), gate(gui_path, 1), gate(authority_path, 15)
assert functional['scope'] == 'SCOPED_REAL_WORKER_APPROVAL_PARITY_AND_LIFETIME_NOT_GUI_OR_LATENCY'
parity = [c['details'] for c in functional['cases'] if c['id'].endswith('/ordinary-approval-24-source-and-undo')]
assert len(parity) == 3
assert sum(c['approvals'] for c in parity) == sum(c['applications'] for c in parity) == sum(c['undos'] for c in parity) == 72
assert sum(c['parentPreviewRegistryCreations'] for c in parity) == 0
assert sum(c['actualPreparationWorkers'] for c in parity) == 72
status_cases = [c['details'] for c in functional['cases'] if c['id'].endswith('/ordinary-approval-status-errors')]
assert len(status_cases) == 3
for c in status_cases:
    assert [v['status'] for v in c['statuses']] == ['approved', 'rejected', 'applied']
    assert all(v['rejection'] == 'CHANGESET_NOT_AWAITING_APPROVAL' and v['sourceAndRecordPreserved'] for v in c['statuses'])
ui = gui['cases'][0]['details']
assert ui['errors'] == [] and len(ui['cases']) == 18 and ui['sourceRestored']
assert all(c['status'] == 'PASS' for c in ui['cases'])
journeys = [c['details'] for c in authority['cases'] if 'three-authoring-paths' in c['id']]
assert len(journeys) == 3 and sum(c['changes'] for c in journeys) == 72
assert sum(c['successfulApplies'] for c in journeys) == 144
checks = read(checks_path)
assert checks['status'] == 'PASS_TARGETED_SOURCE_CHECKS'
verify_hashes(checks['bindings'] | checks['outputHashes'])
assert [c['name'] for c in checks['commands']] == ['typecheck', 'revision', 'lifetime', 'source-recovery', 'dependency-guard']
assert all(c['exitCode'] == 0 for c in checks['commands'])
originals = []
for command, count in zip(checks['commands'][1:], [8, 9, 2, 4]):
    log = Path(command['stdout']).read_text(encoding='utf8')
    match = re.search(r'; (D:\\[^\r\n]+run-[^\r\n]+)', log)
    assert match, log
    path = Path(match[1]) / 'result.json'
    gate(path, count)
    originals.append(ref(path))
prepared, method = read(prepared_path), read(method_path)
assert prepared['status'] == 'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY'
verify_hashes(prepared['sources'] | prepared['copied'] | prepared['hashes'])
verify_hashes(method['bindings'] | method['sourceFixtureBindings'])
assert method['prepared'] == str(prepared_path.resolve())
assert all(sha(p) == h for p, h in prepared['hashes'].items())
assert 'parentDelivery' in prepared
mcp_delivery_path = Path(prepared['parentDelivery']['path'])
assert sha(mcp_delivery_path) == prepared['parentDelivery']['sha256']
mcp_delivery = read(mcp_delivery_path)
assert str(mcp_delivery_path) in {str(Path(p).resolve()) for p in authority['hashes']}
desktop_app, mcp_app = Path(prepared['applicationRoot']), Path(mcp_delivery['applicationRoot'])
for p in (desktop_app / 'dist').rglob('*'):
    if p.is_file():
        assert sha(p) == sha(mcp_app / p.relative_to(desktop_app))
for folder in ['assets', 'schemas', 'sdk', 'templates', 'third-party']:
    for p in (desktop_app / folder).rglob('*'):
        if p.is_file():
            assert sha(p) == sha(ROOT / p.relative_to(desktop_app))

base = ROOT / 'artifacts/engine-functional/r17-ordinary-approval-isolation'
baseline_path = base / 'baseline-b90xt5e3/record.json'
baseline = read(baseline_path)
assert baseline['workloadDimension'] == 'FAIL' and baseline['parentPreviewRegistryCreations'] == 864
for snapshot in baseline['sourceSnapshots']:
    assert sha(snapshot['snapshot']['path']) == snapshot['snapshot']['sha256'] == snapshot['source']['sha256']
status_failure = ROOT / 'artifacts/engine-functional/R17/P89-01-ordinary-approval-isolation/run-N8T2Bu/result.json'
failure = read(status_failure)
assert failure['status'] == 'FAIL' and len(failure['failures']) == 3
assert all('CHANGESET_NOT_AWAITING_APPROVAL' in c['error'] and 'CHANGESET_PREVIEW_CHANGED' in c['error'] for c in failure['failures'])
for source, snapshot in failure['sourceSnapshots'].items():
    assert sha(status_failure.parent / snapshot) == failure['hashes'][source]

status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
status = read(status_path)
previous = status['currentOrdinaryApprovalIsolation']
assert previous['status'] == 'SCOPED_ORDINARY_APPROVAL_BASELINE_REGISTERED'
protected = {str(ROOT / p): sha(ROOT / p) for p in ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
out = Path(tempfile.mkdtemp(prefix='registration-', dir=base))
shutil.copyfile(status_path, out / 'status-before.json')
record = dict(status='SCOPED_ORDINARY_APPROVAL_ISOLATION_VERIFIED',
    contract=ref(ROOT / 'docs/design/R17-ORDINARY-APPROVAL-ISOLATION-v1.json'),
    baseline=ref(baseline_path), statusCompatibilityFailure=ref(status_failure), previousRegistration=previous,
    historicalLatencyFailure=ref(ROOT / 'artifacts/engine-functional/r17-current-capture-qualification/assembled-9qsc3pmc/verification.json'),
    functional=ref(functional_path), desktop=ref(gui_path), authority=ref(authority_path),
    sourceChecks=ref(checks_path), originalChecks=originals, privateDelivery=ref(prepared_path), privateMcpDelivery=ref(mcp_delivery_path), actorMethod=ref(method_path),
    coverage=dict(functionalCases=30, forwardApprovals=72, sourceApplications=72, verifiedUndos=72,
        parentPreviewRegistryCreations=0, actualPreparationWorkers=72, statusCompatibilityScenarios=9,
        desktopCases=18, authorizationCases=15, authorizationChanges=72, authorizationApplies=144,
        originalRevisionCases=8, originalLifetimeCases=9, originalSourceRecoveryCases=2, actualDependencyCases=4,
        skips=0),
    dimensions=dict(functional='SCOPED_PASS', workload='SCOPED_MAIN_PROCESS_PREVIEW_ISOLATION_PASS', performance='NOT_RUN'),
    preservedFailures=[ref(base / 'build-harness-failure-xdqsuyb1/record.json'), ref(base / 'launcher-layout-failure-q7hnck5w/record.json'), ref(ROOT / prepared['preservedLayoutFailure']['path']), ref(base / 'desktop-harness-failure-u8v92fi7/record.json')],
    protectedHashes=protected, registrationScript=ref(Path(__file__)),
    limits=['The 864-approval failure baseline and 72-approval repair check establish mechanism counts, not equivalent latency distributions.',
        'Host revision/fingerprint checks, approval persistence and application still run on the host; synchronous reference/policy methods remain synchronous.',
        'The original 18 performance violations remain unresolved. No full18-cell repeat, formal acceptance promotion, GPU capture, installation or publication.'],
    qualification='NOT_RUN', formalAdmission=False)
record_path = out / 'record.json'
record_path.write_text(json.dumps(record, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
status['currentOrdinaryApprovalIsolation'] = dict(status=record['status'], record=ref(record_path),
    implementation='IMPLEMENTED_SCOPED_VERIFIED', workloadDimension='SCOPED_PASS',
    parentPreviewRegistryCreations=0, actualPreparationWorkers=72, coverage=record['coverage'],
    performance='NOT_RUN', qualification='NOT_RUN', formalAdmission=False)
status['next'] = ('Ordinary approveAsync isolation is implemented and verified through current real workers, original authority/revision/recovery checks and18 desktop complete-review cases. '
    'Next assess the remaining review/approval timing on the current repaired delivery with a frozen scoped measurement; keep input responsiveness and end-to-end latency separate. '
    'Do not repeat completed common/full diagnostics unchanged or automatically rerun the full18-cell qualification. Its original18 violations remain unresolved. '
    'GPU capture and second physical audio remain owner-deferred; formal33/48 and R16/R17/R18 dependencies remain unchanged.')
status_path.write_text(json.dumps(status, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
verify_hashes(protected)
print(json.dumps(dict(path=str(record_path), status=record['status'], coverage=record['coverage'])))
