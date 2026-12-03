"""Audit real worker return/cancellation and unchanged source recovery assertions."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


bindings = {}


def bind(p, expected=None):
    h = sha(p)
    if expected is not None:
        assert h == expected, str(p)
    bindings[str(Path(p).resolve())] = h


paths = {
    'lifetime': 'artifacts/engine-functional/R17/P89-01-async-authoring-lifetime/run-jbf1Wj/result.json',
    'recovery': 'artifacts/engine-functional/R17/P88-01-source-recovery/run-5vwzc2/result.json',
    'static': 'artifacts/engine-functional/r17-async-authoring-verification/run-krr5j4x5/result.json',
}
gates = {k: read(v) for k, v in paths.items()}
raw = [read(p) for p in gates['lifetime']['artifactHashes']]
recovery = read(next(p for p in gates['recovery']['artifactHashes'] if p.endswith('observations.json')))
profile_path = 'docs/testing/R17-ASYNC-AUTHORING-LIFETIME-v1.json'
profile = read(profile_path)
fixture = read(profile['fixture'])
data = {'gates': gates, 'raw': raw, 'recovery': recovery}


def check(d):
    for name, count in [('lifetime', 9), ('recovery', 2)]:
        g = d['gates'][name]
        assert g['status'] == 'PASS' and len(g['cases']) == count
        assert all(c['status'] == 'PASS' for c in g['cases'])
        assert not g['failures'] and not g['skips'] and not g['changedInputs']
        assert g['qualification'] == 'NOT_RUN'
    assert len(d['raw']) == 9 and len(d['recovery']) == 9
    assert {(r['preset'], r['mode']) for r in d['raw']} == {(p, mode) for p in profile['presets'] for mode in ['cancel-building', 'stale-real-result', 'closed-real-result']}
    for r in d['raw']:
        assert not r.get('error') and r['qualification'] == 'NOT_RUN' and r['formalAdmission'] is False
        assert r['operation'] == next(p for p in fixture['inputs'] if p['preset'] == r['preset'])['cycles'][0]['operations'][7]
        assert r['before'] == next(p for p in fixture['presets'] if p['preset'] == r['preset'])['sourceHashes']
        assert r['rejectedProposalCount'] == 0 and r['rejectedAudit'] == ''
        assert r['scratchBefore'] == r['scratchAfter'] == r['finalScratch'] == []
        assert r['freshProposal']['status'] == 'awaitingApproval' and r['freshProposal']['approval'] is None
        events = [json.loads(line) for line in r['freshAudit'].splitlines()]
        assert len(events) == 1 and events[0]['action'] == 'changeset.propose' and events[0]['status'] == 'ok'
        assert events[0]['changeId'] == r['freshProposal']['id'] and events[0]['proposalHash'] == r['freshProposal']['proposalHash']
        if r['mode'] == 'cancel-building':
            assert 'building' in r['progress'] and r['closedConfirmed'] is True
            assert r['rejection']['code'] == 'CHANGESET_PREVIEW_CANCELLED'
            assert r['before'] == r['afterRejected'] == r['finalOldSource']
        else:
            assert r['realWorkerCompleted'] is True
            assert r['realCandidate']['status'] == 'awaitingApproval' and r['realCandidate']['approval'] is None
            assert r['afterBoundaryAction'] == r['afterRejected'] == r['finalOldSource']
            if r['mode'] == 'stale-real-result':
                assert r['rejection']['code'] == 'CHANGESET_BASE_CHANGED'
                assert {p for p in r['before'] if r['before'][p] != r['afterRejected'].get(p)} == {'scenes/main.game.json'}
                assert set(r['before']) == set(r['afterRejected'])
            else:
                assert r['rejection']['name'] == 'AbortError' and r['closedHandleRejectedAndConsumed'] is True
                assert r['before'] == r['afterRejected'] and r['nextBefore'] == r['finalNewSource']
    for preset in profile['presets']:
        rows = [r for r in d['recovery'] if r['preset'] == preset]
        assert len(rows) == 3
        owned = next(r for r in rows if r.get('mode') == 'recovered')
        conflict = next(r for r in rows if r.get('mode') == 'external-conflict')
        reopen = next(r for r in rows if 'reopenedRoot' in r)
        for r in [owned, conflict]:
            assert r['fault']['ready'] is True and r['fault']['pid'] > 0
            assert r['failure']['code'] == 'EPERM' and 'rename' in r['failure']['message']
            assert Path(r['fault']['path']) == Path(r['root']) / 'docs/recovery-second.txt'
        assert owned['exactOwnedBytesRestored'] is True
        assert conflict['sourceWritesAfterConflict'] == 0 and conflict['pendingPreserved'] is True
        assert reopen['localRulePreserved'] is True and reopen['currentSdkInstalled'] is True


check(data)
for name, path in paths.items():
    bind(path)
    if name == 'static':
        assert gates[name]['status'] == 'PASS' and len(gates[name]['checks']) == 2 and all(c['exitCode'] == 0 for c in gates[name]['checks'])
        for p, h in gates[name]['sources'].items():
            bind(p, h)
    else:
        for field in ['hashes', 'artifactHashes']:
            for p, h in gates[name][field].items():
                bind(p, h)
for r in raw:
    for path, h in r['finalOldSource'].items():
        bind(Path(r['root']) / path, h)
    if r['finalNewSource'] is not None:
        for path, h in r['finalNewSource'].items():
            bind(Path(r['nextRoot']) / path, h)
    if r['mode'] == 'stale-real-result':
        scene = read(Path(r['root']) / 'scenes/main.game.json')
        bus = next(c for o in scene['objects'] for c in o['components'] if c['id'] == 'fixture:audio-bus')
        assert bus['data']['volume'] == 0.625
    root = Path(r.get('nextRoot') or r['root'])
    path = root / '.aigame/local/changes' / (r['freshProposal']['id'].replace(':', '_') + '.json')
    bind(path)
    assert read(path)['status'] == 'awaitingApproval' and read(path)['approval'] is None
    audit_path = root / '.aigame/audit.jsonl'
    bind(audit_path)
    assert audit_path.read_text() == r['freshAudit']
    if r['mode'] == 'closed-real-result':
        assert not list((Path(r['root']) / '.aigame/local/changes').glob('*.json'))
        assert not (Path(r['root']) / '.aigame/audit.jsonl').exists()
old_fixture = read(profile['recoveryRegression']['fixture'])
assert old_fixture['version'] == 'r17-neutral-authoring-source/4'
assert fixture['version'] == 'r17-neutral-authoring-source/5'
for r in recovery:
    if 'mode' in r:
        root = Path(r['root'])
        first, second = root / 'docs/recovery-first.txt', root / 'docs/recovery-second.txt'
        pending = root / '.aigame/local/pending-workspace-transaction.json'
        if r['mode'] == 'recovered':
            assert first.read_text() == 'before first\n' and second.read_text() == 'before second\n' and not pending.exists()
        else:
            assert first.read_text() == 'after first\n' and second.read_text() == 'external edit\n'
            journal = read(pending)
            assert journal['phase'] == 'prepared' and len(journal['entry']['before']) == len(journal['entry']['after']) == 2
            bind(pending)
        bind(first)
        bind(second)
    else:
        instructions = Path(r['reopenedRoot']) / 'AGENTS.md'
        assert instructions.read_text().endswith('Local owner rule: retain neutral source boundaries.\n')
        bind(instructions)
        bind(Path(r['freshRoot']) / 'scripts/game-sdk.d.ts', sha('sdk/game-sdk/game-sdk.d.ts'))
bind('sdk/game-sdk/game-sdk.d.ts')
controls = []


def damage(name, fn):
    d = copy.deepcopy(data)
    fn(d)
    try:
        check(d)
    except (AssertionError, KeyError, StopIteration):
        controls.append({'id': name, 'rejected': True})
        return
    raise AssertionError('Accepted damaged evidence: ' + name)


damage('missing-case', lambda d: d['raw'].pop())
damage('worker-never-built', lambda d: d['raw'][0].update(progress=[]))
damage('close-unconfirmed', lambda d: d['raw'][0].update(closedConfirmed=False))
damage('stale-proposal-persisted', lambda d: d['raw'][1].update(rejectedProposalCount=1))
damage('leftover-scratch', lambda d: d['raw'][0].update(finalScratch=['unretired']))
damage('wrong-human-edit', lambda d: d['raw'][1]['afterRejected'].update({'AGENTS.md': '0' * 64}))
damage('new-project-source-mutated', lambda d: d['raw'][2]['finalNewSource'].update({'AGENTS.md': '0' * 64}))
damage('recovery-overwrites-external-edit', lambda d: next(r for r in d['recovery'] if r.get('mode') == 'external-conflict').update(sourceWritesAfterConflict=1))
damage('lock-not-acquired', lambda d: d['recovery'][0]['fault'].update(ready=False))
damage('hidden-skip', lambda d: d['gates']['lifetime']['skips'].append('required'))
damage('fabricated-performance', lambda d: d['gates']['recovery'].update(qualification='PASS'))
bind(__file__)
base = Path('artifacts/engine-functional/r17-async-authoring-record')
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = {
    'identity': profile['identity'], 'status': 'PASS_SCOPED_REAL_WORKER_AND_SOURCE_RECOVERY',
    'receipts': paths, 'scopedChecks': 11, 'negativeControls': controls,
    'coverage': {'presets': 3, 'realWorkerLifetimeCases': 9, 'actualPartialCommitFailures': 6, 'exactOwnedSourceRecoveries': 3, 'externalConflictRefusals': 3, 'originalReopenAndFreshInitializationPresets': 3},
    'observation': profile['observation'], 'dimensions': profile['dimensions'], 'limitations': profile['limitations'],
    'productChanges': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
    'formalProgress': '33/48; R16 3/6; R17 0/6', 'bindings': bindings,
}
(out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'checks': 11, 'negativeControls': len(controls), 'bindings': len(bindings)}))
