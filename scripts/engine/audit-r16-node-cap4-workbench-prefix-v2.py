"""Independently audit one original functional prefix; never qualify RSS."""
import copy, hashlib, json, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


spec = read(BASE / 'contract.json')
assert spec['status'] == 'FROZEN_BEFORE_STUDIO_ACTOR'
assert spec['qualification'] == 'NOT_RUN' and not spec['formalAdmission']
assert not spec['productChanged'] and not spec['productConfigurationAdopted']
hashes = dict(spec['hashes'])
for p, h in hashes.items():
    assert sha(p) == h, p

mapped = set()
for p in Path(spec['buildRoot']).rglob('*.map'):
    m = read(p)
    for raw, text in zip(m['sources'], m['sourcesContent'], strict=True):
        # These accepted private build maps use relative paths only.
        assert not raw.startswith('file:'), raw
        source = (p.parent / raw).resolve()
        if not source.is_relative_to(ROOT) or any(part in ['node_modules', 'artifacts'] for part in source.parts):
            continue
        assert source.read_text(encoding='utf8') == text.replace('\r\n', '\n'), source
        assert hashes[str(source)] == sha(source)
        mapped.add(str(source))
assert len(mapped) == spec['currentMappedModules'] and len(mapped) >= 705
restored = Path(spec['probe']).read_text(encoding='utf8')
for e in reversed(spec['edits']):
    before, after = e['before'].replace('\r\n', '\n'), e['after'].replace('\r\n', '\n')
    assert restored.count(after) == 1
    restored = restored.replace(after, before)
assert restored == Path(spec['oldProbe']).read_text(encoding='utf8')
assert sha(spec['oldProbe']) == spec['oldProbeSha256']
assert spec['work'] == dict(cycles=3, distinctFramesPerCycle=120, voices=32, dpis=[1,1.5,2], originalPerCycleAssertionsChanged=False)

data = dict(terminal=read(BASE/'collection-terminal.json'), start=read(BASE/'execution-start.json'),
            startup=read(BASE/'cap4-startup.json'), raw=read(BASE/'workbench-result.json'),
            identity=read(BASE/'parent-identity.json'), initial=read(BASE/'initial-process-tree.json'),
            baseline=read(BASE/'baseline-fonts.json'),
            cycles=[read(BASE/f'cycle-{i}.json') for i in range(3)],
            spaces=[read(BASE/f'main-spaces-{i}.json') for i in range(3)])


def validate(v):
    t, start, startup, raw, identity, initial = [v[k] for k in ['terminal','start','startup','raw','identity','initial']]
    pid = identity['pid']
    assert t['status'] == 'TERMINAL' and t['exitCode'] == 0
    assert start['pid'] == t['pid'] == startup['pid'] == pid
    assert t['args'] == start['args'] == [spec['electron'], spec['flag'], spec['probe']]
    assert start['contractSha256'] == sha(BASE/'contract.json')
    assert startup['startup'] == '--max-semi-space-size=4' and startup['rendererSwitch'] == ''
    assert startup['mainOnlyClaim'] is False and startup['versions'] == raw['versions']
    assert raw['status'] == 'PASS' and raw['cycles'] == 3 and not raw.get('failure') and not raw['errors']
    assert raw['qualification'] == 'NOT_RUN' and raw['fullWorkbench'] and not raw['physicalOsInput']
    assert len(raw['cases']) == 1 and raw['cases'][0]['status'] == 'PASS'
    assert raw['cases'][0]['id'] == 'current-source-cap4-three-original-full-Workbench-cycles'
    assert initial['status'] == 'MEASURED' and initial['version'] == 'owned-process-tree/2'
    assert initial['rootPid'] == pid
    assert not [f for f in v['baseline'] if f['family'].startswith('NativeUiPinned')]
    assert len(v['cycles']) == len(v['spaces']) == 3
    tokens = set()
    for i, c in enumerate(v['cycles']):
        assert c['cycle'] == i and c['dpi'] == [1,1.5,2][i] and c['liveTransitionDpi'] == [1.5,2,1][i]
        assert c['parent'] == identity and c['token'] not in tokens
        tokens.add(c['token'])
        assert c['completedFrames'] == len(c['frames']) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        assert c['closeMs'] <= 2000
        frames = c['frames']
        assert len({f['captureSha256'] for f in frames}) == 120
        for n, f in enumerate(frames):
            assert f['frame'] == n and f['dpi'] == (c['dpi'] if n < 60 else c['liveTransitionDpi'])
            assert f['physical'] == [round(200*f['dpi']), round(24*f['dpi'])]
            assert f['text'].startswith('帧') and f['text'][1:].isdigit()
            assert f['captureBytes'] > 0 and 1 <= len(f['captures']) <= 20
            assert f['captures'][-1]['sha256'] == f['captureSha256']
            assert f['captures'][-1]['attempt'] == len(f['captures']) - 1
            if n:
                assert f['committedTick'] >= frames[n-1]['committedTick']
                assert f['completedAt'] >= frames[n-1]['completedAt']
        ready, closed = c['audioReady'], c['audioClosed']
        assert ready['resourceRequests'] == (i+1)*4 and ready['wavHashes'] == (i+1)*8
        assert ready['decodes'] == closed['decodes'] == 4
        assert ready['starts'] == closed['starts'] == closed['stops'] == (i+1)*32
        assert ready['liveCursors'] == 32 and len(ready['contexts']) == 1
        assert closed['contexts'] == [] and closed['liveCursors'] == 0
        assert c['retiredObserver'] == dict(width=0,height=0)
        assert len([f for f in c['liveFonts'] if f['family'].startswith('NativeUiPinned')]) == 1
        assert not [f for f in c['closedFonts'] if f['family'].startswith('NativeUiPinned')]
        for tree in [c['beforeCloseTree'],c['afterCloseTree']]:
            assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
            assert tree['rootPid'] == pid and tree['rootBirth'] == initial['rootBirth']
            assert not [p for p in tree['processes'] if p['name'] == 'studio-host-clock.exe']
        before = [p for p in c['beforeCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
        assert len(before) >= 2
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe']]
        for p in before:
            assert not [a for a in c['afterCloseTree']['processes'] if a['pid'] == p['pid'] and a['birthFileTime100ns'] == p['birthFileTime100ns']]
        s = v['spaces'][i]
        assert s['cycle'] == i and s['pid'] == pid and s['forcedGc'] is False and s['sampling'] is False
        young = [a for a in s['spaces'] if a['space_name'] == 'new_space']
        assert len(young) == 1 and 0 < young[0]['space_size'] <= 8*1024*1024
    assert raw['cases'][0]['frames'] == 360
    assert raw['cases'][0]['ticks'] == sum(c['committedTicks'] for c in v['cycles'])


validate(data)
controls = []
mutations = [
    ('missing-complete-cycle',lambda v: v['cycles'].pop()),
    ('duplicate-composed-capture',lambda v: v['cycles'][0]['frames'][1].update(captureSha256=v['cycles'][0]['frames'][0]['captureSha256'])),
    ('unretired-audio-context',lambda v: v['cycles'][1]['audioClosed'].update(contexts=[dict(state='running')])),
    ('renderer-startup-switch-retained',lambda v: v['startup'].update(rendererSwitch='--max-semi-space-size=4')),
    ('main-new-space-exceeds-frozen-bound',lambda v: next(s for s in v['spaces'][0]['spaces'] if s['space_name']=='new_space').update(space_size=16*1024*1024)),
    ('changed-parent-birth',lambda v: v['cycles'][2]['afterCloseTree'].update(rootBirth='corrupted')),
    ('retained-observer-canvas',lambda v: v['cycles'][0].update(retiredObserver=dict(width=200,height=24))),
]
for name, mutate in mutations:
    corrupt = copy.deepcopy(data)
    mutate(corrupt)
    try:
        validate(corrupt)
    except (AssertionError,KeyError,IndexError):
        controls.append(dict(id=name,status='PASS_REJECTED'))
    else:
        raise AssertionError('ACCEPTED_CORRUPTION:'+name)

observations = sorted(BASE.glob('process-observation-*-*.json'))
seen = {}
for p in observations:
    o = read(p)
    seen.setdefault(o['observation'], []).append(o)
assert set(seen) == set(range(7))
for index, rows in seen.items():
    rows.sort(key=lambda r:r['sample']['attempt'])
    assert [r['sample']['attempt'] for r in rows] == list(range(len(rows))) and len(rows) <= 3
    last = rows[-1]['sample']
    assert last['exit'] == 0 and not last['error'] and not last['killed']
    tree = json.loads(last['stdout'])
    expected = data['initial'] if index == 0 else data['cycles'][(index-1)//2]['beforeCloseTree' if index%2 else 'afterCloseTree']
    assert tree == expected

reference = ROOT/'artifacts/engine-functional/r16-current-renderer-boundaries/prepared-9ifn3vea/actor'
pixels = []
for dpi in [1,1.5,2]:
    g = read(BASE/f'capture-pair-{dpi}-geometry.json')
    assert g['before'] == g['after'] and g['zoom'] == dpi and g['before']['dpi'] == dpi
    paths = [BASE/f'capture-pair-{dpi}-cdp.png',BASE/f'capture-pair-{dpi}-electron.png',reference/f'capture-pair-{dpi}-cdp.png']
    images = []
    for p in paths:
        with Image.open(p) as img:
            assert img.size == (round(200*dpi),round(24*dpi))
            images.append(img.convert('RGBA').tobytes())
        hashes[str(p)] = sha(p)
    assert images[0] == images[1] == images[2]
    pixels.append(dict(dpi=dpi,rgbaSha256=hashlib.sha256(images[0]).hexdigest()))
for p in BASE.iterdir():
    if p.is_file() and p.suffix in ['.json','.png','.txt']:
        hashes[str(p)] = sha(p)
hashes[str(Path(__file__).resolve())] = sha(__file__)
for p,h in hashes.items(): assert sha(p) == h,p

result = dict(identity='r16-node-cap4-workbench-prefix-audit/1',status='PASS_CURRENT_WORKBENCH_FUNCTIONAL_PREFIX_ONLY',
              cases=[dict(id=k,status='PASS') for k in ['immutable-source-build-and-original-probe-reversal','all-original-three-full-cycle-frame-audio-dpi-retirements','owned-parent-birth-and-seven-original-os-observations','startup-switch-removal-and-natural-main-space-bound','three-within-parent-and-prior-static-row-pixel-pairs']],
              controls=controls,currentMappedModules=len(mapped),cycles=3,frames=360,ticks=sum(c['committedTicks'] for c in data['cycles']),
              audioPairs=96,processBoundaries=7,mainSpaceBytes=[next(s['space_size'] for s in m['spaces'] if s['space_name']=='new_space') for m in data['spaces']],
              actualElectronVersion=data['raw']['versions']['electron'],actualNodeVersion=data['raw']['versions']['node'],
              staticRowPixels=pixels,consoleErrors=data['raw']['consoleErrors'],hashes=hashes,
              productChanged=False,productConfigurationAdopted=False,mainOnlyClaim=False,qualification='NOT_RUN',formalAdmission=False,
              scope='Current 918 mapped Workbench source modules and consumed artifacts are bound; no proof of recompilation of unrelated native binaries. Actual original three complete UI200/audio32 changing-frame/live-DPI cycles and retirement assertions only. Main natural spaces sampled after original RSS reads; no forced GC/profiler. No actual other cold Worker task heap sizing/throughput,first-warm or fixed9+30x3 memory admission,wholeSDK/human-MCP admission or causal root finding.')
with (BASE/'audit-result.json').open('x',encoding='utf8') as f: json.dump(result,f,indent=2)
print(json.dumps({k:result[k] for k in ['status','currentMappedModules','cycles','frames','ticks','audioPairs','mainSpaceBytes'] }|dict(cases=5,controls=len(controls),bindings=len(hashes))))
