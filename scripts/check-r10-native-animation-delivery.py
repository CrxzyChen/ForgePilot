"""Real development export, source-offline execution and GPU evidence."""
import hashlib, json, os, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image

root = Path.cwd()
base = root / 'artifacts/r10-native-animation-delivery-v1'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
paths = [Path(__file__), root/'Cargo.toml', root/'Cargo.lock',
         root/'scripts/r10/native-animation-delivery-fixture.ts',
         root/'docs/testing/R10-NATIVE-ANIMATION-DELIVERY-v1.json']
for folder in ['studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler', 'studio/workspace', 'studio/animation', 'crates/player/src', 'crates/engine-runtime', 'crates/animation']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file()]
hashes = lambda: {str(p): digest(p) for p in paths}
before = hashes()
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'hashes': before, 'cases': []}

def run(name, args, cwd=root, env=None, ok=True):
    result = subprocess.run([str(a) for a in args], cwd=cwd, env=env, capture_output=True, text=True, encoding='utf-8', timeout=900)
    (out/f'{name}.log').write_text(result.stdout+'\n'+result.stderr, encoding='utf-8')
    if ok: assert result.returncode == 0, result.stdout[-2000:]+result.stderr[-2000:]
    else: assert result.returncode != 0, 'Expected failure'
    return result

def equivalent(a, b):
    if isinstance(a, dict):
        assert a.keys() == b.keys()
        for key in a: equivalent(a[key], b[key])
    elif isinstance(a, list):
        assert len(a) == len(b)
        for x, y in zip(a, b): equivalent(x, y)
    elif isinstance(a, (int, float)) and not isinstance(a, bool): assert abs(a-b) <= 1e-12
    else: assert a == b, (a, b)

try:
    run('player-build', ['cargo', 'build', '--locked', '-p', 'ai-game-player', '--bin', 'ai-game-player'])
    player = root/'target/debug/ai-game-player.exe'
    report['playerBinary'] = digest(player)
    inputs = out/'inputs'
    run('export', ['node', 'scripts/r10/native-animation-delivery-fixture.ts', inputs])
    cases = json.loads((inputs/'cases.json').read_text())['cases']
    for case in cases:
        project = Path(case['root']).resolve()
        offline = project.with_name(project.name+'-offline')
        assert project.is_relative_to(inputs.resolve()) and offline.is_relative_to(inputs.resolve())
        assert project.is_dir() and not offline.exists()
        isolated = Path(case['isolated'])
        binary = isolated/'Player.exe'
        assert digest(binary) == report['playerBinary']
        game = isolated/'game'
        payload = game/'player-package.json'
        env = {**os.environ, 'PATH': str(Path(os.environ['SystemRoot'])/'System32')}
        (isolated/'request.json').write_text(json.dumps({'ticks': 20, 'inputs': []}))
        project.rename(offline)
        try:
            assert not project.exists()
            prefix = f"m{case['materials']}"
            run(prefix+'-observe', [binary, '--package', payload, '--observe-runtime', isolated/'observed.json', '--request', isolated/'request.json'], isolated, env)
            observed = json.loads((isolated/'observed.json').read_text())
            assert observed['tick'] == 20
            expected = json.loads((isolated/'expected.json').read_text())
            equivalent(observed['renderSnapshot']['payload'], expected['payload'])
            snapshot = isolated/'snapshot.json'
            snapshot.write_text(json.dumps(observed['renderSnapshot']))
            image = out/f'{prefix}.png'
            args = [binary, '--render-snapshot', snapshot, '--asset-root', game, '--output', image, '--width', '320', '--height', '240']
            run(prefix+'-gpu', args, isolated, env)
            with Image.open(image) as actual, Image.open(case['referenceImage']) as reference:
                assert actual.size == reference.size
                assert actual.convert('RGBA').tobytes() == reference.convert('RGBA').tobytes()
            source = game/case['source']
            original = source.read_bytes()
            try:
                source.write_bytes(original+b'\n')
                failed = run(prefix+'-tamper', args, isolated, env, ok=False)
                assert 'Published animation mesh changed; refresh runtime snapshot' in failed.stderr, failed.stderr
            finally: source.write_bytes(original)
            report['cases'].append({'materials': case['materials'], 'sourceOffline': True,
                'nodeAbsentFromPath': True, 'tick': observed['tick'], 'imageHash': digest(image),
                'packageFiles': {str(p.relative_to(game)): digest(p) for p in game.rglob('*') if p.is_file()}})
        finally: offline.rename(project)
    assert hashes() == before, 'Sources changed during verification'
    assert digest(player) == report['playerBinary']
    report['status'] = 'PASS'
except Exception as error:
    report['error'] = str(error)
finally:
    (out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'output': str(out), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
