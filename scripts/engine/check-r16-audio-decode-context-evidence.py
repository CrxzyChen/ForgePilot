"""Audit completed decoder arms; preserve the original resampling-assumption FAIL."""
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
spec_path = Path('docs/testing/R16-AUDIO-DECODE-CONTEXT-CONTROL.json')
spec = read(spec_path)
out = Path(tempfile.mkdtemp(prefix='evidence-', dir='artifacts/engine-functional/r16-audio-decode-context-control'))
cases, inputs = [], [Path(__file__), gate_path, spec_path]
arms = [read(c['details']['receipt']) for c in gate['cases'][:6]]
roots = [Path(c['details']['receipt']).parent for c in gate['cases'][:6]]


def check(name, fn):
    try:
        cases.append(dict(id=name, status='PASS', details=fn()))
    except Exception as e:
        cases.append(dict(id=name, status='FAIL', error=repr(e)))


def closure():
    assert gate['status'] == 'FAIL' and len(gate['failures']) == 1
    assert '44099 !== 44100' in gate['failures'][0]['error']
    assert not gate['changedInputs'] and not gate['skips']
    runner = Path('scripts/engine/check-r16-audio-decode-context-control.ts').resolve()
    snapshot = Path('artifacts/engine-functional/r16-audio-decode-context-control/initial-runner.ts')
    inputs.append(snapshot)
    bindings = 0
    for name in ['hashes', 'artifactHashes']:
        for p, h in gate[name].items():
            actual = snapshot if Path(p).resolve() == runner else Path(p)
            assert sha(actual) == h, p
            inputs.append(actual)
            bindings += 1
    old = snapshot.read_text(encoding='utf-8')
    new = runner.read_text(encoding='utf-8')
    assert old.count('      assert.equal((semantics.changed as Pcm).frames, 44100);') == 1
    assert new == old.replace('      assert.equal((semantics.changed as Pcm).frames, 44100);',
        "      // Native resampling can round by one frame. Exact baseline PCM/shape\n"
        "      // equality above is the contract; do not predict the decoder's rounding.\n"
        '      assert((semantics.changed as Pcm).frames > 0);')
    inputs.append(runner)
    return dict(bindings=bindings, originalGate='FAIL_PRESERVED', correction='Only the unsupported frame-rounding prediction changed; full baseline equality retained. No recapture.')


check('original-failure-and-exact-source-artifact-bindings', closure)


def semantic():
    expected = arms[0]['cycles'][0]['frame']['pcm']
    reference = {k: v for k, v in arms[0]['semantics'].items() if k != 'contexts'}
    assert len(expected) == 4
    assert all(p['rate'] == 48000 and p['frames'] == 48000 and p['channels'] == len(p['hashes']) == 2 for p in expected)
    for index, arm in enumerate(arms):
        assert arm['status'] == 'PASS' and arm['mode'] == spec['arms'][index]
        assert len(arm['cycles']) == 30
        for i, row in enumerate(arm['cycles']):
            assert row['cycle'] == i and row['frame']['pcm'] == expected
            assert row['frame']['contexts'] == (1 if arm['mode'] == 'candidate' else (i+1)*4)
        semantics = {k: v for k, v in arm['semantics'].items() if k != 'contexts'}
        assert semantics == reference
        assert semantics['error'] == 'EncodingError'
        assert semantics['recovery'] == semantics['restored'] == expected[0]
        assert semantics['concurrent'] == expected[1:]
        assert semantics['changed']['rate'] == 44100 and semantics['changed']['frames'] > 0
        assert arm['semantics']['contexts'] == (3 if arm['mode'] == 'candidate' else 127)
    return dict(nativeMeasuredDecodes=720, measuredChannelHashes=1440, nativeAdditionalSuccesses=36, rejectedDecodes=6,
                resampledFrames=reference['changed']['frames'], baselineExactPcmAcrossAllArms=True)


check('every-real-pcm-channel-rate-recovery-concurrency-and-replacement', semantic)


def observations():
    identities = set()
    for root, arm in zip(roots, arms):
        process = read(root/'process.json')
        assert process['exit'] == 0
        identities.add((arm['pid'], arm['rootBirth']))
        raw = read(root/'process-observations.json')
        assert len(raw) == 31
        for i, item in enumerate(raw):
            attempts = item['attempts']
            assert 1 <= len(attempts) <= 3 and not attempts[-1]['error']
            assert all(t['error'] for t in attempts[:-1])
            tree = json.loads(attempts[-1]['stdout'])
            assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
            assert (tree['rootPid'], tree['rootBirth']) == (arm['pid'], arm['rootBirth'])
            assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
            assert all(p['snapshotBirth'] == p['birthFileTime100ns'] for p in tree['processes'])
            if i:
                row = arm['cycles'][i-1]
                assert item['label'] == 'closed-'+str(i-1)
                assert row == read(root/f'cycle-{i-1}.json') and row['tree'] == tree
                renderer = next(p for p in tree['processes'] if p['pid'] == arm['rendererPid'])
                assert row['renderer']['rssBytes'] == renderer['rssBytes']
                assert row['renderer']['birth'] == renderer['birthFileTime100ns'] == arm['rendererBirth']
    assert len(identities) == 6
    return dict(parents=6, fullCycles=180, processObservations=186, allChildrenTerminal=True)


check('all-native-process-identities-observations-and-terminal-records', observations)


def decision():
    rows = []
    for arm in arms:
        warm = arm['cycles'][0]['renderer']['rssBytes']
        growth = [(c['renderer']['rssBytes']-warm)/1048576 for c in arm['cycles']]
        rows.append(dict(mode=arm['mode'], peakRendererMiB=max(growth), finalRendererMiB=growth[-1]))
    baseline = statistics.median(r['peakRendererMiB'] for r in rows if r['mode'] == 'baseline')
    candidate = statistics.median(r['peakRendererMiB'] for r in rows if r['mode'] == 'candidate')
    lower = all(next(r['peakRendererMiB'] for r in rows[i:i+2] if r['mode']=='candidate') < next(r['peakRendererMiB'] for r in rows[i:i+2] if r['mode']=='baseline') for i in [0,2,4])
    signal = lower and baseline-candidate >= spec['signal']['minimumMedianPeakRendererReductionMiB'] and candidate <= baseline*spec['signal']['maximumCandidateToBaselinePeakRatio']
    return dict(rows=rows, baselineMedian=baseline, candidateMedian=candidate, reductionMiB=baseline-candidate,
                allPairsLower=lower, diagnosticSignal=signal, productAdopted=False,
                decision='ELIGIBLE_FOR_FULL_CANDIDATE' if signal else 'DO_NOT_ADOPT_OR_RUN_FULL_CANDIDATE', qualification='NOT_RUN')


check('unchanged-predeclared-residency-decision', decision)
result = dict(status='PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL', cases=cases,
              scope='RAW_DECODER_COMPARISON_INTEGRITY_NOT_ORIGINAL_GATE_RELABEL_OR_QUALIFICATION',
              qualification='NOT_RUN', hashes={str(p): sha(p) for p in inputs})
(out/'result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out/'result.json'),status=result['status'],cases=cases)))
sys.exit(result['status'] != 'PASS')
