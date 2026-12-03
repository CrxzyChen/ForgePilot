"""Audit the fixed99-cycle diagnostic without granting memory qualification."""
import hashlib
import json
from pathlib import Path
from statistics import median
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
request, gate_path = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
out = Path(tempfile.mkdtemp(prefix='audit-', dir=request))
bindings, cache, cases, state = {}, {}, [], {}


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def bind(path, expected=None):
    path = (ROOT / path).resolve(); actual = sha(path)
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual


def read(path):
    bind(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def check(name, fn):
    try:
        cases.append(dict(id=name, status='PASS', details=fn()))
    except Exception:
        cases.append(dict(id=name, status='FAIL', error=traceback.format_exc()))
    print(json.dumps(dict(stage=name, status=cases[-1]['status'])), flush=True)


def source_and_environment():
    wrapper = read(request / 'result.json'); method = read(request / 'method.json')
    assert wrapper['status'] == 'COLLECTED_REVIEW_REQUIRED' and wrapper['exitCode'] == 0
    assert wrapper['changedInputs'] == [] and wrapper['environmentStable']
    assert read(request / 'environment-before.json') == read(request / 'environment-after.json')
    gate = read(gate_path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 2
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert gate['qualification'] == wrapper['qualification'] == 'NOT_RUN'
    for data in [gate, method]:
        for field in ['hashes', 'artifactHashes']:
            for p, h in data.get(field, {}).items(): bind(p, h)
    source = (request / 'collector.ts').read_text(encoding='utf8')
    bind(request / 'collector.ts', method['generatedSha256'])
    for collection in ['plateauPatches', 'basePatches']:
        for patch in reversed(method[collection]):
            assert source.count(patch['replacement']) == patch['occurrences']
            source = source.replace(patch['replacement'], patch['original'])
    original = ROOT / 'scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts'
    bind(original, method['originalSha256'])
    assert source == original.read_text(encoding='utf8')
    assert method['warmupCycles'] == 9 and method['measuredCycles'] == 90
    raw = Path(gate['cases'][0]['details']['receipt']).parent
    state.update(raw=raw, method=method, gate=gate,
                 cycles=read(raw / 'cycles.json'), assessment=read(raw / 'memory-assessment.json'))
    return dict(originalSourceExactlyReconstructed=True, fixedCycles=99,
                environmentStable=True, originalQualificationWarmupUnchanged=True)


def workload_and_ownership():
    raw, cycles = state['raw'], state['cycles']
    assert len(cycles) == 99
    observations = read(raw / 'process-observations.json')
    reconstruction = read(raw / 'reconstruction.json')
    assert reconstruction['cycles'] == 99 and reconstruction['observations'] == 199
    assert reconstruction['childExit'] == 0 and reconstruction['afterChildExit']
    assert reconstruction['attempts'] == sum(len(o['attempts']) for o in observations)
    assert len(observations) == 199
    tokens, native, roles, births = set(), set(), {}, {}
    root_identity = (cycles[0]['afterCloseTree']['rootPid'], cycles[0]['afterCloseTree']['rootBirth'])
    for i, c in enumerate(cycles):
        assert read(raw / f'cycle-{i}.json') == c
        assert c['cycle'] == i and c['parent'] == cycles[0]['parent']
        assert c['token'] not in tokens; tokens.add(c['token'])
        assert (c['dpi'], c['liveTransitionDpi']) == ((1, 1.5, 2)[i % 3], (1, 1.5, 2)[(i + 1) % 3])
        assert c['completedFrames'] == len(c['frames']) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        assert 0 <= c['closeMs'] <= 2000
        previous = None
        for n, f in enumerate(c['frames']):
            assert f['frame'] == n and f['dpi'] == (c['dpi'] if n < 60 else c['liveTransitionDpi'])
            assert f['captureSha256'] == f['captures'][-1]['sha256'] != previous
            assert f['captureBytes'] > 0 and len(f['captureSha256']) == 64
            assert f['physical'] == [200 * f['dpi'], 24 * f['dpi']]
            previous = f['captureSha256']
        ready, closed = c['audioReady'], c['audioClosed']
        assert ready['liveCursors'] == 32 and len(ready['contexts']) == 1
        assert ready['decodes'] == 4 and ready['resourceRequests'] == (i + 1) * 4
        assert ready['wavHashes'] == (i + 1) * 8
        assert ready['starts'] == closed['starts'] == closed['stops'] == (i + 1) * 32
        assert closed['liveCursors'] == 0 and closed['contexts'] == []
        assert c['retiredObserver'] == dict(width=0, height=0)
        assert not any(f['family'].startswith('NativeUiPinned') for f in c['closedFonts'])
        for n, (key, label) in enumerate([('beforeCloseTree', 'before-close-'), ('afterCloseTree', 'after-close-')]):
            entry = observations[2 * i + n + 1]
            assert entry['observation'] == 2 * i + n + 1 and entry['label'] == label + str(i)
            assert 1 <= len(entry['attempts']) <= 3
            assert [a['attempt'] for a in entry['attempts']] == list(range(len(entry['attempts'])))
            assert all(a['error'] for a in entry['attempts'][:-1])
            attempt = entry['attempts'][-1]
            assert attempt['exit'] == 0 and not attempt['error'] and not attempt['killed']
            tree = json.loads(attempt['stdout']); assert tree == c[key]
            assert tree['status'] == 'MEASURED' and tree['uncertainAncestry'] == []
            assert (tree['rootPid'], tree['rootBirth']) == root_identity
            for field in ['rssBytes', 'privateBytes']:
                assert tree[field] == sum(p[field] for p in tree['processes'])
            for p in tree['processes']:
                assert p['status'] == 'MEASURED' and p['snapshotBirth'] == p['birthFileTime100ns']
            children = {(p['pid'], p['birthFileTime100ns']) for p in tree['processes']
                        if p['name'].lower() in ('game-runtime.exe', 'ui-runtime-v2.exe')}
            if key == 'beforeCloseTree':
                assert len(children) == 2; native.update(children)
            else:
                assert not children
                assert all(p['name'].lower() != 'studio-host-clock.exe' for p in tree['processes'])
                for p in tree['processes']: births[p['pid']] = p['birthFileTime100ns']
        for p in c['afterClose']:
            assert p['pid'] in births
            creation = (int(births[p['pid']]) - 116444736000000000) / 10000
            assert abs(p['creationTime'] - creation) < 1
            key = f"{p['pid']}:{births[p['pid']]}"
            assert key not in roles or roles[key] == p['type']; roles[key] = p['type']
    assert len(native) == 198
    state['roles'] = roles
    return dict(cycles=99, distinctFrames=11880, ticks=sum(c['committedTicks'] for c in cycles),
                audioPairs=3168, nativeProcessGenerations=len(native), rawObservations=199,
                attempts=reconstruction['attempts'], maximumCloseMs=max(c['closeMs'] for c in cycles), roles=roles)


def pairs_and_blocks():
    raw, cycles, assessment = state['raw'], state['cycles'], state['assessment']
    for dpi in [1, 1.5, 2]:
        pixels = []
        for kind in ['cdp', 'electron']:
            path = raw / f'capture-pair-{dpi}-{kind}.png'; bind(path)
            with Image.open(path) as img:
                rgba = img.convert('RGBA'); pixels.append((rgba.size, rgba.tobytes()))
        assert pixels[0] == pixels[1] and pixels[0][0] == (200 * dpi, 24 * dpi)
    assert assessment['status'] == 'REVIEW_REQUIRED' and assessment['qualification'] == 'NOT_RUN'
    assert assessment['observedResourceAndWorkChecks'] == 'PASS' and not assessment['failures']
    assert assessment['original39Prefix']['cycles'] == 39
    assert assessment['original39Prefix']['warmupCycles'] == 9
    assert assessment['original39Prefix']['measuredCycles'] == 30
    assert not assessment['original39Prefix']['failures']
    assert [(b['firstCycle'], b['lastCycle']) for b in assessment['fixedBlocks']] == [(9, 38), (39, 68), (69, 98)]
    series_count = 0
    for block in assessment['fixedBlocks']:
        for key, series in block['series'].items():
            _, dpi, *parts = key.split(':'); selected = [c for c in cycles[block['firstCycle']:block['lastCycle'] + 1]
                                                        if c['liveTransitionDpi'] == float(dpi)]
            points = []
            for c in selected:
                if parts[0] == 'process':
                    _, pid, birth, metric = parts
                    value = next((p['rssBytes' if metric == 'rssMiB' else 'privateBytes']
                                  for p in c['afterCloseTree']['processes']
                                  if p['pid'] == int(pid) and p['birthFileTime100ns'] == birth), None)
                else:
                    metric = parts[0]
                    value = {'treeRssMiB': c['afterCloseTree']['rssBytes'],
                             'treePrivateCommitMiB': c['afterCloseTree']['privateBytes'],
                             'mainHeapUsedMiB': c['afterCloseMain']['heapUsed'],
                             'mainHeapCapacityMiB': c['afterCloseMain']['heapTotal']}[metric]
                if value is not None: points.append(dict(cycle=c['cycle'], value=value / 1048576))
            assert series['samples'] == points and series['count'] == len(points)
            assert series['missingCycles'] == [c['cycle'] for c in selected if c['cycle'] not in {p['cycle'] for p in points}]
            slopes = [(b['value'] - a['value']) / (b['cycle'] - a['cycle'])
                      for i, a in enumerate(points) for b in points[i + 1:]]
            assert series['slopeMiBPerReopen'] == (median(slopes) if slopes else None)
            assert series['firstThreeMedianMiB'] == median(p['value'] for p in points[:3])
            assert series['lastThreeMedianMiB'] == median(p['value'] for p in points[-3:])
            assert series['medianGrowthMiB'] == series['lastThreeMedianMiB'] - series['firstThreeMedianMiB']
            series_count += 1
    return dict(staticPixelPairs=3, blocks=3, independentlyRecomputedSeries=series_count,
                qualification='NOT_RUN', scope='Boundary observations and fixed-block descriptive trends; no numeric tolerance or leak-absence conclusion.')


bind(__file__)
check('current-source-environment-and-exact-workload-specialization', source_and_environment)
check('all99-original-work-resource-and-raw-process-observations', workload_and_ownership)
check('three-static-pixel-pairs-and-all-fixed-block-statistics', pairs_and_blocks)
report = dict(identity='r16-memory-plateau-evidence/1',
              status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              qualification='NOT_RUN', cases=cases, hashes=bindings)
(out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=report['status'], output=str(out / 'result.json'))), flush=True)
raise SystemExit(0 if report['status'] == 'PASS' else 1)
