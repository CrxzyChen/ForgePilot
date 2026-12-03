"""Original independent lifecycle audit with only actual192DPI geometry changes."""
from pathlib import Path
original_audit = Path('scripts/engine/check-r16-player-lifecycle-evidence.py')
prefix = original_audit.read_text(encoding='utf8').split("\nbase = Path('artifacts/engine-functional/r16-player-lifecycle-evidence')", 1)[0]
specializations = {
    'assert image.size == (608, 24)': 'assert image.size == (1216, 48)',
    'assert live.size == closed.size == (640, 580)': 'assert live.size == closed.size == (1280, 1160)',
    'positions = [(22, 554), (34, 554), (22, 566), (34, 566)]': 'positions = [(44, 1108), (68, 1108), (44, 1132), (68, 1132)]',
    "assert raw['dpi'] == 1 and raw['clientPhysical'] == [1280, 720]": "assert raw['dpi'] == 2 and raw['clientPhysical'] == [2560, 1440]",
    "'actualDpi': 1,": "'actualDpi': 2,",
}
for before, after in specializations.items():
    assert prefix.count(before) == 1, before
    prefix = prefix.replace(before, after)
exec(compile(prefix, str(original_audit), 'exec'))
hashes[str(original_audit)] = digest(original_audit)


def attached_monitor_and_fixture():
    selected = raw['monitorSelection']; monitor = selected['selected']
    assert selected['readOnlyDisplayConfiguration'] and monitor in selected['inventory']
    assert monitor['effectiveDpiHR'] == 0 and monitor['effectiveDpi'] == [192, 192]
    assert selected['verifiedWindowDpi'] == 192 and selected['initialWindowDpi'] in [96, 192]
    left, top, right, bottom = monitor['workPhysical']
    x, y, xx, yy = selected['initialPanelPhysical']
    assert left <= x < xx <= right and top <= y < yy <= bottom
    project = Path(raw['command'][2]).parent
    source_hashes = [digest(project/'ui/main.ui.json'), digest(project/'ui/alternate.ui.json')]
    assert source_hashes[0] != source_hashes[1]
    for index, cycle in enumerate(raw['cycles']):
        before = cycle['retirementEvent']['details']['retirement']['before']
        assert before['dpi'] == 2 and before['viewport'] == [1280, 720]
        assert before['sourceSha256'] == source_hashes[index % 2]
        title = next(n['text'] for n in before['retained'] if n['id'] == 'title')
        assert title == ('主场景生命周期' if index % 2 == 0 else '新场景生命周期')
    process = read(root/'process.json')
    assert process['command'][3].replace('\\', '/').endswith('/check-r16-player-lifecycle-dpi200-window.py')
    original = Path('scripts/engine/check-r16-player-lifecycle.ts').read_text(encoding='utf8')
    expected = original.replace("resolve('artifacts/engine-functional/r16-player-lifecycle')", "resolve('artifacts/engine-functional/r16-player-lifecycle-dpi200')")
    expected = expected.replace("'player-lifecycle-dpi100'", "'player-lifecycle-dpi200'").replace('ACTUAL_SAME_PARENT_30CYCLE_DIAGNOSTIC_NOT_FULL_QUALIFICATION', 'ACTUAL_DPI200_SAME_PARENT_30CYCLE_DIAGNOSTIC_NOT_FULL_QUALIFICATION')
    expected = expected.replace("resolve('scripts/engine/check-r16-player-lifecycle-window.py')", "resolve('scripts/engine/check-r16-player-lifecycle-dpi200-window.py')")
    expected = expected.replace("[process.argv[1]!, ...Object.keys", "[process.argv[1]!, 'scripts/engine/check-r16-player-lifecycle.ts', 'scripts/engine/check-r16-player-lifecycle-dpi200-window.py', 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py', 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'docs/testing/R16-MIXED-PLAYER-DPI200-INPUT.json', 'docs/testing/R16-PLAYER-LIFECYCLE-DPI200.json', ...Object.keys")
    assert Path('scripts/engine/check-r16-player-lifecycle-dpi200.ts').read_text(encoding='utf8') == expected, 'LIFECYCLE_FIXTURE_OR_ASSERTIONS_CHANGED'
    assert len(raw['geometrySpecialization']) == 3
    return {'GetDpiForWindow': 192, 'initialWindowDpi': selected['initialWindowDpi'], 'actualUiDpi': 2, 'cycles': 30, 'displaySettingChanges': 0, 'originalFixtureAssertionsPreserved': True, 'reopenedAdmittedUiSources': 29, 'alternatingUiSourceHashes': source_hashes, 'warmDpiRotation': 'NOT_RUN', 'externalFileHotReload': 'NOT_CLAIMED'}


case('actual192DPI-owned-monitor-and-original-fixture', attached_monitor_and_fixture)
base = Path('artifacts/engine-functional/r16-player-lifecycle-dpi200-evidence'); base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
result = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', 'scope': 'One actual192DPI ordinary Player30cycle repetition;not rotating DPI or fullR16qualification', 'cases': cases, 'hashes': hashes, 'specializations': specializations, 'qualification': 'NOT_RUN'}
(out/'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'status': result['status'], 'passed': sum(c['status'] == 'PASS' for c in cases), 'total': len(cases), 'output': str(out)}))
sys.exit(0 if result['status'] == 'PASS' else 1)
