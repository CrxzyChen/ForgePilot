"""Independently check the original journey and complete observer pilot records."""
import gzip
import hashlib
import json
import math
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
path = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(p):
    return {'path': str(Path(p).resolve()), 'sha256': sha(p)}


def verify(bindings):
    for p, h in bindings.items():
        assert sha(p) == h, p


matrix = read(path)
assert matrix['status'] == 'COLLECTED_PILOT_REQUIRES_REVIEW'
assert matrix['mode'] == 'PILOT_ONLY' and matrix['formalAdmission'] is False
assert matrix['qualification'] == 'NOT_RUN' and not matrix['changedInputs']
verify(matrix['bindings'])
for source in matrix['sources'].values():
    assert sha(source['path']) == source['sha256']
contract = read(ROOT / 'docs/testing/R17-WORKBENCH-AUTHORING-COST-OBSERVER-v1.json')
profile = read(ROOT / contract['profile'])
fixture = read(ROOT / profile['fixture'])
baseline_path = Path(contract['baseline']['path'])
assert sha(baseline_path) == contract['baseline']['sha256']
baseline = read(baseline_path)
assert baseline['status'] == 'PASS'
assert not (baseline['failures'] or baseline['skips'] or baseline['changedInputs'])
assert [c['id'] for c in baseline['cases']] == ['2d', '3d', 'mixed']
verify(baseline['hashes'])
verify(baseline['artifactHashes'])
for p, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][p]
observed_path = next(Path(p) for p in baseline['artifactHashes'] if p.endswith('observations.json'))
original = read(observed_path)
assert len(original) == 3
for r, case in zip(original, baseline['cases'], strict=True):
    assert r['id'] == case['id'] and r['status'] == case['status'] == 'PASS'
    assert len(r['steps']) == case['details']['changes'] == 24
    assert r['applicationExit'] == {'code': 0, 'signal': None}
    assert r['reopenedSourcePreserved'] and len(r['reopenedChanges']) == 24
    assert r['running']['status'] == 'running' and r['advanced']['tick'] > r['running']['tick']
    assert r['paused']['status'] == 'paused' and r['stopped']['status'] == 'stopped'
    assert r['portableProcess']['exit'] == 0 and r['portableProcess']['sourceUnavailable']
    assert r['player']['status'] == 'completed' and r['player']['tick'] == 24
    for step in r['steps']:
        assert step['status'] == 'PASS' and step['before'] != step['after']
        assert step['reviewedFiles'] == [f['path'] for f in step['proposal']['files']]
        assert step['applied']['proposalHash'] == step['proposal']['proposalHash']

assert [c['preset'] for c in matrix['cells']] == contract['pilot']['presets']
counts = {'freshSessions': 0, 'forward': 0, 'undo': 0, 'actions': 0, 'completeIpcReplies': 0, 'requiredSkips': 0}
cells = []
for cell in matrix['cells']:
    assert cell['status'] == 'PASS' and sha(cell['result']) == cell['sha256']
    r = read(cell['result'])
    folder = Path(cell['result']).parent
    assert r['status'] == 'PASS' and not r['forcedCleanup'] and not r.get('cleanupError')
    assert r['applicationExit'] == {'code': 0, 'signal': None}
    assert r['projectClose']['ok']
    assert [r['viewport']['width'], r['viewport']['height']] == contract['contentSize']
    assert len(r['transactions']) == len(r['undos']) == 24
    g = r['geometryControls']
    assert g['visible']['fullyVisible'] and g['visible']['hit']
    assert not g['clipped']['fullyVisible'] and g['escaped']['fullyVisible'] and g['escaped']['hit'] and g['rejected']
    journal = [json.loads(s) for s in (folder / 'ipc.jsonl').read_text(encoding='utf8').splitlines()]
    starts = {v['id']: v for v in journal if v['kind'] == 'start'}
    ends = {v['id']: v for v in journal if v['kind'] == 'end'}
    assert sorted(starts) == sorted(ends) == list(range(len(starts)))
    assert len(journal) == len(starts) * 2
    close = read(folder / 'observer-close.json')
    assert close['status'] == 'CLOSED' and close['calls'] == len(starts)
    values = {}
    unique_blobs = {}
    for i, e in ends.items():
        assert e['channel'] == starts[i]['channel'] and not e['threw']
        assert all(math.isfinite(e[k]) for k in ['startedMs', 'endedMs', 'observerStartedMs', 'observerEndedMs'])
        assert starts[i]['startedMs'] <= e['startedMs'] <= e['endedMs'] <= e['observerStartedMs'] <= e['observerEndedMs']
        blob = Path(e['blob'])
        assert blob.parent.resolve() == (folder / 'ipc-payloads').resolve()
        data = gzip.decompress(blob.read_bytes())
        assert len(data) == e['bytes'] <= contract['limits']['singleReplyBytes']
        assert hashlib.sha256(data).hexdigest() == e['sha256']
        values[i] = json.loads(data)
        assert values[i]['ok'], (i, values[i])
        unique_blobs[str(blob)] = blob.stat().st_size
    assert close['persistedBytes'] == sum(unique_blobs.values()) <= contract['limits']['compressedRepliesBytes']

    def calls(action, channel, method=None):
        return [v for v in action['ipc'] if v['kind'] == 'start' and v['channel'] == channel and (method is None or v['args'][0] == method)]

    def one(action, channel, method=None):
        rows = calls(action, channel, method)
        assert len(rows) == 1, (action['spec']['kind'], channel, method)
        v = rows[0]
        assert v == starts[v['id']]
        assert any(e['kind'] == 'end' and e['id'] == v['id'] for e in action['ipc'])
        return v, values[v['id']]['value']

    previous_time = -1
    for a in r['actions']:
        assert a['status'] == 'PASS'
        t = a['timing']
        assert t['visibility'] == 'visible' and t['error'] == ''
        assert previous_time <= t['startedMs'] <= t['settledMs'] <= t['firstAnimationFrameMs'] <= t['secondAnimationFrameMs']
        previous_time = t['secondAnimationFrameMs']
        for geometry in [t['resultGeometry']] + ([t['buttonGeometry']] if a['spec'].get('button') else []):
            assert geometry['hit'] and geometry['fullyVisible']
            box, clip = geometry['rect'], geometry['clip']
            assert box['width'] > 0 and box['height'] > 0
            assert clip['left'] <= box['left'] < box['right'] <= clip['right']
            assert clip['top'] <= box['top'] < box['bottom'] <= clip['bottom']
        for item in a['ipc']:
            assert item == (starts if item['kind'] == 'start' else ends)[item['id']]
    cursor = 0
    expected_order = [(cycle, slot) for cycle in range(3) for slot in range(8)]
    assert [(t['cycle'], t['slot']) for t in r['transactions']] == expected_order
    seed = next(p for p in fixture['presets'] if p['preset'] == r['preset'])
    original_operations = next(p for p in fixture['inputs'] if p['preset'] == r['preset'])['cycles']
    assert r['initial'] == seed['sourceHashes']
    previous_source = r['initial']
    for transaction in r['transactions']:
        assert transaction['before'] != transaction['after']
        assert transaction['before'] == previous_source
        previous_source = transaction['after']
        assert transaction['op'] == original_operations[transaction['cycle']]['operations'][transaction['slot']]
        proposal = transaction['proposal']
        changed_paths = {p for p in transaction['before'].keys() | transaction['after'].keys() if transaction['before'].get(p) != transaction['after'].get(p)}
        assert changed_paths == {f['path'] for f in proposal['files']}
        for f in proposal['files']:
            assert transaction['before'].get(f['path']) == f['beforeHash']
            assert transaction['after'].get(f['path']) == f['afterHash']
        actions = r['actions'][cursor:cursor + 4 + len(proposal['files']) * 2]
        cursor += len(actions)
        assert [a['spec']['kind'] for a in actions] == ['propose', 'metadata', 'metadata-confirm'] + ['file', 'file-confirm'] * len(proposal['files']) + ['approve']
        _, actual = one(actions[0], 'studio:changeset:propose')
        assert actual == proposal == actions[0]['timing']['reply']['value']
        requests = calls(actions[1], 'studio:changeset:request-approval')
        assert len(requests) == 1 and requests[0]['args'][0] == proposal['id']
        assert values[requests[0]['id']]['value']['status'] == 'approved'
        pages = calls(actions[1], 'studio:changeset:review-action', 'page')
        acknowledgements = calls(actions[1], 'studio:changeset:review-action', 'acknowledgePage')
        assert pages and len(pages) == len(acknowledgements)
        page_values = [values[p['id']]['value'] for p in pages]
        assert [p['index'] for p in page_values] == list(range(len(pages)))
        snapshot = ''.join(p['jsonFragment'] for p in page_values)
        assert json.loads(snapshot) == proposal
        assert hashlib.sha256(snapshot.encode()).hexdigest() == page_values[0]['snapshotHash']
        for page, ack in zip(page_values, acknowledgements, strict=True):
            assert page['pageCount'] == len(pages) and page['proposalHash'] == proposal['proposalHash']
            assert hashlib.sha256(page['jsonFragment'].encode()).hexdigest() == page['fragmentHash']
            assert ack['args'][1] == {k: page[k] for k in ['session', 'index', 'nonce', 'fragmentHash']}
            assert values[ack['id']]['value'] == {'acknowledged': page['index'], 'approvalGranted': False}
        for index, file in enumerate(proposal['files']):
            loaded, delivered = one(actions[3 + index * 2], 'studio:changeset:review-action', 'readFile')
            confirmed, receipt = one(actions[4 + index * 2], 'studio:changeset:review-action', 'confirmFile')
            assert loaded['args'][1]['path'] == delivered['path'] == file['path']
            assert confirmed['args'][1] == {k: delivered[k] for k in ['session', 'path', 'nonce']}
            assert receipt == {'path': file['path'], 'confirmed': True, 'approvalGranted': False}
        _, complete = one(actions[-1], 'studio:changeset:review-action', 'complete')
        approved, approved_value = one(actions[-1], 'studio:changeset:review-action', 'approve')
        _, applied = one(actions[-1], 'studio:changeset:apply')
        assert approved['args'][1]['receipt'] == complete['receipt']
        assert complete['deliveredPages'] == len(pages) and complete['fileConfirmations'] == len(proposal['files'])
        assert complete['approvalGranted'] is False and approved_value['status'] == 'approved' and applied['status'] == 'applied'
        assert approved_value['proposalHash'] == applied['proposalHash'] == proposal['proposalHash']
        for kind in ['changeset.propose', 'changeset.approve', 'changeset.apply']:
            events = [e for e in transaction['events'] if e['action'] == kind and e['status'] == 'ok' and e['proposalHash'] == proposal['proposalHash']]
            assert len(events) == 1
            if kind == 'changeset.apply':
                assert events[0]['approvalAuthority']['kind'] == 'human'
    undo_actions = r['actions'][cursor:]
    assert len(undo_actions) == 24
    for t, u, a in zip(reversed(r['transactions']), r['undos'], undo_actions, strict=True):
        assert (t['cycle'], t['slot']) == (u['cycle'], u['slot']) == (a['cycle'], a['slot'])
        assert a['spec']['kind'] == 'undo' and u['restored'] == t['before']
        _, reply = one(a, 'studio:workspace:execute', 'history.undo')
        assert reply['changed'] and a['timing']['consoleAfter'].splitlines()[-1] == '[change] ' + reply['message']
    assert r['undos'][-1]['restored'] == r['initial']
    counts['freshSessions'] += 1
    counts['forward'] += len(r['transactions'])
    counts['undo'] += len(r['undos'])
    counts['actions'] += len(r['actions'])
    counts['completeIpcReplies'] += len(ends)
    cells.append({'preset': r['preset'], 'result': ref(cell['result']), 'journal': ref(folder / 'ipc.jsonl'), 'closed': ref(folder / 'observer-close.json'), 'compressedBytes': sum(unique_blobs.values()), 'rawReplyBytes': sum(e['bytes'] for e in ends.values())})

out = Path(tempfile.mkdtemp(prefix='observer-verified-', dir=path.parent.parent))
report = {'identity': 'r17-authoring-cost-observer-verification/1', 'status': 'SCOPED_BASELINE_AND_OBSERVER_PILOT_VERIFIED', 'matrix': ref(path), 'baseline': ref(baseline_path), 'counts': counts, 'cells': cells, 'verifier': ref(__file__), 'qualification': 'NOT_RUN', 'formalAdmission': False, 'remaining': 'Full per-slot8warm/100measured/3repetition matrix, independent cost verification and observer equivalence. This pilot only validates measurement plumbing and GUI source restoration; it does not close any original R17 case or formal dependency.'}
(out / 'verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'verification': ref(out / 'verification.json'), 'counts': counts}))
