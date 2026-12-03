"""Original independent input audit plus actual192DPI and owned-panel geometry."""
from pathlib import Path
audit_source = Path('scripts/engine/check-r16-mixed-player-input-evidence.py')
prefix = audit_source.read_text(encoding='utf8').split('\ndef prior_capture():', 1)[0]
exec(compile(prefix, str(audit_source), 'exec'))
hashes[str(audit_source)] = digest(audit_source)

def actual_monitor():
    for item, result in zip(gate['cases'], results):
        selected = result['monitorSelection']; monitor = selected['selected']
        assert selected['readOnlyDisplayConfiguration']
        assert monitor in selected['inventory'] and monitor['effectiveDpiHR'] == 0
        assert monitor['effectiveDpi'] == [192, 192]
        assert selected['verifiedWindowDpi'] == 192 and result['dpi'] == 2
        assert result['clientPhysical'] == [2560, 1440]
        assert selected['wholeDecoratedWindowFit'] is False
        left, top, right, bottom = monitor['workPhysical']
        x, y, xx, yy = selected['initialPanelPhysical']
        assert left <= x < xx <= right and top <= y < yy <= bottom
        cx, cy = selected['initialClientOriginPhysical']
        assert [x, y, xx, yy] == [cx+80, cy+80, cx+1360, cy+1240]
        if 'wheel' not in result:
            assert result['resizes'] == [{'logical': [1200, 680], 'physical': [2400, 1360], 'dpi': 2}, {'logical': [1280, 720], 'physical': [2560, 1440], 'dpi': 2}]
        assert all(c['status'] == 'PASS' for c in result['cases'])
        wrapper = read(Path(item['details']['receipt']).parent/'process.json')['command'][3]
        assert wrapper.replace('\\', '/').endswith('/check-r16-mixed-player-dpi200-input-window.py')
    return {'actualGetDpiForWindow': 192, 'scale': 2, 'windows': 8, 'originalPhaseAssertions': 65, 'displaySettingChanges': 0, 'wholeDecoratedWindowFit': False, 'ownedPanelFullyVisible': True}

case('eight-owned-windows-actual192DPI-original-client-and-visible-panel', actual_monitor)

def focus_precondition():
    contract_path = Path('docs/testing/R16-PLAYER-FOCUS-PRECONDITION.json')
    contract = read(contract_path)
    assert contract['identity'] == 'r16-player-posted-focus-precondition/1'
    for result in results:
        assert result['syntheticInitialFocusSetup'] == contract['setup']
    complete = next(result for result in results if 'wheel' not in result)
    checks = {item['id']: item for item in complete['cases']}
    for name in ['synthetic-focus-loss-fence-no-ordinary-input',
                 'late-keyup-after-blur-does-not-release-twice']:
        assert checks[name]['expected'] == checks[name]['actual'] == []
    failed = read(contract['failure'])
    assert [item['status'] for item in failed['cases']] == ['FAIL'] + ['PASS'] * 7
    before = read(contract['beforeSnapshots'])
    for original, entry in before.items():
        assert digest(entry['snapshot']) == entry['sha256']
        hashes[entry['snapshot']] = entry['sha256']
    for path in [contract_path, contract['failure'], contract['beforeSnapshots']]:
        hashes[str(path)] = digest(path)
    return {'ownedWindowsWithExplicitPostedFocusSetup': 8,
            'originalLateKeyupVector': [], 'historicalFailurePreserved': True,
            'physicalFocus': 'NOT_RUN'}

case('owned-posted-focus-precondition-and-original-release-assertions', focus_precondition)
base = Path('artifacts/engine-functional/r16-mixed-player-dpi200-input-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-mixed-player-dpi200-input-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', 'qualification': 'NOT_RUN', 'cases': cases, 'hashes': hashes}
(out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out/'result.json'), 'cases': cases}))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
