"""Preserve all natural Renderer counters and fixed windows; no leak or performance admission."""
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


spec = read(BASE / 'contract.json')
receipt = read(BASE / 'result.json')
assert spec['identity'] == 'r16-current-cap4-natural-renderer-boundaries/1'
assert spec['work'] == dict(parents=1, order=['cap4'], cyclesPerParent=39, fixedWarmCycles=9, fixedMeasuredCycles=30, distinctFramesPerCycle=120, voices=32, dpis=[1, 1.5, 2], originalPerCycleAssertionsChanged=False)
assert receipt['status'] == 'PASS_ORIGINAL_FUNCTIONAL_WORK_MEASUREMENTS_REQUIRE_AUDIT'
assert len(receipt['rows']) == len(spec['actors']) == 1
assert read(BASE / 'execution-start.json')['contractSha256'] == sha(BASE / 'contract.json')
hashes = dict(spec['hashes'])
for p, h in hashes.items():
    assert sha(p) == h, p
actor = spec['actors'][0]
out = Path(actor['actor'])
restored = Path(actor['probe']).read_text(encoding='utf8')
for edit in reversed(actor['edits']):
    assert restored.count(edit['after']) == 1
    restored = restored.replace(edit['after'], edit['before'])
assert restored == Path(spec['originalProbe']).read_text(encoding='utf8')
raw, terminal = read(out / 'workbench-result.json'), read(out / 'collection-terminal.json')
assert terminal == receipt['rows'][0] and terminal['status'] == 'PASS_TERMINAL_ORIGINAL_39_CYCLES' and terminal['exitCode'] == 0
assert raw['status'] == 'PASS' and raw['cycles'] == 39 and not raw.get('failure') and not raw['errors']
assert raw['qualification'] == 'NOT_RUN' and raw['fullWorkbench'] and not raw['physicalOsInput']
assert len(raw['cases']) == 1 and raw['cases'][0]['id'] == 'current-source-cap4-39-original-cycles-with-natural-renderer-boundaries' and raw['cases'][0]['status'] == 'PASS'
parent, startup = read(out / 'parent-identity.json'), read(out / 'cap4-startup.json')
assert terminal['pid'] == parent['pid'] == startup['pid']
assert startup['startup'] == '--max-semi-space-size=4' and startup['rendererSwitch'] == '' and startup['mainOnlyClaim'] is False
start = read(out / 'execution-start.json')
assert start['pid'] == terminal['pid'] and start['args'] == terminal['args'] == [spec['electron'], spec['flag'], actor['probe']]
assert start['contractSha256'] == sha(BASE / 'contract.json')
rows, tokens, renderer_births, gpu_births = [], set(), set(), set()
ticks = 0
for i in range(39):
    c, natural, spaces = (read(out / f'{stem}-{i}.json') for stem in ['cycle', 'renderer-natural', 'main-spaces'])
    assert c['cycle'] == natural['cycle'] == spaces['cycle'] == i and c['parent'] == natural['parent'] == parent
    assert natural['afterOriginalOsReads'] is True and natural['forcedGc'] is natural['heapProfiler'] is natural['rssQualification'] is False
    assert natural['completedAt'] >= natural['startedAt'] and spaces['pid'] == parent['pid'] and spaces['forcedGc'] is spaces['sampling'] is False
    assert c['dpi'] == [1, 1.5, 2][i % 3] and c['liveTransitionDpi'] == [1.5, 2, 1][i % 3]
    assert c['token'] not in tokens
    tokens.add(c['token'])
    assert c['completedFrames'] == len(c['frames']) == 120 and len({f['captureSha256'] for f in c['frames']}) == 120
    assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120 and c['closeMs'] <= 2000
    ticks += c['committedTicks']
    for n, f in enumerate(c['frames']):
        dpi = [1, 1.5, 2][(i + (n >= 60)) % 3]
        assert f['frame'] == n and f['dpi'] == dpi and f['physical'] == [200 * dpi, 24 * dpi]
        assert 1 <= len(f['captures']) <= 20 and f['captures'][-1]['sha256'] == f['captureSha256']
        assert f['text'].startswith('帧') and f['text'][1:].isdigit() and f['captureBytes'] > 0
    a, z = c['audioReady'], c['audioClosed']
    assert a['decodes'] == z['decodes'] == 4 and a['liveCursors'] == 32
    assert a['resourceRequests'] == (i + 1) * 4 and a['wavHashes'] == (i + 1) * 8
    assert a['starts'] == z['starts'] == z['stops'] == (i + 1) * 32
    assert z['liveCursors'] == 0 and z['contexts'] == [] and c['retiredObserver'] == dict(width=0, height=0)
    assert len([f for f in c['liveFonts'] if f['family'].startswith('NativeUiPinned')]) == 1
    assert not [f for f in c['closedFonts'] if f['family'].startswith('NativeUiPinned')]
    tree = c['afterCloseTree']
    assert tree['status'] == 'MEASURED' and tree['rootPid'] == parent['pid']
    assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes']) and tree['privateBytes'] == sum(p['privateBytes'] for p in tree['processes'])
    assert not [p for p in tree['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']]
    row = dict(cycle=i, finalDpi=c['liveTransitionDpi'], treeRss=tree['rssBytes'], treePrivate=tree['privateBytes'])
    main = next(p for p in tree['processes'] if p['pid'] == parent['pid'])
    row.update(mainRss=main['rssBytes'], mainPrivate=main['privateBytes'])
    for role, stem, births in [('Tab', 'renderer', renderer_births), ('GPU', 'gpuProcess', gpu_births)]:
        ids = [m['pid'] for m in c['afterClose'] if m['type'] == role]
        assert len(ids) == 1
        p = next(p for p in tree['processes'] if p['pid'] == ids[0])
        births.add((p['pid'], p['birthFileTime100ns']))
        row.update({stem + 'Rss': p['rssBytes'], stem + 'Private': p['privateBytes']})
    young = next(s for s in spaces['spaces'] if s['space_name'] == 'new_space')
    assert 0 < young['space_size'] <= 8388608
    row['mainNewSpaceCapacity'] = young['space_size']
    heap, dom = natural['rendererNaturalHeap'], natural['rendererDom']
    assert set(heap) == {'usedSize', 'totalSize', 'embedderHeapUsedSize', 'backingStorageSize'}
    assert set(dom) == {'documents', 'nodes', 'jsEventListeners'}
    assert all(isinstance(v, (int, float)) and math.isfinite(v) and v >= 0 for v in [*heap.values(), *dom.values()])
    assert heap['usedSize'] <= heap['totalSize']
    row.update({'rendererHeap_' + k: v for k, v in heap.items()})
    row.update({'rendererDom_' + k: v for k, v in dom.items()})
    rows.append(row)
assert len(renderer_births) == len(gpu_births) == 1
assert raw['cases'][0]['frames'] == 4680 and raw['cases'][0]['ticks'] == ticks
groups = []
for dpi in [1, 1.5, 2]:
    selected = [r for r in rows[9:] if r['finalDpi'] == dpi]
    assert len(selected) == 10
    indices = [r['cycle'] for r in selected]
    metrics = {}
    for key in [k for k in rows[0] if k not in ['cycle', 'finalDpi']]:
        values = [r[key] for r in selected]
        slopes = [(values[j] - values[i]) / (indices[j] - indices[i]) for i in range(10) for j in range(i + 1, 10)]
        first, last = statistics.median(values[:3]), statistics.median(values[-3:])
        metrics[key] = dict(samples=values, cycles=indices, firstThreeMedian=first, lastThreeMedian=last, lastMinusFirstThreeMedian=last - first, theilSenPerReopenCycle=statistics.median(slopes))
    groups.append(dict(finalDpi=dpi, metrics=metrics))
for p in [BASE / 'contract.json', BASE / 'execution-start.json', BASE / 'result.json', Path(__file__).resolve(), *[p for p in out.iterdir() if p.is_file()]]:
    hashes[str(p)] = sha(p)
analysis = dict(identity=spec['identity'], status='PASS_PRECISE_NATURAL_BOUNDARY_MEASUREMENTS_ONLY', hashes=hashes, rows=rows, measuredByFinalDpi=groups,
    parent=parent, rendererBirths=sorted(renderer_births), gpuProcessBirths=sorted(gpu_births), cycles=39, frames=4680, ticks=ticks, audioPairs=1248, processBoundaries=79,
    measuredSeries=sum(len(g['metrics']) for g in groups), productChanged=False, productConfigurationAdopted=False,
    rootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False,
    limitations='One instrumented cap4 parent. Natural counters do not force GC or identify retaining paths, may include unreachable objects, and do not enumerate all native allocations. DOM nodes include detached/uncollected nodes. No overlapping counter subtraction or causal comparison with old actors; GPU process RSS is host memory. Diagnostic RSS and timing are not performance qualification.')
with (BASE / 'analysis.json').open('x', encoding='utf8') as stream:
    json.dump(analysis, stream, indent=2)
print(json.dumps(dict(status=analysis['status'], cycles=39, series=analysis['measuredSeries'], bindings=len(hashes), growth=[dict(finalDpi=g['finalDpi'], metrics={k:s['lastMinusFirstThreeMedian'] for k,s in g['metrics'].items()}) for g in groups])))
