"""Reconcile the native launcher regression; never claim full qualification."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads((ROOT / p).read_text(encoding='utf8'))


def digest(value):
    return hashlib.sha256(value.encode('utf8')).hexdigest() if value is not None else None


def ref(p):
    p = (ROOT / p).resolve()
    return dict(path=str(p), sha256=hashlib.sha256(p.read_bytes()).hexdigest())


def verify_bindings(value):
    for p, expected in {**value.get('hashes', {}), **value.get('artifactHashes', {})}.items():
        assert ref(p)['sha256'] == expected, p


def reconcile_wire(raw, lines, preset, seed):
    requests = [s for s in raw['samples'] if s['preset'] == preset and s['kind'] == 'request']
    assert len(lines) == len(requests) == 225
    values = []
    last_end = 0
    for index, (line, sample) in enumerate(zip(lines, requests), 1):
        reply = json.loads(line)
        assert reply['id'] == index and reply['jsonrpc'] == '2.0'
        assert not reply.get('error') and not reply['result'].get('isError')
        assert sample['status'] == 'PASS' and len((line + '\n').encode('utf8')) == sample['bytes']
        assert last_end <= sample['start'] <= sample['end']
        assert math.isclose(sample['ms'], sample['end'] - sample['start'], abs_tol=1e-7)
        last_end = sample['end']
        values.append(reply['result']['structuredContent'])
    state, cursor, applied, changes, grants = dict(seed['sourceHashes']), 0, [], set(), set()

    def take(name, phase):
        nonlocal cursor
        request, value = requests[cursor], values[cursor]
        cursor += 1
        assert request['name'] == name and request['phase'] == phase
        return request, value

    def files(value):
        rows = [(f['path'], f['beforeHash'], f['afterHash']) for f in value['files']]
        assert rows and len({r[0] for r in rows}) == len(rows)
        return sorted(rows)

    def query(phase):
        _, value = take('project.read_file', phase)
        assert value['path'] == 'scenes/main.game.json'
        assert digest(value['source']) == value['hash'] == state[value['path']]

    def change(phase, original=None):
        request, proposal = take('change.propose_rollback' if original else 'change.propose', phase)
        assert proposal['id'] not in changes and proposal['status'] == 'awaitingApproval'
        changes.add(proposal['id'])
        _, reviewed = take('change.read', phase)
        assert reviewed.get('version') != 'changeset-review/2', 'Paged profile needs complete reconstruction audit'
        assert reviewed['status'] == 'awaitingApproval' and reviewed['approval'] is None
        assert (reviewed['id'], reviewed['proposalHash']) == (proposal['id'], proposal['proposalHash'])
        assert files(reviewed) == files(proposal)
        for f in reviewed['files']:
            for side in ['before', 'after']:
                assert digest(f[side + 'Text']) == f[side + 'Hash']
        assert len(reviewed['operations']) == 1
        operation = reviewed['operations'][0]
        if original:
            assert request['slot'] == 0 and operation['command'] == 'change.rollback'
            assert operation['input'] == dict(id=original['id'], expectedProposalHash=original['proposalHash'])
            assert files(reviewed) == sorted((p, a, b) for p, b, a in files(original))
        else:
            assert operation['command'] == request['command']
        _, result = take('change.apply', phase)
        assert result['status'] == 'applied' and files(result) == files(reviewed)
        assert (result['id'], result['proposalHash']) == (reviewed['id'], reviewed['proposalHash'])
        authority = result['approval']['authority']
        assert authority['kind'] == 'codex' and authority['proposalHash'] == result['proposalHash']
        assert authority['grantId'] not in grants
        grants.add(authority['grantId'])
        for p, before, after in files(result):
            assert state.get(p) == before
            if after is None:
                state.pop(p, None)
            else:
                state[p] = after
        applied.append(result)
        return result

    query('cold')
    for phase, count in [('warm', 8), ('measured', 24)]:
        batch = []
        for _ in range(count):
            query(phase)
            batch.append(change(phase))
        for original in reversed(batch):
            change(phase, original)
        assert state == seed['sourceHashes'], 'Incomplete phase restoration'
    assert cursor == len(requests) and len(applied) == len(changes) == len(grants) == 64
    return applied


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--receipt', required=True)
    parser.add_argument('--prepared', required=True)
    args = parser.parse_args()
    gate, prepared = read(args.receipt), read(args.prepared)
    verify_bindings(gate)
    verify_bindings(prepared)
    assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert [c['id'] for c in gate['cases']] == [f'native-launcher-bundled-{p}-complete-phases-and-restoration' for p in ['2d', '3d', 'mixed']] + ['fixed-coverage-and-policy']
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    assert ref(args.prepared)['sha256'] == next(h for p, h in gate['hashes'].items() if (ROOT / p).resolve() == (ROOT / args.prepared).resolve())
    profile_path = 'docs/testing/R17-NATIVE-LAUNCHER-BASELINE-v1.json'
    profile, fixture = read(profile_path), read(read(profile_path)['fixture'])
    assert ref(profile['baselineActor']['path'])['sha256'] == profile['baselineActor']['sha256']
    raw_path = next(p for p in gate['artifactHashes'] if p.endswith('samples.json'))
    folder, raw = (ROOT / raw_path).parent, read(raw_path)
    pre = read(folder / 'preactor.json')
    assert pre['actorStarted'] is False and pre['mode'] == 'native-launcher-bundled'
    assert pre['runtimeVersions'] == prepared['runtimeVersions'] and pre['runtimeVersions']['electron']
    assert pre['reference'] == read(folder / 'reference-after.json')
    assert len(raw['journeys']) == 12 and all(j['operations'] == 8 for j in raw['journeys'])
    assert all(s['status'] == 'PASS' and math.isfinite(s['ms']) and s['ms'] >= 0 for s in raw['samples'])
    parent = ROOT / 'artifacts/engine-functional/r17-native-launcher-record'
    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
    cases, groups = [], []
    for preset in profile['presets']:
        seed = next(s for s in fixture['presets'] if s['preset'] == preset)
        launch = read(folder / (preset + '-wire.jsonl-launch.json'))
        app = Path(prepared['applicationRoot'])
        assert Path(launch['command']) == app / 'bin/aigame-mcp.exe'
        assert launch['args'] == ['--project', '.'] and Path(launch['cwd']) == folder / preset / 'mcp'
        assert type(launch['launcherPid']) is int and launch['launcherPid'] > 0
        assert launch['env']['AIGAME_STUDIO_NODE_RUNTIME'] == prepared['runtimeExecutable']
        assert Path(launch['env']['AIGAME_STUDIO_ENGINE_MCP_SERVER']) == app / 'dist/electron/engine-mcp/server.js'
        applied = reconcile_wire(raw, (folder / (preset + '-wire.jsonl')).read_text(encoding='utf8').splitlines(), preset, seed)
        root = folder / preset / 'mcp'
        actual = {p.relative_to(root).as_posix(): ref(p)['sha256'] for p in root.rglob('*') if p.is_file() and '.aigame' not in p.relative_to(root).parts}
        assert actual == seed['sourceHashes']
        audit = root / '.aigame/audit.jsonl'
        events = [json.loads(line) for line in audit.read_text(encoding='utf8').splitlines()]
        for result in applied:
            found = [e for e in events if e.get('action') == 'changeset.apply' and e.get('changeId') == result['id']]
            assert len(found) == 1 and found[0]['status'] == 'ok'
            event = found[0]
            assert event['proposalHash'] == event['approvalAuthority']['proposalHash'] == result['proposalHash']
            assert event['approvalAuthority']['kind'] == 'codex' and event['approvalHash'] == result['approval']['contentHash']
        copy = out / (preset + '-audit.jsonl')
        copy.write_bytes(audit.read_bytes())
        cases.append(dict(preset=preset, approvedChangesAndInverses=64, sourceRestored=True, launch=ref(folder / (preset + '-wire.jsonl-launch.json')), audit=ref(copy)))
        for phase, n in [('warm', 8), ('measured', 24)]:
            for kind in ['query', 'proposal', 'apply', 'forward', 'restore']:
                selected = [s for s in raw['samples'] if (s['preset'], s['phase'], s['kind']) == (preset, phase, kind)]
                assert len(selected) == n
                if kind != 'restore':
                    assert [(s['cycle'], s['slot']) for s in selected] == [(i // 8 + 1, i % 8 + 1) for i in range(n)]
                values = sorted(s['ms'] for s in selected)
                group = next(g for g in raw['groups'] if (g['preset'], g['phase'], g['kind']) == (preset, phase, kind))
                assert (group['n'], group['p50'], group['p95'], group['max'], group['exceedanceCount']) == (n, values[math.ceil(n * .5) - 1], values[math.ceil(n * .95) - 1], values[-1], sum(v > 1000 for v in values))
                groups.append(group)
    failure_path = 'artifacts/engine-functional/R17/P88-01-native-launcher-baseline/run-iFzXMM/result.json'
    failure = read(failure_path)
    snapshot = 'artifacts/engine-functional/R17/P88-01-native-launcher-baseline/run-iFzXMM/failed-preparation.mjs'
    assert failure['status'] == 'FAIL' and len(failure['failures']) == 4
    assert all('CHANGESET_PREVIEW_INPUT' in c['error'] for c in failure['failures'][:3])
    assert ref(snapshot)['sha256'] == next(h for p, h in failure['hashes'].items() if Path(p).name == 'prepare-r17-native-launcher-baseline.mjs')
    result = dict(identity='r17-native-launcher-record/1', status='NATIVE_LAUNCHER_BASELINE_RECONCILED',
                  receipt=ref(args.receipt), prepared=ref(args.prepared), profile=ref(profile_path), recorder=ref(Path(__file__)),
                  functional=dict(status='PASS_SCOPED', measuredForward=72, warmForward=24, approvedApplicationsIncludingInverse=192, cases=cases),
                  regression=dict(groups=groups, targetMs=1000, targetsWithinBudget=all(g['p95'] <= 1000 for g in groups if g['phase'] == 'measured')),
                  reference=pre['reference'], runtimeVersions=pre['runtimeVersions'], missingDimensions=profile['missingDimensions'],
                  preservedObserverFailure=dict(receipt=ref(failure_path), preparationSnapshot=ref(snapshot),
                      reason='A dist junction resolved compute-service module URLs into the old installation while proposal executables named the new bin. The product correctly rejected mismatched installed paths. Preparation now copies ordinary dist bytes and the existing compute guard; product path checks and original assertions remain unchanged.'),
                  qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48))
    target = out / 'record.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    sp = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
    (out / 'status-before.json').write_bytes(sp.read_bytes())
    status = read(sp)
    status['currentNativeLauncherBaseline'] = ref(target)
    sp.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(record=str(target), regressionTargetsWithinBudget=result['regression']['targetsWithinBudget'], formalProgress='33/48')))


if __name__ == '__main__':
    main()
