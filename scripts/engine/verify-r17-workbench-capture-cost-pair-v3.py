"""Verify common/full GUI capture pairing; never equate common with unobserved."""
import gzip
import hashlib
import json
import sys
import tempfile
from pathlib import Path
from r17_authoring_source_oracle import NAV, SCENE, digest, verify_transition
from r17_authoring_pair_source_oracle import verify_stored_transition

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
assert matrix['mode'] in ['PILOT', 'FULL_PER_SLOT_PAIR']
is_pilot = matrix['mode'] == 'PILOT'
assert matrix['status'] == ('COLLECTED_CAPTURE_PAIR_PILOT_REQUIRES_REVIEW' if is_pilot else 'COLLECTED_CAPTURE_PAIR_FULL_REQUIRES_REVIEW')
assert not matrix['changedInputs'] and matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
for p, expected_digest in matrix['bindings'].items():
    assert sha(p) == expected_digest, p
for p, source in matrix['sources'].items():
    assert sha(source['path']) == source['sha256'] == matrix['bindings'][p]
profile_path = ROOT / 'docs/testing/R17-WORKBENCH-CAPTURE-COST-PAIR-v3.json'
profile = read(profile_path)
assert matrix['profile'] == ref(profile_path)
contract_path = ROOT / profile['observerContract']
contract = read(contract_path)
full_ref = matrix['prerequisite']['fullCollection']
assert sha(full_ref['path']) == full_ref['sha256']
prerequisite = read(full_ref['path'])
assert prerequisite['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED'
assert prerequisite['coverage']['cells'] == 9 and prerequisite['coverage']['verifiedUndos'] == 7776
for key in ['matrix', 'profile', 'contract', 'verifier', 'sourceOracle']:
    assert ref(prerequisite[key]['path']) == prerequisite[key]
full_matrix = read(prerequisite['matrix']['path'])
assert full_matrix['status'] == 'COLLECTED_FULL_MATRIX_REQUIRES_REVIEW' and not full_matrix['changedInputs']
revision_ref = matrix['prerequisite']['productRevision']
assert revision_ref == profile['productRevision'] and ref(revision_ref['path']) == revision_ref
revision = read(revision_ref['path'])
assert revision['status'] == 'SCOPED_CURRENT_PRODUCT_REVISION_VERIFIED'
assert revision['historicalFullCollection'] == full_ref
assert revision['prepared'] == ref(ROOT / contract['prepared'])
for item in [revision['checker'], revision['historicalRevision'], *revision['evidence']]:
    assert ref(item['path']) == item
audit = read(revision['currentLongAudit']['path'])
long = read(audit['verification']['path'])
current_matrix = read(revision['currentLongMatrix']['path'])
production = read(revision['currentProductionAudit']['path'])
assert audit['status'] == 'SCOPED_REFRESH_AND_HISTORY_LONG_SESSION_VERIFIED'
assert long['status'] == 'SCOPED_LONG_SESSION_DIAGNOSTIC_VERIFIED'
assert long['coverage'] == {'cells': 1, 'forward': 864, 'verifiedUndos': 864, 'actions': 6048, 'requiredSkips': 0}
assert long['sourceRestored'] and long['normalClose']
assert long['incremental']['fullReads'] == 0 and long['snapshotWork']['actualProjections'] == 864
assert long['matrix'] == revision['currentLongMatrix'] and not current_matrix['changedInputs']
assert production['status'] == 'SCOPED_HISTORY_SINGLE_SNAPSHOT_IMPLEMENTATION_VERIFIED'
prepared = read(revision['prepared']['path'])
changes = {Path(c['path']).resolve(): c for c in revision['sourceChanges']}
assert len(changes) == 20
admitted_changes = 0
for p, expected_digest in full_matrix['bindings'].items():
    change = changes.get(Path(p).resolve())
    if change is None:
        assert sha(p) == expected_digest, p
        continue
    assert expected_digest == change['beforeSha256'] != change['afterSha256']
    assert sha(p) == change['afterSha256']
    assert ref(change['afterSnapshot']['path']) == change['afterSnapshot']
    assert change['afterSnapshot']['sha256'] == change['afterSha256']
    assert prepared['sources'][p] == current_matrix['bindings'][p] == production['production'][p] == change['afterSha256']
    admitted_changes += 1
assert admitted_changes == 20 and len(revision['addedSources']) == 9
for p, h in revision['addedSources'].items():
    assert p not in full_matrix['bindings']
    assert sha(p) == prepared['sources'][p] == current_matrix['bindings'][p] == h
for p, h in current_matrix['bindings'].items():
    assert sha(p) == h, p
if not is_pilot:
    pilot_ref = matrix['prerequisite']['pilot']
    assert sha(pilot_ref['path']) == pilot_ref['sha256']
    pilot_report = read(pilot_ref['path'])
    assert pilot_report['status'] == 'SCOPED_CAPTURE_PAIR_PILOT_VERIFIED'
    assert pilot_report['coverage']['cells'] == 6 and pilot_report['coverage']['verifiedUndos'] == 144
    for item in [pilot_report[k] for k in ['matrix', 'profile', 'contract', 'verifier']] + pilot_report['sourceOracles']:
        assert ref(item['path']) == item
    pilot_matrix = read(pilot_report['matrix']['path'])
    assert pilot_matrix['status'] == 'COLLECTED_CAPTURE_PAIR_PILOT_REQUIRES_REVIEW' and not pilot_matrix['changedInputs']
    for p, expected_digest in pilot_matrix['bindings'].items():
        assert sha(p) == expected_digest, p
reference = read(ROOT / profile['referenceProfile'])
phases = [('pilot', 3)] if is_pilot else [('warm', 8), ('measured', 100)]
expected_forward = 24 if is_pilot else 864
expected_actions = expected_forward * 7
expected_cells = 6 if is_pilot else 18
for p, h in matrix['artifacts'].items():
    assert sha(p) == h, p
indexed = {Path(p).resolve() for p in matrix['artifacts']}
assert indexed == {p.resolve() for p in path.parent.rglob('*') if p.is_file() and p.resolve() != path}
fixture = read(ROOT / profile['fixture'])
assert [(c['repetition'], c['preset'], c['captureMode']) for c in matrix['cells']] == [(r, p, mode) for r in ([1] if is_pilot else profile['repetitions']) for p in profile['presets'] for mode in (list(reversed(profile['modes'])) if r == 2 else profile['modes'])]
coverage = {'cells': 0, 'forward': 0, 'verifiedUndos': 0, 'completeReplies': 0, 'unchangedConsoleUndos': 0, 'requiredSkips': 0, 'actions': 0, 'measuredGroups': 0}
coverage.update(pilotGroups=0, fullCaptureCells=0, commonOnlyCells=0)
reports = []
source_arms = {}
distributions = []
handler_groups = []
for cell in matrix['cells']:
    assert sha(cell['result']) == cell['sha256']
    r = read(cell['result'])
    folder = Path(cell['result']).parent
    assert r['status'] == 'PASS'
    assert (r['repetition'], r['preset'], r['captureMode']) == (cell['repetition'], cell['preset'], cell['captureMode'])
    is_full = r['captureMode'] == 'full'
    assert r['captureMode'] in profile['modes']
    assert r['applicationExit'] == {'code': 0, 'signal': None}
    assert not r['forcedCleanup'] and not r.get('cleanupError') and r['projectClose']['ok']
    assert not (folder / 'observer-error.json').exists()
    close = read(folder / 'observer-close.json')
    assert close['status'] == 'CLOSED' and close['captureMode'] == r['captureMode']
    if not is_full:
        assert close['calls'] == close['persistedBytes'] == 0
        assert not (folder / 'ipc.jsonl').exists() and not list((folder / 'ipc-payloads').glob('*'))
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
    journal = lines(folder / 'ipc.jsonl') if is_full else []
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
    if is_full:
        assert len(ordinary_undos) == len(received)
    for index, (actual, invocation) in enumerate(zip(received, invoked, strict=True)):
        assert actual['senderId'] == invocation['senderId'] == ready[0]['senderId']
        assert actual['channel'] == invocation['channel'] == 'studio:workspace:execute'
        assert actual['args'] == invocation['args'] and actual['args'][0] == 'history.undo'
        assert invocation['timeOrigin'] == actual['timeOrigin'] == ready[0]['timeOrigin']
        assert actual['startedMs'] == invocation['startedMs'] <= actual['receivedMs']
        assert actual['ok'] and actual['changed'] and actual['command'] == 'history.undo'
        raw = actual['replyJson'].encode('utf8')
        wrapper = json.loads(raw)
        assert wrapper['ok']
        result = wrapper['value']
        assert result['message'] == actual['message'] and result['changed'] and result['command'] == 'history.undo'
        if is_full:
            ordinary = ordinary_undos[index]
            assert actual['args'] == ordinary['args']
            assert hashlib.sha256(raw).hexdigest() == ends[ordinary['id']]['sha256']

    actions = r['actions']
    if not is_full:
        assert all(a['ipc'] == [] for a in actions)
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
    assert len(r['transactions']) == expected_forward and len({t['proposal']['id'] for t in r['transactions']}) == expected_forward

    def call(action, channel, method=None):
        found = [v for v in action['ipc'] if v['kind'] == 'start' and v['channel'] == channel and (method is None or v['args'][0] == method)]
        assert len(found) == 1, (action['spec']['kind'], channel, method)
        return found[0], payload(found[0]['id'])['value']

    batches = [(phase, batch, min(3, count - batch * 3)) for phase, count in phases for batch in range((count + 2) // 3)]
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
            assert scoped[0]['timing']['reply']['ok'] and scoped[0]['timing']['reply']['value'] == proposal
            assert scoped[0]['spec']['input']['operations'] == [transaction['op']]
            local = folder / 'project/.aigame/local'
            stored_path = local / 'changes' / (proposal['id'].replace(':', '_') + '.json')
            assert Path(transaction['storedProposal']['path']).resolve() == stored_path.resolve()
            assert ref(stored_path) == transaction['storedProposal']
            stored_proposal = read(stored_path)
            receipt_path = local / 'transaction-receipts' / (stored_proposal['transactionId'] + '.json')
            assert receipt_path.parent.resolve() == (local / 'transaction-receipts').resolve()
            assert Path(transaction['transactionReceipt']['path']).resolve() == receipt_path.resolve()
            assert ref(receipt_path) == transaction['transactionReceipt']
            texts_before = texts
            texts = verify_stored_transition(transaction, r['preset'], texts, stored_proposal, read(receipt_path))
            if is_full:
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
                    assert verify_transition(transaction, r['preset'], texts_before, delivered) == texts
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
        if is_full:
            _, reply = call(action, 'studio:workspace:execute', 'history.undo')
        else:
            reply = json.loads(received[i]['replyJson'])['value']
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
    assert len(r['undos']) == len(received) == r['deliveryAfter']['sequence'] == expected_forward
    assert r['undos'][-1]['restored'] == r['initial']
    assert unchanged == max(0, expected_forward - 200)
    assert len(actions) == expected_actions
    local = folder / 'project/.aigame/local'
    stored = [read(p) for p in (local / 'changes').glob('*.json')]
    assert len(stored) == expected_forward
    assert {p['id'] for p in stored} == {t['proposal']['id'] for t in r['transactions']}
    assert all(p['status'] == 'applied' for p in stored)
    if is_full:
        first_proposal = min(v['startedMs'] for v in starts.values() if v['channel'] == 'studio:changeset:propose')
        list_calls = [v for v in starts.values() if v['channel'] == 'studio:changeset:list']
        selected_calls = [v for v in starts.values() if v['channel'] == 'studio:changeset:read-selected']
        assert list_calls and selected_calls
        assert all(ends[v['id']]['endedMs'] < first_proposal for v in list_calls)
        retained = {}
        durable = {p['id']: p for p in stored}
        for call_record in sorted(list_calls + selected_calls, key=lambda v: ends[v['id']]['endedMs']):
            values = payload(call_record['id'])['value']
            if call_record['channel'] == 'studio:changeset:list':
                assert values == []
                retained = {}
                continue
            request = call_record['args'][0]
            assert Path(request['projectRoot']).resolve() == (folder / 'project').resolve()
            ids = request['ids']
            assert 0 < len(ids) <= 64 and len(set(ids)) == len(ids)
            assert len(values) == len(ids) and {v['id'] for v in values} == set(ids)
            for value in values:
                proposal = value['change']
                assert proposal is not None and value['id'] == proposal['id']
                expected = durable[value['id']]
                assert proposal['proposalHash'] == expected['proposalHash']
                retained[value['id']] = proposal
        assert len(retained) == expected_forward and set(retained) == set(durable)
        assert all(p['status'] == 'applied' for p in retained.values())
        for id, proposal in retained.items():
            assert proposal['files'] == durable[id]['files']
    receipts = list((local / 'transaction-receipts').glob('*.json'))
    assert len(receipts) == expected_forward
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
    # proposals must still contain every transaction without observer pruning.
    history = read(local / 'workspace-history.json')
    assert history['cursor'] == 0 and len(history['entries']) == (24 if is_pilot else 8)
    project = folder / 'project'
    final_source = {p.relative_to(project).as_posix(): sha(p) for p in project.rglob('*') if p.is_file() and '.aigame' not in p.relative_to(project).parts}
    assert final_source == r['initial']
    for phase, expected_count in phases:
        for slot in range(8):
            for kind in reference['grouping']['kinds']:
                selected = [a for a in actions if a['phase'] == phase and a['slot'] == slot and a['spec']['kind'] == kind]
                assert len(selected) == expected_count
                assert sorted(a['ordinal'] for a in selected) == list(range(expected_count))
                assert all(a.get('fileOrdinal') == 0 for a in selected if kind in ['file', 'file-confirm'])
                variants = [sum(a['cycle'] == c for a in selected) for c in range(3)]
                assert variants == ([1, 1, 1] if phase == 'pilot' else [3, 3, 2] if phase == 'warm' else [34, 33, 33])
                metrics = {}
                endpoints = ['settledMs', 'firstAnimationFrameMs', 'secondAnimationFrameMs']
                for endpoint in endpoints + (['actualReplyMs'] if kind == 'undo' else []):
                    values_ms = sorted((a['timing']['receipt']['receivedMs'] if endpoint == 'actualReplyMs' else a['timing'][endpoint]) - a['timing']['startedMs'] for a in selected)
                    n = len(values_ms)
                    metrics[endpoint] = {'n': n, 'p50': values_ms[(n + 1) // 2 - 1], 'p95': values_ms[(95 * n + 99) // 100 - 1], 'max': values_ms[-1], 'aboveReference': sum(v > profile['referenceTargetMs'] for v in values_ms)}
                distributions.append({'preset': r['preset'], 'repetition': r['repetition'], 'captureMode': r['captureMode'], 'phase': phase, 'slot': slot, 'kind': kind, 'fileOrdinal': 0 if kind in ['file', 'file-confirm'] else None, 'cycleStratumCounts': variants, 'exactPaths': sorted({a['path'] for a in selected if 'path' in a}), 'metrics': metrics})
    coverage['cells'] += 1
    coverage['forward'] += len(r['transactions'])
    coverage['verifiedUndos'] += len(received)
    coverage['completeReplies'] += len(ends)
    coverage['unchangedConsoleUndos'] += unchanged
    coverage['actions'] += len(actions)
    coverage['measuredGroups'] += 0 if is_pilot else 56
    coverage['pilotGroups'] += 56 if is_pilot else 0
    coverage['fullCaptureCells' if is_full else 'commonOnlyCells'] += 1
    source_arms[(r['preset'], r['repetition'], r['captureMode'])] = {'transactions': [{k: t[k] for k in ['phase', 'ordinal', 'slot', 'op', 'before', 'after']} for t in r['transactions']], 'undos': [{k: u[k] for k in ['phase', 'ordinal', 'slot', 'restored']} for u in r['undos']]} 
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
        handler_groups.append({'preset': r['preset'], 'repetition': r['repetition'], 'captureMode': r['captureMode'], 'phase': phase, 'slot': slot, 'action': kind, 'channel': channel, 'method': method, 'span': 'PENDING_REVIEW_WORKFLOW_NOT_ISOLATED_COMPUTATION' if channel == 'studio:changeset:request-approval' else 'HANDLER_WALL_INTERVAL', 'metrics': metrics})
    reports.append({'preset': r['preset'], 'repetition': r['repetition'], 'captureMode': r['captureMode'], 'result': ref(cell['result']), 'journal': ref(folder / 'ipc.jsonl') if is_full else None, 'deliveries': ref(folder / 'renderer-delivery.jsonl'), 'observerClose': ref(folder / 'observer-close.json'), 'unchangedConsoleUndos': unchanged, 'capturedMainReplyBytes': sum(e['bytes'] for e in ends.values()), 'compressedBytes': blob_bytes})

assert coverage['cells'] == expected_cells
assert coverage['forward'] == coverage['verifiedUndos'] == expected_cells * expected_forward
assert coverage['actions'] == expected_cells * expected_actions
assert coverage['measuredGroups'] == (0 if is_pilot else 1008)
assert coverage['pilotGroups'] == (336 if is_pilot else 0)
assert coverage['fullCaptureCells'] == coverage['commonOnlyCells'] == expected_cells // 2
source_pairs = []
for repetition in ([1] if is_pilot else profile['repetitions']):
    for preset in profile['presets']:
        common = source_arms[(preset, repetition, 'common')]
        full = source_arms[(preset, repetition, 'full')]
        assert common == full
        source_pairs.append({'preset': preset, 'repetition': repetition, 'forward': len(common['transactions']), 'undos': len(common['undos']), 'result': 'EXACT_SOURCE_AND_OPERATION_EQUIVALENCE'})
paired = []
for common in [d for d in distributions if d['captureMode'] == 'common']:
    full = next(d for d in distributions if d['captureMode'] == 'full' and all(d[k] == common[k] for k in ['preset', 'repetition', 'phase', 'slot', 'kind']))
    assert common['exactPaths'] == full['exactPaths'] and common['cycleStratumCounts'] == full['cycleStratumCounts']
    for endpoint, base_metric in common['metrics'].items():
        observed = full['metrics'][endpoint]
        assert observed['n'] == base_metric['n']
        paired.append({k: common[k] for k in ['preset', 'repetition', 'phase', 'slot', 'kind']} | {'endpoint': endpoint, 'nPerArm': base_metric['n'], 'common': base_metric, 'full': observed, 'fullMinusCommonP50': observed['p50'] - base_metric['p50'], 'fullMinusCommonP95': observed['p95'] - base_metric['p95'], 'p95Ratio': observed['p95'] / base_metric['p95'] if base_metric['p95'] else None})
findings = [{k: d[k] for k in ['preset', 'repetition', 'captureMode', 'slot', 'kind']} | {'endpoint': endpoint, **metric} for d in distributions if d['phase'] == 'measured' for endpoint, metric in d['metrics'].items() if metric['p95'] > profile['referenceTargetMs']]
out = Path(tempfile.mkdtemp(prefix='pilot-verified-' if is_pilot else 'pair-verified-', dir=path.parent.parent))
report = {'identity': 'r17-workbench-capture-cost-pair-verification/3', 'status': 'SCOPED_CAPTURE_PAIR_PILOT_VERIFIED' if is_pilot else 'SCOPED_CAPTURE_PAIR_COLLECTION_VERIFIED', 'matrix': ref(path), 'profile': ref(profile_path), 'contract': ref(contract_path), 'verifier': ref(__file__), 'sourceOracles': [ref(ROOT / 'scripts/engine/r17_authoring_source_oracle.py'), ref(ROOT / 'scripts/engine/r17_authoring_pair_source_oracle.py')], 'coverage': coverage, 'cells': reports, 'sourcePairs': source_pairs, 'distributions': distributions, 'handlerGroups': handler_groups, 'pairedDescriptiveMetrics': paired, 'aboveReferenceP95': findings, 'qualification': 'NOT_RUN', 'formalAdmission': False, 'limitations': 'Both arms retain the same renderer receipt, geometry, animation callbacks and evidence/source checks. Common is not unobserved and has no selected-handler IPC transcript; its ordinary durable source/approval/transaction records are independently checked, not fabricated delivery replies. Full additionally verifies every captured complete main reply and complete review protocol. State equivalence is exact addressed source/operation/undo equivalence, not solver, external-I/O or physical input/compositor equivalence. Paired quantile differences are descriptive; no causal subtraction, statistical equivalence margin, pure CPU cost or whole-case qualification. Pilot has3samples per slot/kind and does not establish long-history or performance qualification.'}
(out / 'verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'verification': ref(out / 'verification.json'), 'coverage': coverage}))
