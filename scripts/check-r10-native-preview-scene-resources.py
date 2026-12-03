import hashlib, json, subprocess, sys, tempfile
from pathlib import Path

root = Path.cwd()
base = root / 'artifacts/r10-native-preview-scene-resources-v1'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
paths = [Path(__file__), root/'scripts/r10/check-native-preview-resolver.ts', root/'scripts/r10/check-native-animation-preview.ts', root/'docs/testing/R10-NATIVE-PREVIEW-SCENE-RESOURCES-v1.json', root/'target/debug/ai-game-player.exe', root/'package.json', root/'package-lock.json']
for folder in ['studio/animation', 'studio/model', 'studio/runtime']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file()]
hashes = lambda: {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before = hashes()
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'hashes': before}
try:
    for label, args in [
        ('resolver', ['scripts/r10/check-native-preview-resolver.ts', str(out/'resolver')]),
        ('entry', ['scripts/r10/check-native-animation-preview.ts', str(out/'entry')]),
        ('secondary', ['scripts/r10/check-native-animation-preview.ts', str(out/'secondary'), '--secondary']),
    ]:
        p = subprocess.run(['node', *args], capture_output=True, text=True, encoding='utf-8', timeout=600)
        (out/f'{label}.log').write_text(p.stdout+'\n'+p.stderr, encoding='utf-8')
        assert p.returncode == 0, p.stdout[-1000:]+p.stderr[-3000:]
        if label != 'resolver':
            report[label] = json.loads((out/label/'checks.json').read_text())
            assert len(report[label]['rows']) == 13
    assert hashes() == before, 'Sources/binary changed during checks'
    report['status'] = 'PASS'
except Exception as error:
    report['error'] = str(error)
finally:
    (out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'output': str(out), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
