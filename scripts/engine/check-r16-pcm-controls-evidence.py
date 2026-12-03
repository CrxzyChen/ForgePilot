"""Independent raw checks for exclusive-buffer retirement and the warm-cache proposal."""
import hashlib
import json
from pathlib import Path
import statistics
import sys
import tempfile

read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate_path = Path(sys.argv[1])
gate = read(gate_path)
warm = gate['task'] == 'pcm-warm-cache-proposal'
assert warm or gate['task'] == 'pcm-retirement-control'
base = Path('artifacts/engine-functional/r16-pcm-controls-evidence')
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
inputs = [Path(__file__), gate_path]
cases = []
arms = [read(c['details']['receipt']) for c in gate['cases'][:6]]
roots = [Path(c['details']['receipt']).parent for c in gate['cases'][:6]]


def check(name, fn):
    try:
        cases.append(dict(id=name, status='PASS', details=fn()))
    except Exception as e:
        cases.append(dict(id=name, status='FAIL', error=repr(e)))


def closure():
    assert gate['status'] == 'PASS' and len(gate['cases']) == 7
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    count = 0
    for field in ['hashes', 'artifactHashes']:
        for p, h in gate[field].items():
            assert sha(p) == h, p
            inputs.append(Path(p)); count += 1
    return dict(bindings=count, productAdopted=False, qualifier='Only source/artifact integrity')


check('exact-current-source-and-artifact-bindings', closure)


def semantics():
    expected = arms[0]['cycles'][0]['frame']['pcm']
    reference = {k: v for k, v in arms[0]['semantics'].items() if k not in ['contexts', 'releasedBytes']}
    assert len(expected) == 4 and all(p['rate'] == 48000 and p['frames'] == 48000 and p['channels'] == len(p['hashes']) == 2 for p in expected)
    native = 0
    for n, arm in enumerate(arms):
        assert arm['status'] == 'PASS' and arm['mode'] == ['baseline', 'candidate', 'candidate', 'baseline', 'baseline', 'candidate'][n]
        assert len(arm['cycles']) == 30
        candidate = arm['mode'] == 'candidate'
        for i, row in enumerate(arm['cycles']):
            assert row['cycle'] == i and row['frame']['pcm'] == expected
            assert row['frame']['contexts'] == (4 if warm and candidate else (i+1)*4)
            if warm:
                assert row['frame']['cacheEntries'] == (4 if candidate else 0)
                assert row['frame']['cacheBytes'] == (1536000 if candidate else 0)
            else:
                assert row['frame']['releasedBytes'] == ((i+1)*1536000 if candidate else 0)
        native += arm['cycles'][-1]['frame']['contexts']
        actual = {k: v for k, v in arm['semantics'].items() if k not in ['contexts', 'releasedBytes']}
        assert actual == reference
        assert actual['recovery'] == actual['restored'] == expected[0]
        assert actual['concurrent'] == expected[1:] and actual['error'] == 'EncodingError'
        assert actual['changed']['rate'] == 44100 and actual['changed']['frames'] > 0
    return dict(measuredResultRequests=720, nativeMeasuredDecodes=native, exactChannelHashes=1440,
                successfulAdditionalRequests=36, rejectedBytes=6, resampledFrames=reference['changed']['frames'],
                cacheBytesPerCandidate=1536000 if warm else 0, exclusiveDetachedBytesPerCandidate=0 if warm else 46080000)


check('all-pcm-results-errors-rate-changes-and-measured-work', semantics)


def observations():
    identities = set()
    attempts_total = 0
    for root, arm in zip(roots, arms):
        assert read(root/'process.json')['exit'] == 0
        identities.add((arm['pid'], arm['rootBirth']))
        observations = read(root/'process-observations.json')
        assert len(observations) == 31
        for i, observation in enumerate(observations):
            attempts = observation['attempts']; attempts_total += len(attempts)
            assert 1 <= len(attempts) <= 3 and not attempts[-1]['error'] and all(a['error'] for a in attempts[:-1])
            tree = json.loads(attempts[-1]['stdout'])
            assert tree['version'] == 'owned-process-tree/2' and tree['status'] == 'MEASURED'
            assert (tree['rootPid'], tree['rootBirth']) == (arm['pid'], arm['rootBirth'])
            nodes = {p['pid']: p for p in tree['processes']}
            assert tree['rssBytes'] == sum(p['rssBytes'] for p in nodes.values())
            for p in nodes.values():
                assert p['snapshotBirth'] == p['birthFileTime100ns']
                if p['pid'] != tree['rootPid']:
                    assert int(p['birthFileTime100ns']) >= int(nodes[p['parent']]['birthFileTime100ns'])
            if i:
                row = arm['cycles'][i-1]
                assert observation['label'] == 'closed-'+str(i-1)
                assert row == read(root/f'cycle-{i-1}.json') and row['tree'] == tree
                renderer = nodes[arm['rendererPid']]
                assert row['renderer']['rssBytes'] == renderer['rssBytes']
                assert row['renderer']['birth'] == renderer['birthFileTime100ns'] == arm['rendererBirth']
    assert len(identities) == 6
    return dict(parents=6, observations=186, attempts=attempts_total, measuredCycles=180, allProcessesTerminal=True)


check('every-raw-boundary-process-identity-and-terminal-arm', observations)


def decision():
    rows = []
    for arm in arms:
        first = arm['cycles'][0]['renderer']['rssBytes']
        growth = [(c['renderer']['rssBytes']-first)/1048576 for c in arm['cycles']]
        rows.append(dict(mode=arm['mode'], peak=max(growth), final=growth[-1]))
    baseline = statistics.median(r['peak'] for r in rows if r['mode'] == 'baseline')
    candidate = statistics.median(r['peak'] for r in rows if r['mode'] == 'candidate')
    pairs_lower = all(next(r['peak'] for r in rows[i:i+2] if r['mode']=='candidate') < next(r['peak'] for r in rows[i:i+2] if r['mode']=='baseline') for i in [0,2,4])
    signal = pairs_lower and baseline-candidate >= 8 and candidate <= .8*baseline
    recorded = gate['cases'][6]['details']
    assert (baseline,candidate,pairs_lower,signal) == (recorded['baselineMedian'],recorded['candidateMedian'],recorded['pairsLower'],recorded['diagnosticSignal'])
    assert recorded['productAdopted'] is False
    return dict(baselineMedian=baseline,candidateMedian=candidate,reductionMiB=baseline-candidate,
                allPairsLower=pairs_lower,diagnosticSignal=signal,decision=recorded['decision'],
                limitation='No output playback or full Workbench qualification; warm proposal changes decoder work and retirement ownership explicitly.')


check('independent-predeclared-memory-signal-and-nonadoption-verdict', decision)
result = dict(status='PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',cases=cases,
              qualification='NOT_RUN',scope='RAW_PCM_CONTROL_INTEGRITY_ONLY',hashes={str(p):sha(p) for p in inputs})
(out/'result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out/'result.json'),status=result['status'],cases=cases)))
sys.exit(result['status'] != 'PASS')
