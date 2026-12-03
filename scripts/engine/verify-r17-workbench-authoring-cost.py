"""Independently verify full per-slot Workbench collection and distributions."""
import gzip
import hashlib
import json
import sys
import tempfile
from pathlib import Path
from r17_authoring_source_oracle import NAV, SCENE, digest, verify_transition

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
assert matrix['mode'] == 'FULL_PER_SLOT'
assert matrix['status'] == 'COLLECTED_FULL_MATRIX_REQUIRES_REVIEW'
assert not matrix['changedInputs'] and matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
for p, expected_digest in matrix['bindings'].items():
    assert sha(p) == expected_digest, p
for p, source in matrix['sources'].items():
    assert sha(source['path']) == source['sha256'] == matrix['bindings'][p]
profile_path = ROOT / 'docs/testing/R17-WORKBENCH-AUTHORING-COST-v2.json'
profile = read(profile_path)
assert matrix['profile'] == ref(profile_path)
contract_path = ROOT / profile['observerContract']
contract = read(contract_path)
assert sha(matrix['prerequisite']['path']) == matrix['prerequisite']['sha256']
prerequisite = read(matrix['prerequisite']['path'])
assert prerequisite['status'] == 'SCOPED_RENDERER_DELIVERY_BOUNDARY_VERIFIED'
assert prerequisite['coverage']['cells'] == 3 and prerequisite['coverage']['verifiedUndos'] == 648
for p, h in matrix['artifacts'].items():
    assert sha(p) == h, p
indexed = {Path(p).resolve() for p in matrix['artifacts']}
assert indexed == {p.resolve() for p in path.parent.rglob('*') if p.is_file() and p.resolve() != path}
fixture = read(ROOT / profile['fixture'])
assert [(c['repetition'], c['preset']) for c in matrix['cells']] == [(r, p) for r in profile['repetitions'] for p in profile['presets']]
coverage = {'cells': 0, 'forward': 0, 'verifiedUndos': 0, 'completeReplies': 0, 'unchangedConsoleUndos': 0, 'requiredSkips': 0, 'actions': 0, 'measuredGroups': 0}
reports = []
distributions = []
handler_groups = []
for cell in matrix['cells']:
    assert sha(cell['result']) == cell['sha256']
    r = read(cell['result'])
    folder = Path(cell['result']).parent
    assert r['status'] == 'PASS'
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

    def payload(i, decode=True):
        e = ends[i]
        p = Path(e['blob'])
        assert p.parent.resolve() == (folder / 'ipc-payloads').resolve()
        raw = gzip.decompress(p.read_bytes())
        assert len(raw) == e['bytes'] <= contract['limits']['singleReplyBytes']
        assert hashlib.sha256(raw).hexdigest() == e['sha256']
        # Every blob is decoded losslessly and hash/length checked. Avoid
        # materializing every repeated growing list during that byte check;
        # all review/proposal/apply/undo payloads are parsed at their call sites.
        assert raw.startswith(b'{"ok":true,')
        if not decode:
            return None
        reply = json.loads(raw)
        assert reply['ok'], (i, reply)
        return reply

    for i, end in ends.items():
        assert end['channel'] == starts[i]['channel'] and not end['threw']
        assert starts[i]['startedMs'] <= end['startedMs'] <= end['endedMs'] <= end['observerStartedMs'] <= end['observerEndedMs']
        if end['sha256'] not in checked:
            payload(i, decode=False)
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

    actions = r['actions']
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
    seed_texts = {p: (Path(seed['root']) / p).read_bytes().decode('utf8') for p in [SCENE, NAV]}
    assert all(digest(text) == seed['sourceHashes'][p] for p, text in seed_texts.items())
    assert len(r['transactions']) == 864 and len({t['proposal']['id'] for t in r['transactions']}) == 864

    def call(action, channel, method=None):
        found = [v for v in action['ipc'] if v['kind'] == 'start' and v['channel'] == channel and (method is None or v['args'][0] == method)]
        assert len(found) == 1, (action['spec']['kind'], channel, method)
        return found[0], payload(found[0]['id'])['value']

    batches = [(phase, batch, min(3, count - batch * 3)) for phase, count in [('warm', 8), ('measured', 100)] for batch in range((count + 2) // 3)]
    for phase, batch, cycle_count in batches:
        texts = seed_texts.copy()
        ts = [t for t in r['transactions'] if t['phase'] == phase and t['batch'] == batch]
        assert [(t['cycle'], t['slot']) for t in ts] == [(c, s) for c in range(cycle_count) for s in range(8)]
        assert all(t['ordinal'] == batch * 3 + t['cycle'] for t in ts)
        before = r['initial']
        for transaction in ts:
            assert transaction['before'] == before and transaction['after'] != before
            before = transaction['after']
            assert transaction['op'] == inputs[transaction['cycle']]['operations'][transaction['slot']]
            proposal = transaction['proposal']
            scoped = [a for a in actions if (a['phase'], a['batch'], a['cycle'], a['slot']) == (phase, batch, transaction['cycle'], transaction['slot']) and a['spec']['kind'] != 'undo']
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
                texts = verify_transition(transaction, r['preset'], texts, delivered)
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
        us = [u for u in r['undos'] if u['phase'] == phase and u['batch'] == batch]
        assert len(us) == len(ts)
        for t, u in zip(reversed(ts), us, strict=True):
            assert (t['cycle'], t['slot']) == (u['cycle'], u['slot'])
            assert u['restored'] == t['before']
        assert us[-1]['restored'] == r['initial']
    undo_actions = [a for a in actions if a['spec']['kind'] == 'undo']
    assert len(undo_actions) == len(r['undos'])
    unchanged = 0
    for i, action in enumerate(undo_actions):
        _, reply = call(action, 'studio:workspace:execute', 'history.undo')
        t = action['timing']
        assert reply['changed'] and t['consoleAfter'].splitlines()[-1] == '[change] ' + reply['message']
        assert t['beforeDelivery']['sequence'] == i and t['receipt']['sequence'] == i + 1
        receipt = {k: v for k, v in received[i].items() if k not in ['senderId', 'receivedInMainMs', 'kind', 'replyJson']}
        assert t['receipt'] == receipt
        assert t['rendererTimeOrigin'] == receipt['timeOrigin']
        assert t['startedMs'] <= receipt['startedMs'] <= receipt['receivedMs'] <= t['settledMs']
        assert t['endpoint'] == 'ACTUAL_REPLY_AND_VISIBLE_CONFIRMATION_NOT_NEW_DOM_MUTATION'
        assert t['consoleTextChanged'] == (t['consoleBefore'] != t['consoleAfter'])
        if not t['consoleTextChanged']:
            unchanged += 1
    assert len(r['undos']) == len(received) == r['deliveryAfter']['sequence'] == 864
    assert r['undos'][-1]['restored'] == r['initial']
    assert unchanged == 664
    assert len(actions) == profile['counts']['expectedActionsPerSession'] == 6048
    # The newest ordinary list must still carry every retained proposal.
    list_calls = [v for v in starts.values() if v['channel'] == 'studio:changeset:list']
    retained = payload(list_calls[-1]['id'])['value']
    assert len(retained) == 864
    assert {p['id'] for p in retained} == {t['proposal']['id'] for t in r['transactions']}
    assert all(p['status'] == 'applied' for p in retained)
    local = folder / 'project/.aigame/local'
    stored = [read(p) for p in (local / 'changes').glob('*.json')]
    assert len(stored) == 864 and {p['id'] for p in stored} == {p['id'] for p in retained}
    receipts = list((local / 'transaction-receipts').glob('*.json'))
    assert len(receipts) == 864
    by_id = {p['id']: p for p in stored}
    for transaction in r['transactions']:
        proposal = transaction['proposal']
        change = by_id[proposal['id']]
        assert change['status'] == 'applied' and change['proposalHash'] == proposal['proposalHash']
        receipt = read(local / 'transaction-receipts' / (change['transactionId'] + '.json'))
        assert receipt['identity']['id'] == change['transactionId']
        assert receipt['identity']['ownerId'] == proposal['id'] and receipt['identity']['purpose'] == 'apply'
        assert receipt['files'] == [{k: f[k] for k in ['path', 'beforeHash', 'afterHash']} for f in proposal['files']]
    # Ordinary edits after undo discard the old redo branch. This is the
    # product's normal history behavior; retained transaction receipts and
    # proposals must still contain all864transactions without observer pruning.
    history = read(local / 'workspace-history.json')
    assert history['cursor'] == 0 and len(history['entries']) == 8
    for phase, expected_count in [('warm', 8), ('measured', 100)]:
        for slot in range(8):
            for kind in profile['grouping']['kinds']:
                selected = [a for a in actions if a['phase'] == phase and a['slot'] == slot and a['spec']['kind'] == kind]
                assert len(selected) == expected_count
                assert sorted(a['ordinal'] for a in selected) == list(range(expected_count))
                assert all(a.get('fileOrdinal') == 0 for a in selected if kind in ['file', 'file-confirm'])
                variants = [sum(a['cycle'] == c for a in selected) for c in range(3)]
                assert variants == ([3, 3, 2] if phase == 'warm' else [34, 33, 33])
                metrics = {}
                endpoints = ['settledMs', 'firstAnimationFrameMs', 'secondAnimationFrameMs']
                for endpoint in endpoints + (['actualReplyMs'] if kind == 'undo' else []):
                    values_ms = sorted((a['timing']['receipt']['receivedMs'] if endpoint == 'actualReplyMs' else a['timing'][endpoint]) - a['timing']['startedMs'] for a in selected)
                    n = len(values_ms)
                    metrics[endpoint] = {'n': n, 'p50': values_ms[(n + 1) // 2 - 1], 'p95': values_ms[(95 * n + 99) // 100 - 1], 'max': values_ms[-1], 'aboveReference': sum(v > profile['referenceTargetMs'] for v in values_ms)}
                distributions.append({'preset': r['preset'], 'repetition': r['repetition'], 'phase': phase, 'slot': slot, 'kind': kind, 'fileOrdinal': 0 if kind in ['file', 'file-confirm'] else None, 'cycleStratumCounts': variants, 'exactPaths': sorted({a['path'] for a in selected if 'path' in a}), 'metrics': metrics})
    coverage['cells'] += 1
    coverage['forward'] += len(r['transactions'])
    coverage['verifiedUndos'] += len(received)
    coverage['completeReplies'] += len(ends)
    coverage['unchangedConsoleUndos'] += unchanged
    coverage['actions'] += len(actions)
    coverage['measuredGroups'] += 56
    grouped_calls = {}
    for action in actions:
        for invocation in action['ipc']:
            if invocation['kind'] != 'start':
                continue
            method = invocation['args'][0] if invocation['channel'] in ['studio:changeset:review-action', 'studio:workspace:execute'] else None
            key = (action['phase'], action['slot'], action['spec']['kind'], invocation['channel'], method)
            grouped_calls.setdefault(key, []).append(ends[invocation['id']])
    for (phase, slot, kind, channel, method), calls in grouped_calls.items():
        metrics = {}
        for name, begin, end in [('handlerMs', 'startedMs', 'endedMs'), ('observerPayloadMs', 'observerStartedMs', 'observerEndedMs')]:
            numbers = sorted(c[end] - c[begin] for c in calls)
            n = len(numbers)
            metrics[name] = {'n': n, 'p50': numbers[(n + 1) // 2 - 1], 'p95': numbers[(95 * n + 99) // 100 - 1], 'max': numbers[-1]}
        handler_groups.append({'preset': r['preset'], 'repetition': r['repetition'], 'phase': phase, 'slot': slot, 'action': kind, 'channel': channel, 'method': method, 'span': 'PENDING_REVIEW_WORKFLOW_NOT_ISOLATED_COMPUTATION' if channel == 'studio:changeset:request-approval' else 'HANDLER_WALL_INTERVAL', 'metrics': metrics})
    reports.append({'preset': r['preset'], 'repetition': r['repetition'], 'result': ref(cell['result']), 'journal': ref(folder / 'ipc.jsonl'), 'deliveries': ref(folder / 'renderer-delivery.jsonl'), 'observerClose': ref(folder / 'observer-close.json'), 'unchangedConsoleUndos': unchanged, 'rawReplyBytes': sum(e['bytes'] for e in ends.values()), 'compressedBytes': blob_bytes})

assert coverage['cells'] == 9 and coverage['forward'] == coverage['verifiedUndos'] == 7776
assert coverage['actions'] == 54432 and coverage['measuredGroups'] == 504
out = Path(tempfile.mkdtemp(prefix='cost-verified-', dir=path.parent.parent))
findings = [{k: d[k] for k in ['preset', 'repetition', 'slot', 'kind']} | {'endpoint': endpoint, **metric} for d in distributions if d['phase'] == 'measured' for endpoint, metric in d['metrics'].items() if metric['p95'] > profile['referenceTargetMs']]
report = {'identity': 'r17-workbench-authoring-cost-verification/2', 'status': 'SCOPED_FULL_COLLECTION_VERIFIED', 'matrix': ref(path), 'profile': ref(profile_path), 'contract': ref(contract_path), 'verifier': ref(__file__), 'coverage': coverage, 'cells': reports, 'distributions': distributions, 'handlerGroups': handler_groups, 'aboveReferenceP95': findings, 'qualification': 'NOT_RUN', 'formalAdmission': False, 'limitations': 'Complete IPC byte/hash verification for every unique lossless reply; semantic review of every proposal/page/ack/file-confirm/approval/apply/undo plus final full retained list. Renderer receipt, visible-content readiness and animation callbacks are separate observed endpoints. Handler/observer payload spans exclude final journal-record bookkeeping; total visible latency retains observation overhead. Observer equivalence, physical input/compositor and original full-case qualification remain pending; no overhead subtraction.'}
report['sourceOracle'] = ref(ROOT / 'scripts/engine/r17_authoring_source_oracle.py')
report['sourceOracleTransitions'] = coverage['forward']
(out / 'verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'verification': ref(out / 'verification.json'), 'coverage': coverage}))
