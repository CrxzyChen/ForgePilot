"""Verify private instrumentation, original workload and bounded queue counters."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

base = Path('artifacts/engine-functional/r16-full-state-queue-occupancy')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base)).resolve()
report = dict(identity='r16-full-state-queue-occupancy-evidence/1', status='FAIL',
              qualification='NOT_RUN', cases=[], hashes={})


def bind(path, expected=None):
    path = str(path)
    actual = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    assert expected is None or actual == expected, path
    report['hashes'][path] = actual
    return Path(path)


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def verify_rows(snapshots):
    previous = None
    for rows in snapshots:
        assert len(rows) == 1
        row = rows[0]
        assert row['invalid'] == 0 and len(row['histogram']) == 257
        assert all(isinstance(v, int) and v >= 0 for v in row['histogram'])
        assert row['histogram'][0] == 0 and sum(row['histogram']) == row['sent']
        assert 0 <= row['sent'] - row['acknowledged'] <= 256
        assert row['maximum'] == max(i for i, n in enumerate(row['histogram']) if n)
        assert row['sent'] - (previous['sent'] if previous else 0) >= 120
        if previous:
            assert row['acknowledged'] >= previous['acknowledged']
            assert all(a >= b for a, b in zip(row['histogram'], previous['histogram']))
        previous = row
    return previous


try:
    gate = read(sys.argv[1])
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['changedInputs'] == gate['skips'] == gate['failures'] == []
    for p, h in (gate['hashes'] | gate['artifactHashes']).items():
        bind(p, h)
    details = gate['cases'][0]['details']
    root = Path(details['output'])
    spec = read(details['specialization'])
    original = bind(spec['originalProbe'], spec['originalProbeSha256']).read_bytes().decode('utf8')
    for edit in spec['edits']:
        assert original.count(edit['before']) == 1
        original = original.replace(edit['before'], edit['after'], 1)
    assert original == bind(spec['entry'], spec['entrySha256']).read_bytes().decode('utf8')
    preload = bind(spec['originalPreload'], spec['originalPreloadSha256']).read_bytes()
    suffix = '\n' + bind(spec['observerPath']).read_bytes().decode('utf8')
    assert spec['suffix'] == suffix and spec['productChange'] is False
    assert bind(spec['preload'], spec['preloadSha256']).read_bytes() == preload + suffix.encode('utf8')
    source = read(spec['sourcePath'])
    assert source['status'] == 'FAIL' and source['cases'][0]['status'] == 'PASS'
    for p, h in (source['hashes'] | source['artifactHashes']).items():
        bind(p, h)
    assert read(root / 'process.json')['exit'] == 0
    report['cases'].append(dict(id='current-source-and-exact-preload-prefix-probe-specialization', status='PASS'))
    cycles = read(root / 'cycles.json')
    observations = read(root / 'process-observations.json')
    assert len(cycles) == 6 and len(observations) == 13
    identity = None
    for observation in observations:
        attempts = observation['attempts']
        assert 1 <= len(attempts) <= 3 and not attempts[-1]['error']
        assert all(attempt['error'] for attempt in attempts[:-1])
        tree = json.loads(attempts[-1]['stdout'])
        assert tree['status'] == 'MEASURED'
        own = (tree['rootPid'], tree['rootBirth'])
        identity = identity or own
        assert identity == own
        assert not tree['rejectedAncestry'] and not tree['uncertainAncestry']
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        assert all(p['snapshotBirth'] == p['birthFileTime100ns'] for p in tree['processes'])
    for i, c in enumerate(cycles):
        assert c == read(root / f'cycle-{i}.json') and c['cycle'] == i
        assert c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        assert all(f['dpi'] == [1, 1.5, 2][(i + (f['frame'] >= 60)) % 3] for f in c['frames'])
        assert c['audioReady']['liveCursors'] == 32 and c['audioReady']['decodes'] == (i + 1) * 4
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
        assert c['afterCloseTree'] == json.loads(observations[2 + i * 2]['attempts'][-1]['stdout'])
        assert not any(p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in c['afterCloseTree']['processes'])
    report['cases'].append(dict(id='six-original-workload-cycles-and-complete-owned-retirement', status='PASS',
                               frames=720, ticks=sum(c['committedTicks'] for c in cycles), audioPairs=192,
                               observations=13, attempts=sum(len(o['attempts']) for o in observations), parent=identity))
    prior = Path(spec['originalProbe']).parent
    for dpi in [1, 1.5, 2]:
        images = [bind(folder / f'capture-pair-{dpi}-{kind}.png') for folder, kind in
                  [(root, 'cdp'), (root, 'electron'), (prior, 'cdp')]]
        with Image.open(images[0]) as a, Image.open(images[1]) as b, Image.open(images[2]) as c:
            assert a.size == b.size == c.size
            assert a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes() == c.convert('RGBA').tobytes()
    report['cases'].append(dict(id='three-dpi-static-pixels-match-original-and-two-capture-paths', status='PASS'))
    snapshots = [read(root / f'queue-{i}.json') for i in range(6)]
    last = verify_rows(snapshots)
    assert last == details['queue']
    negatives = []
    for name, change in [('sent-mismatch', lambda r: r.__setitem__('sent', r['sent'] + 1)),
                         ('unrecorded-peak', lambda r: r.__setitem__('maximum', r['maximum'] + 1)),
                         ('future-ack', lambda r: r.__setitem__('acknowledged', r['sent'] + 1))]:
        altered = copy.deepcopy(snapshots)
        change(altered[-1][0])
        try:
            verify_rows(altered)
        except AssertionError:
            negatives.append(name)
        else:
            raise AssertionError('CORRUPTED_COUNTER_ACCEPTED:' + name)
    report['cases'].append(dict(id='all-cumulative-occupancy-counts-and-corruption-rejections', status='PASS',
                               sent=last['sent'], acknowledged=last['acknowledged'], maximum=last['maximum'],
                               counts={i: n for i, n in enumerate(last['histogram']) if n}, negatives=negatives,
                               scope='Sixcycle diagnostic. Not later-cycle absence, RSS causality or qualification.'))
    bind(__file__)
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], cases=report['cases'], bindings=len(report['hashes']))))
raise SystemExit(report['status'] != 'PASS')
