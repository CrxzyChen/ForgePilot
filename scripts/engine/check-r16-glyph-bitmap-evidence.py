"""Audit glyph bitmap work, actual rendering and unchanged lifecycle budgets."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-glyph-bitmap'
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=BASE))
bindings, cases = {}, []


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        sha = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or sha == expected, str(path)
    bindings[str(path)] = sha
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def gate(path, count, baseline=False, archives=None):
    value = read(path)
    assert len(value['cases']) == count and value['skips'] == value['changedInputs'] == []
    assert value['failures'] == [c for c in value['cases'] if c['status'] == 'FAIL']
    for source, sha in value['hashes'].items():
        actual = Path(path).parent / value['sourceSnapshots'][source] if baseline else (archives or {}).get(source, source)
        bind(actual, sha)
    for source, sha in value['artifactHashes'].items():
        bind(source, sha)
    return value


def native_work():
    before = gate('artifacts/engine-functional/R16/glyph-bitmap-baseline/run-PTaGPv/result.json', 8, True)
    experiment = gate('artifacts/engine-functional/R16/glyph-bitmap-experiment/run-xT2kEo/result.json', 8, archives={
        'scripts/engine/check-r16-glyph-bitmap.ts': BASE/'driver-before-product-mode.ts',
        'scripts/engine/r16-glyph-bitmap-probe.ts': BASE/'probe-before-type-annotation.ts',
        'studio/electron/renderer/native-ui-glyph-cache-v2.ts': BASE/'original-glyph-cache.ts',
    })
    after = gate('artifacts/engine-functional/R16/glyph-bitmap-product/run-NxjJn0/result.json', 8)
    assert before['status'] == 'FAIL' and len(before['failures']) == 2
    assert [c['id'] for c in before['failures']] == ['3072-glyph-context-work-bound-and-warm-hits', 'all-retained-owner-surfaces-zero-after-disposal']
    assert experiment['status'] == after['status'] == 'PASS'
    assert [c['id'] for c in before['cases']] == [c['id'] for c in after['cases']]
    frozen = bind(BASE/'probe-before-type-annotation.ts').read_text(encoding='utf8')
    current = bind('scripts/engine/r16-glyph-bitmap-probe.ts').read_text(encoding='utf8')
    assert current.replace('Reflect.apply(transfer.value, this, args) as ImageBitmap', 'Reflect.apply(transfer.value, this, args)') == frozen
    raw = read(BASE/'run-yBrxSm/result.json')
    assert raw['bitmap']['work']['contexts'] == 3073
    assert after['cases'][3]['details']['contexts'] == 2
    assert after['cases'][3]['details']['rasterizations'] == 3072
    assert after['cases'][7]['details']['bitmaps'] == after['cases'][7]['details']['closed'] == 8197
    assert after['cases'][6]['details']['transferFailure'] == 'CHECKED'
    for a, b in zip(before['cases'][0]['details']['pictures'], after['cases'][0]['details']['pictures']):
        assert a['dpi'] == b['dpi']
        pixels = [bind(p).read_bytes() for p in [a['original'], a['candidate'], b['original'], b['candidate']]]
        assert all(p == pixels[0] for p in pixels)
    spec = read('docs/testing/R16-GLYPH-BITMAP.json'); bind(spec['source'], spec['sha256'])
    assert bind('studio/electron/renderer/native-ui-glyph-cache-v2.ts').read_bytes() == bind(BASE/'run-g0SrcX/candidate.ts').read_bytes()
    return {'beforeContexts': 3073, 'afterContexts': 2, 'glyphs': 3072, 'closedBitmaps': 8197,
            'originalCasesPreserved': 8, 'exactPixelDpi': [1, 1.5, 2], 'rssQualification': 'NOT_RUN'}


def paint():
    safety = gate('artifacts/engine-functional/R16/ui2-paint-reuse-safety/run-ywR4z6/result.json', 1)
    paint_gate = gate('artifacts/engine-functional/R16/ui2-studio-paint-dpi-1.5/run-Ia2WoR/result.json', 1)
    for value, count in [(safety, 3), (paint_gate, 7)]:
        raw = read(value['cases'][0]['details']['receipt'])
        assert value['status'] == raw['status'] == 'PASS' and len(raw['cases']) == count
        assert all(c['status'] == 'PASS' for c in raw['cases'])
    # Only current workspace binding and the required ordinary font-verification
    # fixture port changed; all original failure/atomicity assertions remain.
    source = bind('scripts/engine/check-r16-ui2-paint-reuse-safety.ts').read_text(encoding='utf8')
    source = source.replace("path==='Cargo.toml'||path==='Cargo.lock'?rust.hashes[path]:hash", 'hash')
    source = source.replace('  "Cargo.toml",\n  "Cargo.lock",\n', '')
    source = source.replace('dispatchNativeUi,dispatchNativeUiResource,dispatchNativeUiFontVerification', 'dispatchNativeUi,dispatchNativeUiResource')
    source = source.replace("bind(IPC_CHANNELS.workspaceNativeUiFontVerification,(project,token,id)=>dispatchNativeUiFontVerification(registry,root,project,token,id,()=>true));\n", '')
    assert source == bind(BASE/'original-paint-safety-driver.ts').read_text(encoding='utf8')
    return {'realPaintCases': 7, 'failureDeliveryCases': 3, 'originalAssertionsPreserved': True}


def integration():
    six_path, pressure_path, long_path = sys.argv[1:4]
    six = gate(six_path, 2)
    pressure = gate(pressure_path, 1)
    long = gate(long_path, 2)
    assert six['status'] == pressure['status'] == 'PASS'
    raw = read(pressure['cases'][0]['details']['receipt'])
    assert raw['status'] == 'PASS' and len(raw['cases']) == 4 and all(c['status'] == 'PASS' for c in raw['cases'])
    assert len(raw['trace']) == 3072 and len(raw['repeatedInputs']) == 120
    assert raw['warm']['glyphs']['peakEntries'] == 2048
    assert raw['repeated']['glyphs'] == raw['warm']['glyphs']
    assert raw['repeated']['pixelHash'] == raw['warm']['pixelHash']
    for row in raw['trace']:
        assert row['glyphs']['entries'] <= 2048 and row['glyphs']['bytes'] <= 32*1048576
        assert row['glyphs']['retiredVisibleSources'] == 0
        assert row['audio']['liveCursors'] == 32
    assert raw['closedGlyphs']['entries'] == raw['closedGlyphs']['bytes'] == 0
    assert raw['closedGlyphs']['retired'] == raw['closedGlyphs']['rasters']
    reports = []
    for value, count in [(six, 6), (long, 30)]:
        original = read(value['cases'][0]['details']['receipt'])
        assert original['status'] == 'PASS' and original['cycles'] == count
        raw_dir = Path(value['cases'][0]['details']['receipt']).parent
        cycles = read(raw_dir/'cycles.json')
        budgets = read(raw_dir/'cycle-budgets.json')
        assert len(cycles) == len(budgets['measurements']) == count
        assert budgets['postCycleGrowthBudgetMiB'] == 32 and budgets['closeBudgetMs'] == 2000
        warm = cycles[0]['afterCloseTree']; samples = []
        for index, (cycle, sample) in enumerate(zip(cycles, budgets['measurements'])):
            assert cycle['cycle'] == index and cycle['completedFrames'] == len(cycle['frames']) == 120
            assert cycle['committedTicks'] == cycle['lastTick'] - cycle['firstTick'] >= 120
            assert len({f['captureSha256'] for f in cycle['frames']}) == 120
            assert cycle['retiredObserver'] == {'width': 0, 'height': 0}
            assert cycle['dpi'] == [1, 1.5, 2][index % 3]
            assert cycle['liveTransitionDpi'] == [1, 1.5, 2][(index+1) % 3]
            assert cycle['audioClosed']['starts'] == cycle['audioClosed']['stops'] == (index+1)*32
            assert cycle['audioReady']['decodes'] == (index+1)*4
            for frame in cycle['frames']:
                assert frame['dpi'] == (cycle['dpi'] if frame['frame'] < 60 else cycle['liveTransitionDpi'])
                assert frame['physical'][0] == 200*frame['dpi']
                assert frame['captures'][-1]['sha256'] == frame['captureSha256']
            tree = cycle['afterCloseTree']; assert tree['rootBirth'] == warm['rootBirth']
            assert all(p['status'] == 'MEASURED' for p in tree['processes'])
            growth = (tree['rssBytes'] - warm['rssBytes']) / 1048576
            assert sample['growthMiB'] == growth and sample['closeMs'] == cycle['closeMs']
            assert cycle['audioReady']['liveCursors'] == 32
            assert cycle['audioClosed']['liveCursors'] == 0 and cycle['audioClosed']['contexts'] == []
            samples.append(growth)
        passed = max(samples) <= 32 and max(c['closeMs'] for c in cycles) <= 2000
        assert (value['cases'][1]['status'] == 'PASS') == passed
        reports.append({'cycles': count, 'gate': value['status'], 'maxGrowthMiB': max(samples), 'finalGrowthMiB': samples[-1],
                        'maxCloseMs': max(c['closeMs'] for c in cycles), 'frames': count*120,
                        'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': count*32})
    return {'pressureUpdates': 3072, 'unchangedInputs': 120, 'allObservedGlyphsClosed': True, 'lifecycles': reports,
            'scope': 'Integrity audit; a memory failure remains a failure.'}


for name, fn in [('frozen-baseline-native-work-pixels-and-lifetimes', native_work),
                 ('original-real-renderer-paint-and-failed-delivery', paint),
                 ('ordinary-mixed-glyph-pressure-and-original-memory-budgets', integration)]:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})
bind(__file__)
failures = [c for c in cases if c['status'] == 'FAIL']
result = {'identity': 'r16-glyph-bitmap-evidence/1', 'status': 'FAIL' if failures else 'PASS', 'cases': cases,
          'failures': failures, 'skips': [], 'hashes': bindings, 'qualification': 'NOT_RUN'}
(OUT/'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'status': result['status'], 'cases': len(cases), 'output': str(OUT/'result.json')}))
sys.exit(bool(failures))
