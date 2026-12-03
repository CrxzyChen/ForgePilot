import hashlib, json, subprocess, sys, tempfile
from pathlib import Path

root = Path.cwd()
base = root/'artifacts/r10-native-animation-scene-switch-v1'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
paths = [Path(__file__), root/'scripts/r10/check-native-animation-scene-switch.ts',
         root/'docs/testing/R10-NATIVE-ANIMATION-SCENE-SWITCH-v1.json',
         root/'Cargo.toml', root/'Cargo.lock', root/'package.json', root/'package-lock.json']
for folder in ['studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler', 'studio/model', 'studio/animation', 'studio/workspace', 'crates']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file() and 'target' not in p.parts]
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
hashes = lambda: {str(p): digest(p) for p in paths}
before = hashes()
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'hashes': before}
def run(name, args):
    p = subprocess.run(args, capture_output=True, text=True, encoding='utf-8', timeout=900)
    (out/f'{name}.log').write_text(p.stdout+'\n'+p.stderr, encoding='utf-8')
    assert p.returncode == 0, p.stdout[-1000:]+p.stderr[-3000:]
try:
    run('build-native', ['cargo', 'build', '--locked', '-p', 'ai-game-runtime', '--bin', 'game-runtime'])
    run('build-player', ['cargo', 'build', '--locked', '-p', 'ai-game-player', '--bin', 'ai-game-player'])
    binaries = {str(root/f'target/debug/{name}.exe'): digest(root/f'target/debug/{name}.exe') for name in ['game-runtime', 'ai-game-player']}
    report['binaries'] = binaries
    run('checks', ['node', 'scripts/r10/check-native-animation-scene-switch.ts', str(out/'inputs')])
    report['checks'] = json.loads((out/'inputs/checks.json').read_text())
    assert len(report['checks']['rows']) == 3
    assert sum(r['resourcePreviews'] for r in report['checks']['rows']) == 13
    assert hashes() == before, 'Sources changed during checks'
    assert all(digest(Path(p)) == h for p, h in binaries.items()), 'Binaries changed during checks'
    report['status'] = 'PASS'
except Exception as error:
    report['error'] = str(error)
finally:
    (out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'output': str(out), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
