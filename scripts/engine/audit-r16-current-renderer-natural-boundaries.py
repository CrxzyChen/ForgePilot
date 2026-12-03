"""Recompute natural Renderer boundary series from raw records and reject false attribution."""
import copy
import hashlib
import json
from pathlib import Path
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def median(values):
    values = sorted(values)
    n = len(values)
    return values[n // 2] if n % 2 else (values[n // 2 - 1] + values[n // 2]) / 2


analysis, spec = read(BASE / 'analysis.json'), read(BASE / 'contract.json')
assert analysis['status'] == 'PASS_PRECISE_NATURAL_BOUNDARY_MEASUREMENTS_ONLY'
for p, h in analysis['hashes'].items():
    assert sha(p) == h, p


def guard(v):
    assert v['qualification'] == 'NOT_RUN' and v['formalAdmission'] is False and v['rootCause'] == 'UNRESOLVED'
    assert v['productChanged'] is v['productConfigurationAdopted'] is False
    assert (v['cycles'], v['frames'], v['audioPairs'], v['processBoundaries'], v['measuredSeries']) == (39, 4680, 1248, 79, 48)
    assert len(v['rows']) == 39 and [r['cycle'] for r in v['rows']] == list(range(39))
    assert len(v['rendererBirths']) == len(v['gpuProcessBirths']) == 1
    assert [g['finalDpi'] for g in v['measuredByFinalDpi']] == [1, 1.5, 2]
    expected = {'treeRss', 'treePrivate', 'mainRss', 'mainPrivate', 'rendererRss', 'rendererPrivate', 'gpuProcessRss', 'gpuProcessPrivate', 'mainNewSpaceCapacity',
                'rendererHeap_usedSize', 'rendererHeap_totalSize', 'rendererHeap_embedderHeapUsedSize', 'rendererHeap_backingStorageSize',
                'rendererDom_documents', 'rendererDom_nodes', 'rendererDom_jsEventListeners'}
    for row in v['rows']:
        assert set(row) == expected | {'cycle', 'finalDpi'}
    for group in v['measuredByFinalDpi']:
        assert set(group['metrics']) == expected


guard(analysis)
actor = spec['actors'][0]
out = Path(actor['actor'])
restored = Path(actor['probe']).read_text(encoding='utf8')
assert len(actor['edits']) == 4
for edit in reversed(actor['edits']):
    assert restored.count(edit['after']) == 1
    restored = restored.replace(edit['after'], edit['before'])
assert restored == Path(spec['originalProbe']).read_text(encoding='utf8')
parent = read(out / 'parent-identity.json')
raw = read(out / 'workbench-result.json')
assert parent == analysis['parent'] and raw['status'] == 'PASS' and not raw.get('failure') and not raw['errors']
terminal, start = read(out / 'collection-terminal.json'), read(out / 'execution-start.json')
assert terminal == read(BASE / 'result.json')['rows'][0] and terminal['exitCode'] == 0
assert terminal['pid'] == start['pid'] == parent['pid']
assert start['args'] == terminal['args'] == [spec['electron'], spec['flag'], actor['probe']]
assert start['contractSha256'] == sha(BASE / 'contract.json')
startup = read(out / 'cap4-startup.json')
assert startup['pid'] == parent['pid'] and startup['startup'] == '--max-semi-space-size=4' and startup['rendererSwitch'] == ''
process_attempts = {}
for p in out.glob('process-observation-*-*.json'):
    r = read(p)
    process_attempts.setdefault(r['observation'], []).append(r)
assert set(process_attempts) == set(range(79))
initial = read(out / 'initial-process-tree.json')
for index, attempts in process_attempts.items():
    attempts.sort(key=lambda a: a['sample']['attempt'])
    assert 1 <= len(attempts) <= 3 and [a['sample']['attempt'] for a in attempts] == list(range(len(attempts)))
    sample = attempts[-1]['sample']
    assert sample['exit'] == 0 and not sample['error'] and not sample['killed']
    expected = initial if index == 0 else read(out / f'cycle-{(index - 1) // 2}.json')['beforeCloseTree' if index % 2 else 'afterCloseTree']
    assert json.loads(sample['stdout']) == expected
ticks = 0
for i, row in enumerate(analysis['rows']):
    c, n, s = (read(out / f'{stem}-{i}.json') for stem in ['cycle', 'renderer-natural', 'main-spaces'])
    assert c['parent'] == n['parent'] == parent and c['cycle'] == n['cycle'] == s['cycle'] == i
    assert n['afterOriginalOsReads'] is True and n['forcedGc'] is n['heapProfiler'] is n['rssQualification'] is False
    assert row['finalDpi'] == c['liveTransitionDpi'] and c['completedFrames'] == len(c['frames']) == 120
    assert len({f['captureSha256'] for f in c['frames']}) == 120
    assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
    assert c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == []
    assert c['retiredObserver'] == dict(width=0, height=0)
    ticks += c['committedTicks']
    tree = c['afterCloseTree']
    assert tree['rootBirth'] == initial['rootBirth'] and tree['rootPid'] == parent['pid']
    assert row['treeRss'] == tree['rssBytes'] and row['treePrivate'] == tree['privateBytes']
    main = next(p for p in tree['processes'] if p['pid'] == parent['pid'])
    assert row['mainRss'] == main['rssBytes'] and row['mainPrivate'] == main['privateBytes']
    for role, stem in [('Tab', 'renderer'), ('GPU', 'gpuProcess')]:
        ids = [p['pid'] for p in c['afterClose'] if p['type'] == role]
        assert len(ids) == 1
        p = next(p for p in tree['processes'] if p['pid'] == ids[0])
        assert row[stem + 'Rss'] == p['rssBytes'] and row[stem + 'Private'] == p['privateBytes']
        assert [p['pid'], p['birthFileTime100ns']] in analysis['rendererBirths' if role == 'Tab' else 'gpuProcessBirths']
    assert row['mainNewSpaceCapacity'] == next(a for a in s['spaces'] if a['space_name'] == 'new_space')['space_size'] <= 8388608
    for stem, values in [('rendererHeap_', n['rendererNaturalHeap']), ('rendererDom_', n['rendererDom'])]:
        assert all(row[stem + k] == value for k, value in values.items())
assert ticks == analysis['ticks'] == raw['cases'][0]['ticks']
recomputed = 0
for group in analysis['measuredByFinalDpi']:
    selected = [r for r in analysis['rows'][9:] if r['finalDpi'] == group['finalDpi']]
    assert len(selected) == 10
    indices = [r['cycle'] for r in selected]
    for key, series in group['metrics'].items():
        values = [r[key] for r in selected]
        assert series['samples'] == values and series['cycles'] == indices
        first, last = median(values[:3]), median(values[-3:])
        assert series['firstThreeMedian'] == first and series['lastThreeMedian'] == last and series['lastMinusFirstThreeMedian'] == last - first
        assert series['theilSenPerReopenCycle'] == median([(values[j] - values[i]) / (indices[j] - indices[i]) for i in range(10) for j in range(i + 1, 10)])
        recomputed += 1
assert recomputed == 48
pixels = []
reference = ROOT / 'artifacts/engine-functional/r16-node-cap4-memory-pair/prepared-qywfh_vp/cap4'
for dpi in [1, 1.5, 2]:
    payloads = []
    for p in [out / f'capture-pair-{dpi}-cdp.png', out / f'capture-pair-{dpi}-electron.png', reference / f'capture-pair-{dpi}-cdp.png']:
        with Image.open(p) as image:
            assert image.size == (200 * dpi, 24 * dpi)
            payloads.append(image.convert('RGBA').tobytes())
    assert payloads[0] == payloads[1] == payloads[2]
    pixels.append(dict(dpi=dpi, rgbaSha256=hashlib.sha256(payloads[0]).hexdigest()))
controls = []
for key, value in [('qualification', 'PASS'), ('formalAdmission', True), ('rootCause', 'RESOLVED'), ('productChanged', True), ('productConfigurationAdopted', True), ('cycles', 30), ('audioPairs', 0)]:
    corrupt = copy.deepcopy(analysis)
    corrupt[key] = value
    try:
        guard(corrupt)
    except AssertionError:
        controls.append(dict(id=key, status='REJECTED'))
    else:
        raise AssertionError('FALSE_PROMOTION_ACCEPTED: ' + key)
for name, mutate in [('cropped-warm-window', lambda v: v.__setitem__('rows', v['rows'][9:])),
                     ('missing-precise-counter', lambda v: v['rows'][0].pop('rendererHeap_usedSize'))]:
    corrupt = copy.deepcopy(analysis)
    mutate(corrupt)
    try:
        guard(corrupt)
    except AssertionError:
        controls.append(dict(id=name, status='REJECTED'))
    else:
        raise AssertionError('FALSE_COUNTER_ADMISSION: ' + name)
hashes = analysis['hashes'] | {str(BASE / 'analysis.json'): sha(BASE / 'analysis.json'), str(Path(__file__).resolve()): sha(__file__)}
audit = dict(identity='r16-current-renderer-natural-boundary-audit/1', status='PASS_INDEPENDENT_NATURAL_RENDERER_BOUNDARIES_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-source-artifact-bindings-and-unchanged-original-probe', 'single-terminal-original39-functional-lifetimes',
        '79-owned-process-boundaries-and-natural-counter-identities', '48-independent-fixed-series-recomputations', 'three-original-static-rgba-pairs', 'nine-false-attribution-and-cropping-rejections']],
    hashes=hashes, controls=controls, measuredByFinalDpi=analysis['measuredByFinalDpi'], staticPixels=pixels, recomputedSeries=48,
    cycles=39, frames=4680, ticks=ticks, audioPairs=1248, processBoundaries=79,
    productChanged=False, productConfigurationAdopted=False, rootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False, limitations=analysis['limitations'])
with (BASE / 'audit-result.json').open('x', encoding='utf8') as stream:
    json.dump(audit, stream, indent=2)
print(json.dumps(dict(status=audit['status'], cases=6, controls=len(controls), series=48, bindings=len(hashes))))
