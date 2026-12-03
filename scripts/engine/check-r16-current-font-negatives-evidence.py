"""Audit raw font evidence and current bindings without accepting all UI cases."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
run = Path(sys.argv[1]).resolve()
out = Path(tempfile.mkdtemp(prefix='audit-', dir=run))
bindings, cases, cache = {}, [], {}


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


def integrity():
    assert driver['status'] == 'CURRENT_SCOPED_CASES_PASS' and driver['failure'] is None
    assert not driver['changedInputs'] and driver['qualification'] == 'NOT_RUN'
    assert driver['originalRunnersPreserved'] and driver['historicalReceiptsPreserved']
    previous = read(run / 'prior-applicability.json')
    assert any(x['changedBindings'] for x in previous.values())
    checked = 0
    for receipt in [driver, *gates.values()]:
        for field in ['hashes', 'artifactHashes']:
            for path, digest in receipt[field].items():
                assert sha(path) == digest, path
                bindings[str((ROOT / path).resolve())] = digest
                checked += 1
    counts = dict(profile=3, resources=5, host=3, renderer=1, rendererPhysical200=1)
    for name, gate in gates.items():
        assert gate['status'] == 'PASS' and len(gate['cases']) == counts[name]
        assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
        old_name = 'rendererPhysical200' if name == 'renderer' else name
        old = read(previous[old_name]['receipt'])
        assert [c['id'] for c in gate['cases']] == [c['id'] for c in old['cases']]
        assert all(c['status'] == 'PASS' for c in gate['cases'])
    return dict(checkedBindings=checked, originalCases=13, staleScopes=len(previous))


def coverage_and_capacity():
    gate = gates['profile']
    path = next(p for p in gate['artifactHashes'] if p.replace('\\', '/').endswith('/player-coverage.json'))
    raw = read(path)
    assert raw['unicodeScalars'] == 1112064 and len(raw['supported']) == 30891
    assert len(set(raw['supported'])) == 30891 and 0xfffd in raw['supported'] and 0x10ffff not in raw['supported']
    assert raw['replacementGlyph'] == 31036 and raw['regular400']
    rows = [c['details'] for c in gates['resources']['cases']]
    assert rows[0]['unicodeScalars'] == 1112064 and rows[0]['supported'] == 30891
    assert rows[0]['retainedBytes'] == 13656 and rows[0]['noCallerBufferReference']
    assert rows[1]['replacement'] == 'AVAILABLE_FONT_PROFILE_2' and rows[1]['originalTextUnchanged']
    assert rows[2]['negativeChecks'] == 8 and rows[3]['negativeChecks'] == 5
    assert rows[4]['decodedBytes'] == 268435456 and rows[4]['fifthUniqueRejected'] and rows[4]['aliasAtCapacityAccepted']
    return dict(unicodeScalars=1112064, supported=30891, imageNegativeVectors=13, decodedCapacityBytes=268435456)


def publications():
    rows = [c['details'] for c in gates['host']['cases']]
    fallback, atomic, owners = [read(row['frames']) for row in rows]
    assert len(fallback) == rows[0]['publications'] == 6
    assert [d['code'] for frame in fallback for d in frame['diagnostics']] == ['UI_FONT_FALLBACK']
    assert rows[1]['fontRejectionNativeWrites'] == 0 and rows[1]['continuation']
    titles = [n['text'] for frame in atomic for n in frame['updates'] if n['id'] == 'title']
    assert '尚未提交' not in titles and '原生拒绝的批次' not in titles and '后续修改成功' in titles
    assert rows[2]['invalidReplacementPreservesLive'] and rows[2]['oldToken'] != rows[2]['newToken']
    assert owners[0]['token'] == rows[2]['oldToken'] and all(f['token'] == rows[2]['newToken'] for f in owners[1:])
    frames = read(gates['profile']['cases'][2]['details']['frames'])
    assert len(frames) == 6
    assert [d['codepoint'] for d in frames[0]['diagnostics']] == [0x10ffff, 0x10fffe]
    assert all(not f['diagnostics'] for f in frames[1:])
    original = '中文\U0010ffff\U0010ffff\U0010fffe'
    title_text = [n['text'] for f in frames for n in f['updates'] if n['id'] == 'title']
    assert title_text == [original, original, '恢复']
    return dict(fallbackPublications=len(fallback), atomicPublications=len(atomic),
                ownerPublications=len(owners), replacementPublications=len(frames), failedBatchVisibleWrites=0)


def rendered_pixels():
    scale, physical = [read(gates[k]['cases'][0]['details']['path']) for k in ['renderer', 'rendererPhysical200']]
    assert [c['dpi'] for c in scale['cases']] == [1, 1.5, 2]
    assert [c['dpi'] for c in physical['cases']] == [2]
    for raw in [scale, physical]:
        assert raw['status'] == 'PASS' and raw['staleFont'] == 'NATIVE_UI_FONT_CHANGED'
        for c in raw['cases']:
            assert c['ink'] > 0 and c['exactReplacementPixels'] and c['originalTextRetained'] and c['unchangedFrameReused']
    environment = physical['environment']
    assert physical['browserDpr'] == 2 and environment['zoomFactor'] == 1 and environment['physicalDpi200']
    assert environment['selected']['id'] == environment['actualDisplay'] and environment['selected']['scaleFactor'] == 2
    assert not any(d['scaleFactor'] == 1.5 for d in environment['displays'])
    assert scale['cases'][-1]['ink'] == physical['cases'][0]['ink']
    return dict(surfaceScalePixelComparisons=3, actual200PercentPixelComparisons=1,
                actualAvailableDisplayScales=[d['scaleFactor'] for d in environment['displays']],
                retirement='Original unchanged post-dispose assertions executed; recorded work snapshot is pre-dispose and is not a terminal counter snapshot.',
                limitation='Raw renderer reports establish executed exact-pixel assertions; no standalone exported pixel image or full Workbench journey is inferred.')


check('current-closure-original-case-identities-and-history', integrity)
check('raw-font-scalars-and-exact-resource-capacity', coverage_and_capacity)
check('raw-fallback-atomicity-and-token-replacement', publications)
check('current-production-surface-and-actual200-replacement', rendered_pixels)
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = dict(identity='r16-current-font-negatives-evidence/1',
              status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              cases=cases, hashes=bindings, qualification='NOT_RUN',
              scope='Font/resource subset only; remaining formal C2 layout/input/ordinary-host and Player coverage is separate.')
(out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(output=str(out / 'result.json'), status=report['status'], cases=cases), ensure_ascii=False))
raise SystemExit(int(report['status'] != 'PASS'))
