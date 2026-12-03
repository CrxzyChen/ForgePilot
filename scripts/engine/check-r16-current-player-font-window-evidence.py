"""Audit actual200 input, replacement glyphs and missing-face window evidence."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
run = Path(sys.argv[1]).resolve()
out = Path(tempfile.mkdtemp(prefix='audit-', dir=run))
bindings, cache, cases = {}, {}, []


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def read(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def check(name, fn):
    try:
        cases.append(dict(id=name, status='PASS', details=fn()))
    except Exception:
        cases.append(dict(id=name, status='FAIL', error=traceback.format_exc()))


driver = read(run / 'result.json')
gates = {name: read(path) for name, path in driver['receipts'].items()}
gates['face'] = read(sys.argv[2])


def integrity():
    assert driver['status'] == 'CURRENT_ACTUAL200_INPUT_AND_FONT_PASS'
    assert driver['qualification'] == 'NOT_RUN' and driver['failure'] is None
    counts = dict(build=1, input=8, inputAudit=7, font=3, face=3)
    checked = 0
    for receipt in [driver, *gates.values()]:
        for field in ['hashes', 'artifactHashes']:
            for path, expected in receipt.get(field, {}).items():
                assert sha(path) == expected, path
                bindings[str((ROOT / path).resolve())] = expected
                checked += 1
    for name, expected in counts.items():
        gate = gates[name]
        assert gate['status'] == 'PASS' and len(gate['cases']) == expected
        assert all(c['status'] == 'PASS' for c in gate['cases'])
        for field in ['failures', 'skips', 'changedInputs']:
            assert gate.get(field, []) == []
    previous = read('artifacts/engine-functional/R16/font-profile-player-window-dpi200/run-2lMc0W/result.json')
    assert [c['id'] for c in gates['font']['cases']] == [c['id'] for c in previous['cases']]
    return dict(checkedBindings=checked, gateCases=counts, actualDpi=192)


def precondition():
    contract = read('docs/testing/R16-PLAYER-FOCUS-PRECONDITION.json')
    snapshots = read(contract['beforeSnapshots'])
    helper = 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py'
    entry = next(value for key, value in snapshots.items() if (ROOT / key).resolve() == (ROOT / helper).resolve())
    original = (ROOT / entry['snapshot']).read_text(encoding='utf8')
    current = (ROOT / helper).read_text(encoding='utf8')
    insertion = """        # Establish the posted-input fixture's active/focused precondition.
        # winit emits Focused(false) only when both flags were previously true.
        # Only this PID-owned HWND receives messages; no foreground API is used.
        setup = [{'message': 0x86, 'wparam': 1, 'lparam': 0},
                 {'message': 0x7, 'wparam': 0, 'lparam': 0}]
        for event in setup:
            assert user.PostMessageW(result, event['message'], event['wparam'], event['lparam'])
        report['syntheticInitialFocusSetup'] = setup
"""
    assert current.count(insertion) == 1 and current.replace(insertion, '') == original
    failed = read(contract['failure'])
    assert [c['status'] for c in failed['cases']] == ['FAIL'] + ['PASS'] * 7
    recorded = next(h for p, h in failed['hashes'].items() if Path(p).resolve() == (ROOT / helper).resolve())
    assert recorded == entry['sha256'] == sha(entry['snapshot'])
    for entry in snapshots.values():
        assert sha(entry['snapshot']) == entry['sha256']
        bindings[str((ROOT / entry['snapshot']).resolve())] = entry['sha256']
    old_face = read('artifacts/engine-functional/R16/font-face-player-window-dpi200/run-Ki42rX/result.json')
    assert [c['status'] for c in old_face['cases']] == ['FAIL', 'PASS', 'FAIL']
    face_runner = ROOT / 'scripts/engine/check-r16-font-face-player-window.ts'
    old_runner = ROOT / 'artifacts/engine-functional/r16-font-face-player-window/run-NOlmNv/runner-before-document-diagnostic.ts'
    assert sha(old_runner) == next(h for p, h in old_face['hashes'].items() if Path(p).resolve() == face_runner)
    assert face_runner.read_text(encoding='utf8') == old_runner.read_text(encoding='utf8').replace(
        "{ code: 'UI_FONT_FALLBACK', node: null, codepoint: null }",
        "{ code: 'UI_FONT_FALLBACK', document: 'ui:main', node: null, codepoint: null }")
    bindings[str(old_runner)] = sha(old_runner)
    source = read(contract['dependencySource'])
    for path, entry in source['files'].items():
        assert sha(path) == sha(entry['snapshot']) == entry['sha256']
        bindings[str(Path(path).resolve())] = entry['sha256']
        bindings[str((ROOT / entry['snapshot']).resolve())] = entry['sha256']
    complete = read(gates['input']['cases'][0]['details']['receipt'])
    assert complete['syntheticInitialFocusSetup'] == contract['setup']
    assert complete['cases'][-1]['activationText'] == '触发8'
    assert complete['cases'][-1]['releaseText'] == '释放2'
    late = next(c for c in complete['cases'] if c['id'] == 'late-keyup-after-blur-does-not-release-twice')
    assert late['expected'] == late['actual'] == []
    return dict(wrapperChanges='Only posted active/focus setup', originalFullJourney='PASS',
                lateKeyup=[], finalGameReleases=2, historicalFailure='PRESERVED',
                historicalInternalFocusFlags='NOT_MEASURED')


def pixels_and_policy(name):
    gate = gates[name]
    roots = [Path(c['details']['receipt']).parent for c in gate['cases'][:2]]
    reports = [read(p / 'result.json') for p in roots]
    before = [r['close']['close']['nativeUiRetirement']['before'] for r in reports]
    if name == 'font':
        assert before[0]['diagnostics'] == [{'code': 'UI_GLYPH_REPLACEMENT', 'document': 'ui:main', 'node': 'title', 'codepoint': 0x10ffff}]
        assert before[1]['diagnostics'] == []
        assert [next(n['text'] for n in r['retained'] if n['id'] == 'title') for r in before] == ['中文\U0010ffff\U0010ffff', '中文\ufffd\ufffd']
    else:
        assert before[0]['diagnostics'] == [{'code': 'UI_FONT_FALLBACK', 'document': 'ui:main', 'node': None, 'codepoint': None}]
        assert before[1]['diagnostics'] == []
        details = [c['details'] for c in gate['cases'][:2]]
        assert details[0]['requestedFace'] == 'font:unknown'
        assert details[0]['missingFace'] == 'bundled-default'
        assert details[0]['rejectCode'] == 'NATIVE_UI_FONT_UNAVAILABLE'
        assert details[1]['requestedFace'] == details[0]['explicitBundledFace'] == 'font:noto-sans-sc'
        assert details[1]['missingFace'] == 'reject'
        assert details[0]['originalTitle'] == details[1]['originalTitle']
        assert [next(n['text'] for n in r['retained'] if n['id'] == 'title') for r in before] == [details[0]['originalTitle']] * 2
    comparisons = []
    for stage, recorded in zip(['initial', 'scrolled', 'scrolled-hit'], gate['cases'][2]['details']):
        images = []
        for root in roots:
            with Image.open(root / (stage + '.png')) as im:
                assert im.size == (1280, 1160)
                images.append(im.convert('RGB').crop((0, 0, 1280, 110)) if name == 'font' else im.convert('RGB'))
        assert images[0].tobytes() == images[1].tobytes(), stage
        digest = hashlib.sha256(images[0].tobytes()).hexdigest()
        ink = sum(1 for r, g, b in images[0].crop((0, 0, 1280, 110)).getdata() if r > 200 and g > 200 and b > 200)
        assert recorded == dict(name=stage, ink=ink, pixelSha256=digest) and ink > 0
        comparisons.append(dict(stage=stage, comparedPixels=images[0].width * images[0].height, ink=ink))
    return dict(policy=name, independentWindows=2, comparisons=comparisons)


def window_ownership():
    identities = set()
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    original = read(gates['input']['cases'][1]['details']['receipt'])
    for name in ['font', 'face']:
        for item in gates[name]['cases'][:2]:
            path = Path(item['details']['receipt']); result = read(path)
            assert result['status'] == 'PASS' and result['failures'] == result['skips'] == []
            assert [c['id'] for c in result['cases']] == [c['id'] for c in original['cases']]
            assert all(c['status'] == 'PASS' for c in result['cases'])
            for current, prior in zip(result['cases'], original['cases']):
                if 'expected' in prior:
                    assert current['actual'] == current['expected'] == prior['expected']
            assert result['dpi'] == 2 and result['clientPhysical'] == [2560, 1440]
            selected = result['monitorSelection']; assert selected['verifiedWindowDpi'] == 192
            assert selected['selected']['effectiveDpi'] == [192, 192]
            left, top, right, bottom = selected['selected']['workPhysical']
            x, y, xx, yy = selected['initialPanelPhysical']
            assert left <= x < xx <= right and top <= y < yy <= bottom
            assert result['syntheticInitialFocusSetup'] == original['syntheticInitialFocusSetup']
            identities.add((result['pid'], result['birthFiletime100ns']))
            raw = [json.loads(line) for line in (path.parent / 'stdout.txt').read_text(encoding='utf8').splitlines()]
            assert result['close'] in raw and result['audio'] in raw
            assert result['close']['ok'] and result['close']['close']['status'] == 'completed'
            retired = result['close']['close']['nativeUiRetirement']
            assert retired['status'] == 'completed' and retired['after']['closed']
            assert retired['after']['glyphResidency'] == dict(entries=0, leasedEntries=0, payloadBytes=0)
            assert retired['after']['retained'] == [] and retired['after']['paintNodes'] == 0
            audio = result['audio']; assert audio['retired'] and audio['status'] == 'complete'
            assert not audio['clockFailed'] and not audio['truncated'] and audio['failure'] is None
            starts = [r for r in audio['records'] if r['stage'] == 'device-start-accepted']
            stops = [r for r in audio['records'] if r['stage'] == 'device-stop-issued']
            assert len(starts) == len(stops) == 32
            assert {r['voice']['id'] for r in starts} == {r['voice']['id'] for r in stops} == expected
            assert all(r['reason'] == 'output-stop' for r in stops)
    assert len(identities) == 4
    return dict(independentPidBirths=4, fontWindows=4, audioStartStopPairs=128,
                glyphOwnersClosed=4, physicalInput='NOT_RUN')


check('current-build-runners-fixtures-and-raw-artifact-bindings', integrity)
check('minimal-owned-focus-precondition-and-failed-source-retention', precondition)
check('real-missing-glyph-equals-explicit-replacement-title-pixels', lambda: pixels_and_policy('font'))
check('missing-face-equals-explicit-bundled-font-complete-panels', lambda: pixels_and_policy('face'))
check('four-real-font-windows-original-input-audio-and-owner-retirement', window_ownership)
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = dict(identity='r16-current-player-font-window-evidence/1',
              status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              qualification='NOT_RUN', cases=cases, hashes=bindings,
              scope='Actual192DPI synthetic functional input/font display only; not full P85-01 or performance qualification.')
(out / 'result.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], cases=cases), ensure_ascii=False))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
