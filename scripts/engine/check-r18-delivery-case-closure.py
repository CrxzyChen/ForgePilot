"""Re-evaluate original delivery assertions against current bound executions.

This is evidence reuse, not a fresh application run or formal round admission.
Long-run, physical-device and numerical cases are deliberately not promoted.
"""
import hashlib
import json
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R18-DELIVERY-CASE-CLOSURE-v1.json'
PRESETS = {'2d', '3d', 'mixed'}
COUNTS = {'2d': 2378, '3d': 3926, 'mixed': 3930}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    profile = read(PROFILE)
    bindings = {}

    def bind(path, expected=None):
        path = str((ROOT / path).resolve())
        if path not in bindings:
            bindings[path] = sha(path)
        assert expected is None or bindings[path] == expected, path
        return path

    def reference(ref):
        return read(bind(ref['path'], ref['sha256']))

    def proof(name):
        value = reference(profile['references'][name])
        assert value['formalAdmission'] is False and value['qualification'] == 'NOT_RUN'
        for path, digest in value['bindings'].items():
            bind(path, digest)
        return value

    bind(PROFILE)
    bind(__file__)
    plan = reference(profile['plan'])
    originals = {c['id']: c for r in plan['rounds'] if r['code'] == 'R18' for t in r['tasks'] for c in t['cases']}
    assert profile['caseIds'] == ['P91-01-C1', 'P92-01-C2']

    def journey():
        record, windows = proof('journeys'), proof('windows')
        assert len(record['rawRuns']) == 3
        assert len(windows['windows']) == 6
        source_by_preset, core_by_preset = {}, {}
        approvals = 0
        for repeat, ref in enumerate(record['rawRuns'], 1):
            rows = reference(ref)
            assert len(rows) == 3 and {r['id'] for r in rows} == PRESETS
            for row in rows:
                preset = row['id']
                assert row['status'] == 'PASS' and len(row['steps']) == 8
                assert row['applicationExit'] == {'code': 0, 'signal': None}
                assert row['reopenedSourcePreserved'] and len(row['reopenedChanges']) == 8
                assert row['portableProcess']['exit'] == 0 and row['portableProcess']['sourceUnavailable']
                assert row['player']['status'] == 'completed' and row['player']['tick'] == 144
                native = {k: v for k, v in row['nativeComponents']}
                player = {json.dumps(k, ensure_ascii=False, separators=(',', ':')): v for k, v in row['player']['components']}
                assert native == player and len(native) == COUNTS[preset]
                domains = {json.loads(k)['component'] for k in native}
                assert {'fixture:body-transform', 'fixture:rigidbody', 'fixture:collider', 'fixture:ui-state', 'fixture:audio-bus', 'fixture:listener', 'fixture:voice', 'instance:clock'} <= domains
                assert ({'instance:sprite'} if preset == '2d' else {'instance:controller', 'instance:skin', 'instance:mesh', 'fixture:agent-body'}) <= domains
                prior = None
                for step in row['steps']:
                    assert step['status'] == 'PASS' and step['applied']['status'] == 'applied'
                    assert step['proposal']['status'] == 'awaitingApproval' and step['proposal']['approval'] is None
                    if prior is not None:
                        assert step['before'] == prior
                    prior = step['after']
                    assert set(step['reviewedFiles']) == {f['path'] for f in step['applied']['files']}
                    for f in step['applied']['files']:
                        assert step['before'].get(f['path']) == f['beforeHash']
                        assert step['after'].get(f['path']) == f['afterHash']
                    for action in ['changeset.approve', 'changeset.apply']:
                        events = [e for e in step['events'] if e['action'] == action and e['changeId'] == step['proposal']['id'] and e['status'] == 'ok']
                        assert len(events) == 1 and events[0]['approvalAuthority']['kind'] == 'human'
                    approvals += 1
                assert prior == row['completedSource']
                if preset in source_by_preset:
                    assert row['completedSource'] == source_by_preset[preset]
                    assert row['build']['reproducibleCoreHash'] == core_by_preset[preset]
                source_by_preset[preset] = row['completedSource']
                core_by_preset[preset] = row['build']['reproducibleCoreHash']
                if repeat > 1:
                    assert row['visiblePaused']['tick'] == row['paused']['tick'] > 0
                    assert row['paused']['status'] == 'paused' and row['stopped']['status'] == 'stopped'
                    assert row['paused']['nativeAudioSnapshot']['tick'] == row['paused']['tick']
        for window in windows['windows']:
            row = reference(window['raw'])
            report = row['report']
            assert row['status'] == 'PASS' and row['process']['exit'] == 0
            assert report['renderer'] == 'wgpu-surface' and report['ticksExecuted'] == 144
            assert report['framesPresented'] == 4 and report['capturedGpuFrame']
            assert report['drawableCount'] == (1153 if row['preset'] == 'mixed' else 1152)
            assert row['packagePreserved'] and report['nativeUiRetirement']['after']['glyphResidency']['entries'] == 0
        assert approvals == 72
        return dict(presets=3, completeJourneys=9, approvals=72, nativeAndPortableTicksEach=1296,
                    actualPlayerWindows=6, componentCounts=COUNTS,
                    scope='Ordinary SDK functional state and visible product journey. Physical sound/input, 60-minute stability and numerical qualification remain separate original cases.')

    def authoring():
        record = proof('mcp')
        assert len(record['cells']) == 6 and len(record['humanOracle']) == 3
        reviews = rejections = transactions = 0
        for cell in record['cells']:
            row = reference(cell['raw'])
            assert row['status'] == 'PASS' and row['closed']
            assert row['finalSource'] == row.get('expectedFinal', row['before'])
            audit_path = bind(Path(row['root']) / '.aigame/audit.jsonl')
            assert [json.loads(line) for line in Path(audit_path).read_text(encoding='utf8').splitlines()] == row['audit']
            for rejection in row['rejections']:
                action = 'changeset.rollback-proposal-validation' if rejection['name'] == 'change.propose_rollback' else 'changeset.apply-validation'
                expected = sum(r['changeId'] == rejection['changeId'] and r['code'] == rejection['code'] for r in row['rejections'])
                events = [e for e in row['audit'] if e['changeId'] == rejection['changeId'] and e['action'] == action and e.get('errorCode') == rejection['code'] and e['status'] == 'rejected']
                assert len(events) == expected
                assert all(not {'message', 'input', 'details'} & e.keys() for e in events)
            if row['mode'] == 'review-isolation':
                assert row['foreignClosed'] and len(row['rejections']) == 4
                assert row['pending']['status'] == 'awaitingApproval' and row['pending']['approval'] is None
            else:
                assert len(row['rollbackRejectionAudit']) == 1
            for review in row['reviews']:
                snapshot = read(bind(review['snapshotPath']))
                # Byte serialization was verified by the bound JS producer; recompute every reviewed file body here.
                assert review['receiptGrantedApproval'] is False
                for f in snapshot['change']['files']:
                    for side in ['before', 'after']:
                        omitted = [v for v in snapshot['omittedText'] if v['path'] == f['path'] and v['side'] == side]
                        assert len(omitted) <= 1
                        text = omitted[0]['text'] if omitted else f[side + 'Text']
                        assert (None if text is None else hashlib.sha256(text.encode('utf8')).hexdigest()) == f[side + 'Hash']
            receipts = [read(bind(p)) for p in (Path(row['root']) / '.aigame/local/transaction-receipts').iterdir()]
            for applied in row['applied']:
                selected = [v for v in receipts if v['identity']['id'] == applied['transactionId']]
                assert len(selected) == 1 and selected[0]['identity']['ownerId'] == applied['id'] and selected[0]['identity']['purpose'] == 'apply'
            reviews += len(row['reviews']); rejections += len(row['rejections']); transactions += len(row['applied'])
        assert (reviews, rejections, transactions) == (24, 15, 18)
        assert {o['preset'] for o in record['humanOracle']} == PRESETS
        for oracle in record['humanOracle']:
            assert oracle['completeSourceMatchesFirstMcpApply']
            for p, digest in oracle['sourceHashes'].items():
                bind(Path(oracle['root']) / p, digest)
            cell = next(c for c in record['cells'] if c['preset'] == oracle['preset'] and c['mode'] == 'addressed-inverse-conflict')
            row = reference(cell['raw'])
            snapshot = read(bind(row['reviews'][0]['snapshotPath']))
            expected = dict(row['before'])
            for f in snapshot['change']['files']:
                expected[f['path']] = f['afterHash']
            assert oracle['sourceHashes'] == expected
        return dict(completeReviews=reviews, durableRejections=rejections, reviewedTransactions=transactions,
                    fullHumanMcpSourceOracles=3, scope='Source-owned transactions and inverse only; no solver or external-I/O rollback.')

    cases = []
    for case_id, check in zip(profile['caseIds'], [journey, authoring], strict=True):
        try:
            cases.append({**originals[case_id], 'status': 'PASS_FROZEN_FUNCTIONAL_SCOPE', 'details': check()})
        except Exception:
            cases.append({**originals[case_id], 'status': 'FAIL', 'error': traceback.format_exc()})
    base = ROOT / 'artifacts/engine-functional/r18-delivery-case-closure'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base)) / 'result.json'
    failures = [c['id'] for c in cases if c['status'] == 'FAIL']
    result = dict(identity='r18-delivery-case-closure/1', status='FAIL' if failures else 'PASS_SELECTED_FUNCTIONAL_CASES',
                  execution='CURRENT_BOUND_RAW_ASSERTION_REEVALUATION_NO_NEW_APPLICATION_RUN', cases=cases,
                  failures=failures, skips=[], formalTasksPromoted=0, qualification='NOT_RUN', formalAdmission=False,
                  references=profile['references'], exclusions=profile['exclusions'], bindings=bindings)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(path=str(out), sha256=sha(out), status=result['status'], bindings=len(bindings),
                          cases=[dict(id=c['id'], status=c['status'], error=c.get('error')) for c in cases]), ensure_ascii=False))
    if failures:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
