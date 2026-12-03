"""Review current bounded-observer references; never infer numeric tolerance."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
MIB = 1048576
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts/engine' / filename)
    value = importlib.util.module_from_spec(spec); spec.loader.exec_module(value); return value
reference = module('bounded_reference_trends', 'review-r16-memory-reference.py')
memory = module('bounded_reference_resources', 'evaluate-r16-memory-lifecycle.py')
runner = module('bounded_reference_controller', 'run-r16-bounded-calibration.py')

def coherent(tree, identity):
    assert tree['status'] == 'MEASURED' and not tree['uncertainAncestry']
    assert (tree['rootPid'], tree['rootBirth']) == identity
    rows = tree['processes']
    keys = [(p['pid'], p['birthFileTime100ns']) for p in rows]
    assert len(keys) == len(set(keys)) and len({p[0] for p in keys}) == len(keys) and identity in keys
    assert all(p['status'] == 'MEASURED' and p['snapshotBirth'] == p['birthFileTime100ns'] for p in rows)
    assert all(type(p['pid']) is int and p['pid'] > 0 and isinstance(p['birthFileTime100ns'], str) and p['birthFileTime100ns'].isdigit() for p in rows)
    for field in ['rssBytes', 'privateBytes']:
        assert type(tree[field]) is int and all(type(p[field]) is int and p[field] >= 0 for p in rows)
        assert tree[field] == sum(p[field] for p in rows)

def records(directory, identity):
    cycles, observations = read(directory / 'cycles.json'), read(directory / 'process-observations.json')
    assert len(cycles) == 39 and [c['cycle'] for c in cycles] == list(range(39))
    assert len(observations) == 79 and [o['observation'] for o in observations] == list(range(79))
    labels = ['initial'] + [f'{phase}-{i}' for i in range(39) for phase in ['before-close', 'after-close']]
    assert [o['label'] for o in observations] == labels
    trees = {}
    for observation in observations:
        attempts = observation['attempts']
        assert 1 <= len(attempts) <= 3 and [a['attempt'] for a in attempts] == list(range(len(attempts)))
        assert not attempts[-1]['error'] and all(a['error'] for a in attempts[:-1])
        for attempt in attempts:
            assert read(directory / f"process-observation-{observation['observation']}-{attempt['attempt']}.json") == {
                'observation': observation['observation'], 'label': observation['label'], 'sample': attempt}
        tree = json.loads(attempts[-1]['stdout']); coherent(tree, identity)
        trees[observation['label']] = tree
    for i, cycle in enumerate(cycles):
        assert cycle == read(directory / f'cycle-{i}.json')
        for phase, field in [('before-close', 'beforeCloseTree'), ('after-close', 'afterCloseTree')]:
            assert cycle[field] == trees[f'{phase}-{i}']
    return cycles, observations

def timeline(directory, launch, cycles, arm):
    final = read(directory / 'timeline/final.json')
    assert final['identity'] == 'r16-owned-memory-timeline/3'
    assert final['status'] == 'PASS' and final['coverage'] == 'COMPLETE_SAMPLED_WINDOW' and final['completion'] == 'EXPLICIT_STOP'
    assert not any(final[k] for k in ['unavailableSamples', 'skippedSlots', 'lateSamples', 'overlongSamples', 'identityFailures', 'changedInputs'])
    identity = (launch['pid'], launch['birth'])
    assert (final['rootPid'], final['rootBirth']) == identity
    assert launch['firstSampleEndedNs'] < launch['resumeBeforeNs'] <= launch['resumeAfterNs']
    assert launch['exitCode'] == launch['terminalExitCode'] == 0
    for p, h in {**final['hashes'], **final['artifactHashes']}.items(): assert sha(p) == h, p
    retired = {(p['pid'], p['birthFileTime100ns']): int(c['afterCloseTree']['afterUnixNs'])
        for c in cycles for p in c['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe']}
    assert len(retired) == (78 if arm == 'active' else 0)
    rss, private, peaks, count, first, last = 0, 0, {}, 0, None, None
    with (directory / 'timeline/samples.jsonl').open(encoding='utf-8-sig') as stream:
        for line in stream:
            event = json.loads(line)
            assert event['slot'] == count and (last is None or last['kind'] == 'regular')
            assert 0 <= event['endedNs'] - event['startedNs'] <= 100_000_000
            if event['kind'] == 'regular': assert 0 <= event['startedNs'] - event['dueNs'] <= 100_000_000
            else: assert event['kind'] == 'final'
            snapshot = event['sample']['observation']
            assert snapshot['version'] == 'owned-process-native-snapshot/2'
            coherent(snapshot, identity)
            for p in snapshot['processes']:
                assert p['pid'] != final['observerPid']
                key = (p['pid'], p['birthFileTime100ns'])
                if key in retired: assert int(snapshot['beforeUnixNs']) <= retired[key]
                peaks[key] = max(peaks.get(key, 0), p['rssBytes'])
            rss, private = max(rss, snapshot['rssBytes']), max(private, snapshot['privateBytes'])
            first = first or event; last = event; count += 1
    assert count == final['completeSamples'] and count > 100 and last['kind'] == 'final'
    assert first['endedNs'] < launch['resumeBeforeNs'] and last['startedNs'] > launch['resultObservedNs']
    assert rss == final['sampledTreeRssPeak']['bytes'] and private == final['sampledTreePrivateCommitPeak']['bytes']
    assert rss <= 1536 * MIB
    assert len(peaks) == len(final['processes'])
    assert all(peaks[(p['pid'], p['birth'])] == p['sampledRssPeakBytes'] for p in final['processes'])
    assert not any(p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in last['sample']['observation']['processes'])
    return {'samples': count, 'sampledTreeRssPeakMiB': rss / MIB, 'sampledTreePrivateCommitPeakMiB': private / MIB,
        'scope': 'Simultaneous sampled tree peaks at existing100ms cadence; missed transients and optional per-process lifetime-peak availability remain explicit.'}

def schedule(active, idle, observations, planned):
    assert planned == runner.owner.inventory.schedule_from(active)
    before_queries = {o['label']: o for o in observations}
    for a, b, plan in zip(active, idle, planned):
        assert a['cycle'] == b['cycle'] == plan['cycle']
        for x, y, p in zip(a['frames'], b['frames'], plan['frames']):
            for k in ['width', 'height']: assert x['contentBounds'][k] == y['contentBounds'][k] == p['contentBounds'][k]
            for measured in y['captures']:
                assert measured['completedAt'] >= measured['captureStarted'] and measured['sha256']
                assert -1e-7 <= measured['latenessMs'] <= 250
        before_lag = b['beforeCloseAt'] - b['openedAt'] - plan['beforeCloseOffsetMs']
        after_lag = b['closedAt'] - b['openedAt'] - plan['closedOffsetMs']
        assert -1e-7 <= before_lag <= 250 and after_lag >= -1e-7
        assert abs(after_lag - b['postQueryBoundaryLatenessMs']) < 1e-7
        q = before_queries['before-close-' + str(b['cycle'])]['attempts']
        assert b['beforeCloseObserverElapsedMs'] == q[-1]['completedAt'] - q[0]['startedAt']
        for state in [b['before'], b['after']]:
            assert state['workbench'] and not state['gameUI'] and (state['runtime'] is None or state['runtime']['status'] != 'running')

def audit(path):
    path = Path(path).resolve(); result = read(path); out = Path(tempfile.mkdtemp(prefix='review-', dir=path.parent))
    windows, failure, bindings = [], None, {str(path): sha(path), str(Path(__file__).resolve()): sha(__file__)}
    try:
        assert result['identity'] == 'r16-current-bounded-calibration/1'
        assert result['status'] == 'COLLECTED_PENDING_INDEPENDENT_REVIEW' and not result['failure'] and not result['changedInputs'] and not result['notRunArms']
        assert [(w['repetition'], w['arm']) for w in result['windows']] == [(n, arm) for n in [1, 2, 3] for arm in ['active', 'idle']]
        for p, h in {**result['hashes'], **result['artifactHashes']}.items(): assert sha(p) == h, p
        bindings.update(result['hashes']); bindings.update(result['artifactHashes'])
        identities, environments, versions, active = set(), [], [], None
        for row in result['windows']:
            directory = Path(row['directory']); launch = read(directory / 'launch.json')
            assert row['launch'] == launch and not row['failure']
            identity = (launch['pid'], launch['birth']); assert identity not in identities; identities.add(identity)
            before, after = read(directory / 'environment-before.json'), read(directory / 'environment-after.json'); assert before == after
            environments.append(before)
            child = read(directory / 'workbench-result.json')
            assert child['status'] == 'PASS' and child['cycles'] == 39 and not child['failure'] and not child['errors']
            assert not [e for e in child['consoleErrors'] if e['level'] >= 3]
            versions.append(child['versions'])
            method = read(directory / 'method.json'); source = Path(method['source']).read_text(encoding='utf-8-sig')
            assert sha(method['source']) == method['sourceHash']
            for edit in method['edits']:
                assert source.count(edit['before']) == 1; source = source.replace(edit['before'], edit['after'])
            labels = method['repetitionLabelReplacement']; assert source.count('repetition:2') == labels['count']
            source = source.replace('repetition:2', 'repetition:' + str(labels['to']))
            assert source == Path(method['candidate']).read_text(encoding='utf-8-sig') and sha(method['candidate']) == method['candidateHash']
            cycles, observations = records(directory, identity)
            if row['arm'] == 'active':
                checked = memory.evaluate(cycles, method)
                assert checked['observedResourceAndWorkChecks'] == 'PASS' and not checked['failures']
                recorded = read(directory / 'resource-audit.json')
                for p, h in recorded['hashes'].items(): assert sha(p) == h, p
                assert checked == {k: v for k, v in recorded.items() if k != 'hashes'}
                for dpi in [1, 1.5, 2]:
                    with Image.open(directory / f'capture-pair-{dpi}-cdp.png') as a, Image.open(directory / f'capture-pair-{dpi}-electron.png') as b:
                        assert a.size == b.size and a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes()
                active = cycles
            else:
                plan = read(path.parent / f"schedule-{row['repetition']}.json")
                runner.idle_checks(directory, plan); schedule(active, cycles, observations, plan)
            reviewed = reference.review_cycles(cycles)
            windows.append({'repetition': row['repetition'], 'arm': row['arm'], 'timeline': timeline(directory, launch, cycles, row['arm']), **reviewed})
        assert len(identities) == 6 and all(e == environments[0] for e in environments) and all(v == versions[0] for v in versions)
    except Exception: failure = traceback.format_exc()
    report = {'identity': 'r16-current-bounded-calibration-review/1', 'status': 'FAIL' if failure else 'PASS_REFERENCE_INTEGRITY_ONLY',
        'failure': failure, 'windows': windows, 'numericTolerance': None, 'qualification': 'NOT_RUN', 'formalAdmission': False,
        'scope': 'All scheduled references and original assertions only; no slope allowance, causal subtraction, leak verdict or whole-memory qualification.', 'hashes': bindings}
    target = out / 'result.json'; target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return {'result': str(target), 'status': report['status'], 'failure': failure, 'reviewedParents': len(windows)}

if __name__ == '__main__':
    report = audit(sys.argv[1]); print(json.dumps(report, ensure_ascii=False)); raise SystemExit(int(report['status'] == 'FAIL'))
