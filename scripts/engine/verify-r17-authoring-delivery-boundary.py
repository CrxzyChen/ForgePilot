"""Verify actual command delivery, visible feedback and the retained v1 failure."""
import gzip
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
lines = lambda p: [json.loads(s) for s in Path(p).read_text(encoding='utf8').splitlines()]


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(p):
    return {'path': str(Path(p).resolve()), 'sha256': sha(p)}


path = Path(sys.argv[1]).resolve()
matrix = read(path)
is_baseline = matrix['mode'] == 'BOUNDARY_BASELINE'
assert matrix['mode'] in ['BOUNDARY_BASELINE', 'BOUNDARY_CURRENT']
assert matrix['status'] == ('FAIL' if is_baseline else 'COLLECTED_BOUNDARY_REQUIRES_REVIEW')
assert not matrix['changedInputs'] and matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
for p, digest in matrix['bindings'].items():
    assert sha(p) == digest, p
for p, source in matrix['sources'].items():
    assert sha(source['path']) == source['sha256'] == matrix['bindings'][p]
contract_path = ROOT / 'docs/testing/R17-WORKBENCH-AUTHORING-COST-OBSERVER-v2.json'
contract = read(contract_path)
profile = read(ROOT / contract['profile'])
fixture = read(ROOT / profile['fixture'])
expected_presets = contract['boundary']['baselinePresets' if is_baseline else 'presets']
assert [c['preset'] for c in matrix['cells']] == expected_presets
coverage = {'cells': 0, 'forward': 0, 'verifiedUndos': 0, 'completeReplies': 0, 'unchangedConsoleUndos': 0, 'requiredSkips': 0}
reports = []
for cell in matrix['cells']:
    assert sha(cell['result']) == cell['sha256']
    r = read(cell['result'])
    folder = Path(cell['result']).parent
    assert r['status'] == ('FAIL' if is_baseline else 'PASS')
    assert r['applicationExit'] == {'code': 0, 'signal': None}
    assert not r['forcedCleanup'] and not r.get('cleanupError') and r['projectClose']['ok']
    assert not (folder / 'observer-error.json').exists()
    close = read(folder / 'observer-close.json')
    assert close['status'] == 'CLOSED'
    registrations = lines(folder / 'preload-registrations.jsonl')
    assert registrations and all(any(p['id'] == v['id'] and p['type'] == 'frame' and p['filePath'].endswith('r17-authoring-delivery-preload.cjs') for p in v['preloads']) for v in registrations)
    deliveries = lines(folder / 'renderer-delivery.jsonl')
    ready = [d for d in deliveries if d['kind'] == 'ready']
    assert len(ready) == 1 and ready[0]['sandboxed'] and ready[0]['contextIsolated']
    received = [d for d in deliveries if d['kind'] == 'end']
    invoked = [d for d in deliveries if d['kind'] == 'start']
    assert len(deliveries) == 1 + 2 * len(received)
    assert [d['sequence'] for d in received] == [d['sequence'] for d in invoked] == list(range(1, len(received) + 1))
    assert close['deliveryBytes'] == (folder / 'renderer-delivery.jsonl').stat().st_size
    journal = lines(folder / 'ipc.jsonl')
    starts = {v['id']: v for v in journal if v['kind'] == 'start'}
    ends = {v['id']: v for v in journal if v['kind'] == 'end'}
    assert sorted(starts) == sorted(ends) == list(range(len(starts)))
    assert len(journal) == len(starts) * 2 and close['calls'] == len(starts)
    checked = set()

    def payload(i):
        e = ends[i]
        p = Path(e['blob'])
        assert p.parent.resolve() == (folder / 'ipc-payloads').resolve()
        raw = gzip.decompress(p.read_bytes())
        assert len(raw) == e['bytes'] <= contract['limits']['singleReplyBytes']
        assert hashlib.sha256(raw).hexdigest() == e['sha256']
        reply = json.loads(raw)
        assert reply['ok'], (i, reply)
        return reply

    for i, end in ends.items():
        assert end['channel'] == starts[i]['channel'] and not end['threw']
        assert starts[i]['startedMs'] <= end['startedMs'] <= end['endedMs'] <= end['observerStartedMs'] <= end['observerEndedMs']
        if end['sha256'] not in checked:
            payload(i)
            checked.add(end['sha256'])
    blob_bytes = sum(p.stat().st_size for p in (folder / 'ipc-payloads').glob('*.json.gz'))
    assert blob_bytes == close['persistedBytes'] <= contract['limits']['compressedRepliesBytes']
    ordinary_undos = [v for v in starts.values() if v['channel'] == 'studio:workspace:execute' and v['args'][0] == 'history.undo']
    assert len(ordinary_undos) == len(received)
    for actual, invocation, ordinary in zip(received, invoked, ordinary_undos, strict=True):
        assert actual['senderId'] == invocation['senderId'] == ready[0]['senderId']
        assert actual['channel'] == ordinary['channel'] == invocation['channel']
        assert actual['args'] == ordinary['args'] == invocation['args']
        assert invocation['timeOrigin'] == actual['timeOrigin'] == ready[0]['timeOrigin']
        assert actual['startedMs'] == invocation['startedMs'] <= actual['receivedMs']
        assert actual['ok'] and actual['changed'] and actual['command'] == 'history.undo'
        raw = actual['replyJson'].encode('utf8')
        assert hashlib.sha256(raw).hexdigest() == ends[ordinary['id']]['sha256']
        result = json.loads(raw)['value']
        assert result['message'] == actual['message'] and result['changed']

    actions = r['actions'][:-1] if is_baseline else r['actions']
    assert lines(folder / 'actions.jsonl') == actions
    assert lines(folder / 'transactions.jsonl') == r['transactions']
    assert lines(folder / 'undos.jsonl') == r['undos']
    assert len(lines(folder / 'action-starts.jsonl')) == len(r['actions'])
    geometry = r['geometryControls']
    assert geometry['visible']['fullyVisible'] and geometry['visible']['hit']
    assert not geometry['clipped']['fullyVisible']
    assert geometry['escaped']['fullyVisible'] and geometry['escaped']['hit'] and geometry['rejected']
    previous = -1
    for action in actions:
        t = action['timing']
        assert action['status'] == 'PASS' and t['error'] == '' and t['visibility'] == 'visible'
        assert previous <= t['startedMs'] <= t['settledMs'] <= t['firstAnimationFrameMs'] <= t['secondAnimationFrameMs']
        previous = t['secondAnimationFrameMs']
        for g in [t['resultGeometry']] + ([t['buttonGeometry']] if action['spec'].get('button') else []):
            assert g['fullyVisible'] and g['hit']
            box, clip = g['rect'], g['clip']
            assert box['width'] > 0 and box['height'] > 0
            assert clip['left'] <= box['left'] < box['right'] <= clip['right']
            assert clip['top'] <= box['top'] < box['bottom'] <= clip['bottom']
        for record in action['ipc']:
            assert record == (starts if record['kind'] == 'start' else ends)[record['id']]
    seed = next(p for p in fixture['presets'] if p['preset'] == r['preset'])
    inputs = next(p for p in fixture['inputs'] if p['preset'] == r['preset'])['cycles']
    assert r['initial'] == seed['sourceHashes']
    assert len(r['transactions']) == 216 and len({t['proposal']['id'] for t in r['transactions']}) == 216

    def call(action, channel, method=None):
        found = [v for v in action['ipc'] if v['kind'] == 'start' and v['channel'] == channel and (method is None or v['args'][0] == method)]
        assert len(found) == 1, (action['spec']['kind'], channel, method)
        return found[0], payload(found[0]['id'])['value']

    for batch in range(9):
        ts = [t for t in r['transactions'] if t['batch'] == batch]
        assert [(t['cycle'], t['slot']) for t in ts] == [(c, s) for c in range(3) for s in range(8)]
        before = r['initial']
        for transaction in ts:
            assert transaction['before'] == before and transaction['after'] != before
            before = transaction['after']
            assert transaction['op'] == inputs[transaction['cycle']]['operations'][transaction['slot']]
            proposal = transaction['proposal']
            scoped = [a for a in actions if (a['batch'], a['cycle'], a['slot']) == (batch, transaction['cycle'], transaction['slot']) and a['spec']['kind'] != 'undo']
            assert [a['spec']['kind'] for a in scoped] == ['propose', 'metadata', 'metadata-confirm'] + ['file', 'file-confirm'] * len(proposal['files']) + ['approve']
            _, actual = call(scoped[0], 'studio:changeset:propose')
            assert actual == proposal
            request, approved = call(scoped[1], 'studio:changeset:request-approval')
            assert request['args'][0] == proposal['id'] and approved['status'] == 'approved'
            pages = [v for v in scoped[1]['ipc'] if v['kind'] == 'start' and v['channel'] == 'studio:changeset:review-action' and v['args'][0] == 'page']
            acknowledgements = [v for v in scoped[1]['ipc'] if v['kind'] == 'start' and v['channel'] == 'studio:changeset:review-action' and v['args'][0] == 'acknowledgePage']
            assert pages and len(pages) == len(acknowledgements)
            fragments = []
            for index, (page_call, ack_call) in enumerate(zip(pages, acknowledgements, strict=True)):
                page, ack = payload(page_call['id'])['value'], payload(ack_call['id'])['value']
                assert page['index'] == index and page['pageCount'] == len(pages)
                assert hashlib.sha256(page['jsonFragment'].encode()).hexdigest() == page['fragmentHash']
                assert ack_call['args'][1] == {k: page[k] for k in ['session', 'index', 'nonce', 'fragmentHash']}
                assert ack == {'acknowledged': index, 'approvalGranted': False}
                fragments.append(page['jsonFragment'])
            assert json.loads(''.join(fragments)) == proposal
            assert hashlib.sha256(''.join(fragments).encode()).hexdigest() == page['snapshotHash']
            for index, file in enumerate(proposal['files']):
                assert transaction['before'].get(file['path']) == file['beforeHash'] and transaction['after'].get(file['path']) == file['afterHash']
                _, delivered = call(scoped[3 + index * 2], 'studio:changeset:review-action', 'readFile')
                confirmed, confirmed_value = call(scoped[4 + index * 2], 'studio:changeset:review-action', 'confirmFile')
                assert delivered['path'] == file['path'] and confirmed['args'][1] == {k: delivered[k] for k in ['session', 'path', 'nonce']}
                assert confirmed_value == {'path': file['path'], 'confirmed': True, 'approvalGranted': False}
            _, complete = call(scoped[-1], 'studio:changeset:review-action', 'complete')
            approved_call, approved = call(scoped[-1], 'studio:changeset:review-action', 'approve')
            _, applied = call(scoped[-1], 'studio:changeset:apply')
            assert complete['approvalGranted'] is False and complete['fileConfirmations'] == len(proposal['files']) and complete['deliveredPages'] == len(pages)
            assert approved_call['args'][1]['receipt'] == complete['receipt']
            assert approved['status'] == 'approved' and applied['status'] == 'applied'
            assert approved['proposalHash'] == applied['proposalHash'] == proposal['proposalHash']
            for kind in ['changeset.propose', 'changeset.approve', 'changeset.apply']:
                events = [e for e in transaction['events'] if e['action'] == kind and e['status'] == 'ok' and e['proposalHash'] == proposal['proposalHash']]
                assert len(events) == 1
                if kind == 'changeset.apply':
                    assert events[0]['approvalAuthority']['kind'] == 'human'
        us = [u for u in r['undos'] if u['batch'] == batch]
        for t, u in zip(reversed(ts), us):
            assert (t['cycle'], t['slot']) == (u['cycle'], u['slot'])
            assert u['restored'] == t['before']
        if len(us) == 24:
            assert us[-1]['restored'] == r['initial']
        else:
            assert is_baseline and batch == 8 and len(us) == 8
    undo_actions = [a for a in actions if a['spec']['kind'] == 'undo']
    assert len(undo_actions) == len(r['undos'])
    unchanged = 0
    for i, action in enumerate(undo_actions):
        _, reply = call(action, 'studio:workspace:execute', 'history.undo')
        t = action['timing']
        assert reply['changed'] and t['consoleAfter'].splitlines()[-1] == '[change] ' + reply['message']
        if not is_baseline:
            assert t['beforeDelivery']['sequence'] == i and t['receipt']['sequence'] == i + 1
            receipt = {k: v for k, v in received[i].items() if k not in ['senderId', 'receivedInMainMs', 'kind', 'replyJson']}
            assert t['receipt'] == receipt
            assert t['rendererTimeOrigin'] == receipt['timeOrigin']
            assert t['startedMs'] <= receipt['startedMs'] <= receipt['receivedMs'] <= t['settledMs']
            assert t['endpoint'] == 'ACTUAL_REPLY_AND_VISIBLE_CONFIRMATION_NOT_NEW_DOM_MUTATION'
            assert t['consoleTextChanged'] == (t['consoleBefore'] != t['consoleAfter'])
            if not t['consoleTextChanged']:
                unchanged += 1
    if is_baseline:
        assert len(r['undos']) == 200 and len(received) == 201
        assert r['actions'][-1]['spec']['kind'] == 'undo' and r['actions'][-1]['status'] == 'STARTED'
        assert 'Authoring endpoint timeout undo' in r['error']
        assert r['failureSource'] == r['failedUndoExpectedBefore']
        assert r['deliveryAtFailure']['sequence'] == r['deliveryAtFailure']['last']['sequence'] == 201
        assert r['consoleAtFailure'] == undo_actions[-1]['timing']['consoleAfter']
        assert r['consoleAtFailure'].splitlines() == ['[change] ' + received[-1]['message']] * 200
    else:
        assert len(r['undos']) == len(received) == r['deliveryAfter']['sequence'] == 216
        assert r['undos'][-1]['restored'] == r['initial']
        assert unchanged == 16
    coverage['cells'] += 1
    coverage['forward'] += len(r['transactions'])
    coverage['verifiedUndos'] += len(received)
    coverage['completeReplies'] += len(ends)
    coverage['unchangedConsoleUndos'] += unchanged
    reports.append({'preset': r['preset'], 'result': ref(cell['result']), 'journal': ref(folder / 'ipc.jsonl'), 'deliveries': ref(folder / 'renderer-delivery.jsonl'), 'observerClose': ref(folder / 'observer-close.json'), 'unchangedConsoleUndos': unchanged, 'rawReplyBytes': sum(e['bytes'] for e in ends.values()), 'compressedBytes': blob_bytes})

out = Path(tempfile.mkdtemp(prefix='delivery-boundary-verified-', dir=path.parent.parent))
report = {'identity': 'r17-authoring-delivery-boundary-verification/1', 'status': 'ORIGINAL_OBSERVER_AMBIGUITY_CONFIRMED' if is_baseline else 'SCOPED_RENDERER_DELIVERY_BOUNDARY_VERIFIED', 'matrix': ref(path), 'contract': ref(contract_path), 'verifier': ref(__file__), 'coverage': coverage, 'cells': reports, 'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'verification': ref(out / 'verification.json'), 'coverage': coverage}))
