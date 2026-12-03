"""Audit the full-source approval failure run; does not execute workloads."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    assert expected is None or h == expected, str(p)
    bindings[str(p)] = h
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def main():
    report_path = sys.argv[1]
    report = read(report_path)
    assert report['status'] == 'PASS' and report['failures'] == report['skips'] == report['changedInputs'] == []
    assert len(report['cases']) == 9 and all(c['status'] == 'PASS' for c in report['cases'])
    for path, h in {**report['hashes'], **report['artifactHashes']}.items():
        bind(path, h)
    rows = [read(p) for p in report['artifactHashes'] if Path(p).name.endswith(('-working-cancel.json', '-stale-source.json', '-closed-owner.json'))]
    assert len(rows) == 9
    assert {(r['preset'], r['mode']) for r in rows} == {(p, m) for p in ('2d', '3d', 'mixed') for m in ('working-cancel', 'stale-source', 'closed-owner')}
    cells = []
    for r in rows:
        assert r['status'] == 'PASS' and r['progress'] == ['building']
        assert r['finalSource'] == r['afterBoundary']
        changed = [p for p, h in r['before'].items() if r['afterBoundary'][p] != h]
        assert changed == (['scenes/main.game.json'] if r['mode'] == 'stale-source' else [])
        if r['mode'] == 'working-cancel':
            assert r['workerRetirementConfirmed'] and r['rejection']['code'] == 'CHANGESET_PREVIEW_CANCELLED'
        else:
            assert r['realWorkerCompleted']
            if r['mode'] == 'closed-owner':
                assert r['rejection']['name'] == 'AbortError' and r['recoveryRoot'] != r['root']
            else:
                assert r['rejection']['code'] == 'CHANGESET_BASE_CHANGED'
        expected = r['before'] if r['mode'] == 'closed-owner' else r['afterBoundary']
        assert r['recoveredSource'] == expected
        for key, hashes in [('root', r['finalSource']), ('recoveryRoot', r['recoveredSource'])]:
            for path, h in hashes.items():
                bind(Path(r[key]) / path, h)
        proposal_id = r['proposal']['id']
        pending = read(Path(r['root']) / '.aigame/local/changes' / (proposal_id.replace(':', '_') + '.json'))
        assert pending['status'] == 'awaitingApproval' and pending['approval'] is None
        rejected = [e for e in r['audit'] if e['changeId'] == proposal_id and e['action'] == 'changeset.apply-validation']
        assert len(rejected) == 1 and rejected[0]['status'] == 'rejected' and rejected[0]['errorCode'] == 'CHANGESET_APPROVAL_REQUIRED'
        assert not any(e['changeId'] == proposal_id and e['action'] == 'changeset.approve' and e['status'] == 'ok' for e in r['audit'])
        for action in ('changeset.approve', 'changeset.apply'):
            assert len([e for e in r['recoveryAudit'] if e['changeId'] == r['freshProposal'] and e['action'] == action and e['status'] == 'ok']) == 1
        for key in ('root', 'recoveryRoot'):
            actual = [json.loads(line) for line in bind(Path(r[key]) / '.aigame/audit.jsonl').read_text(encoding='utf-8').splitlines() if line]
            assert actual == r['audit' if key == 'root' else 'recoveryAudit']
        cells.append({'preset': r['preset'], 'mode': r['mode'], 'unapprovedApplyRejectedAndAudited': True,
                      'oldApprovalPrevented': True, 'sourcePreservedAtFailure': True,
                      'freshApprovalApplyUndoRestored': True})
    bind(Path(__file__))
    result = {'identity': 'r18-authoring-failure-verification/1',
              'status': 'NINE_COMBINED_SOURCE_APPROVAL_FAILURE_RECOVERY_CELLS_VERIFIED',
              'report': {'path': str((ROOT / report_path).resolve()), 'sha256': bindings[str((ROOT / report_path).resolve())]},
              'cells': cells, 'unapprovedApplyRejections': 9, 'approvalFailureBoundaries': 9,
              'actualInFlightWorkerCancellations': 3, 'freshApprovalApplyUndoRecoveries': 9,
              'limits': ['Current ordinary source services and real workers; not a new Electron UI or MCP traversal.',
                         'Source and approval lifetime only, not solver or external-I/O rollback.',
                         'Unapproved apply has a persisted rejection audit; approval-preparation errors are retained in raw observations and are not claimed as persisted rejection audit entries.',
                         'Controller-resource worker interruption, combined MCP conflict/rollback audit, Player window, repeated journeys and long-running device invalidation remain separate.'],
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=ROOT / 'artifacts/engine-functional/r18-authoring-failure-baseline'))
    path = out / 'record.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(path), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'bindings': len(bindings), 'cells': len(cells)}))


if __name__ == '__main__':
    main()
