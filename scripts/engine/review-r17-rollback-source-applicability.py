"""Reuse the exact one-method rollback audit delta without renewing unrelated scopes."""
import difflib
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


bindings = {}


def bind(path, expected=None):
    path = Path(path).resolve(); digest = sha(path)
    assert expected is None or digest == expected, str(path)
    bindings[str(path)] = digest
    return dict(path=str(path), sha256=digest)


source = ROOT/'studio/workspace/changesets/index.ts'
delivery_path = ROOT/'artifacts/engine-functional/r17-ordinary-approval-isolation/desktop-c0uv3zyo/prepared.json'
proof_path = ROOT/'artifacts/engine-functional/r18-mcp-authoring-recovery/verified-cDW5Ob/record.json'
delivery, proof = read(delivery_path), read(proof_path)
delta = next(row for row in proof['reviewedDrift'] if Path(row['path']).resolve() == source)
assert delta['before'] == delivery['sources']['studio/workspace/changesets/index.ts']
before_path = Path(delta['snapshot']['path'])
bind(before_path, delta['before']); bind(source, delta['current'])
assert proof['bindings'][str(source)] == delta['current']
old, new = before_path.read_text(encoding='utf8'), source.read_text(encoding='utf8')
start, end = '  async proposeRollback(', '  #propose('
assert old.count(start) == new.count(start) == old.count(end) == new.count(end) == 1
assert old[:old.index(start)] == new[:new.index(start)]
assert old[old.index(end):] == new[new.index(end):]
assert "this.#audit('changeset.rollback-proposal-validation', target, 'rejected', error.code);" in new
assert "if (target.proposalHash === input.expectedProposalHash)" in new
cells = [cell for cell in proof['cells'] if cell['mode'] == 'addressed-inverse-conflict']
assert {cell['preset'] for cell in cells} == {'2d', '3d', 'mixed'} and len(cells) == 3
for cell in cells:
    raw = read(bind(cell['raw']['path'], cell['raw']['sha256'])['path'])
    assert raw['status'] == 'PASS' and raw['finalSource'] == raw['expectedFinal']
    audits = raw['rollbackRejectionAudit']
    assert len(audits) == 1
    audit = audits[0]
    assert audit['action'] == 'changeset.rollback-proposal-validation' and audit['status'] == 'rejected'
    assert audit['errorCode'] == 'CHANGESET_ROLLBACK_CONFLICT'
    assert audit['changeId'] and audit['proposalHash']
    assert not any(key in audit for key in ['input', 'message', 'details'])
    assert cell['normalMainClose'] is True and cell['transactions'] == 4 and cell['rejections'] == 1
for report in proof['currentReports']:
    value = read(bind(report['path'], report['sha256'])['path'])
    assert value['status'] == 'PASS' and not value['failures'] and not value['skips'] and not value['changedInputs']
    assert all(case['status'] == 'PASS' for case in value['cases'])
    for path, digest in value['artifactHashes'].items():
        bind(path, digest)
bind(delivery_path); bind(proof_path); bind(__file__)
out = Path(tempfile.mkdtemp(prefix='rollback-applicability-', dir=ROOT/'artifacts/engine-functional/r17-current-candidate-functional'))
diff = out/'source.diff'; diff.write_text(''.join(difflib.unified_diff(old.splitlines(True), new.splitlines(True), fromfile=str(before_path), tofile=str(source))), encoding='utf8')
bind(diff)
record = dict(identity='r17-rollback-source-applicability/1', status='VERIFIED_ONE_METHOD_SOURCE_APPLICABILITY',
              source=bind(source), before=bind(before_path), priorApprovalDelivery=bind(delivery_path), existingRepair=bind(proof_path),
              unchangedScope='All source outside proposeRollback is byte-identical after newline normalization. No change to normal propose/review/approve/apply/source rollback methods in this file.',
              changedScope='Known rollback-conflict rejection records addressed fixed-code audit metadata only when the original proposal identity still matches, then rethrows the original error.',
              existingExecutedScope=dict(conflictPresets=3, rejectedConflicts=3, transactions=12, normalMcpCloses=3),
              bindings=bindings, qualification='NOT_RUN', formalAdmission=False, originalCasesCompleted=[],
              limits=['This is one source file and its existing affected controls, not current applicability for all authoring dependencies.',
                      'Historical approval timing is not renewed. No whole-round functional or performance promotion.'])
(out/'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=bind(out/'record.json'), bindings=len(bindings), reusedConflictPresets=3)))
