"""Real Player process restart and GPU surface evidence, explicit compiled SDK fixture."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'artifacts/r10-player-persistence-window-v1'
BASE.mkdir(parents=True, exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

sources = [p for directory in ['crates/player', 'crates/engine-runtime', 'fixtures/r10/native-render-2d', 'fixtures/r10/native-player-persistence']
           for p in (ROOT / directory).rglob('*') if p.is_file()]
sources += [ROOT / p for p in ['Cargo.lock', 'Cargo.toml', 'scripts/check-r10-player-persistence-window.py', 'docs/testing/R10-NATIVE-PLAYER-PERSISTENCE-WINDOW-v1.json']]
before = {str(p.relative_to(ROOT)): digest(p) for p in sources}
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'sources': before, 'runs': [],
          'scope': 'Actual Winit/wgpu processes with explicit compiled fixture, not installed authoring or OS input qualification'}
try:
    build = subprocess.run(['cargo', 'build', '-p', 'ai-game-player', '--bin', 'ai-game-player', '--offline'], cwd=ROOT, capture_output=True, text=True, encoding='utf-8', timeout=300)
    (OUT / 'build.stdout.txt').write_text(build.stdout, encoding='utf-8')
    (OUT / 'build.stderr.txt').write_text(build.stderr, encoding='utf-8')
    assert build.returncode == 0, build.stderr[-4000:]
    binary = OUT / 'Player.exe'
    shutil.copyfile(ROOT / 'target/debug/ai-game-player.exe', binary)
    report['binaryHash'] = digest(binary)
    scene = json.loads((ROOT / 'fixtures/r10/native-render-2d/scenes/main.game.json').read_text(encoding='utf-8'))
    registry = json.loads((ROOT / 'fixtures/r10/native-render-2d/capabilities/native-components.json').read_text(encoding='utf-8'))
    game = (ROOT / 'fixtures/r10/native-player-persistence/game.js').read_text(encoding='utf-8')
    program = {'version': 'native-player/2', 'program': {
        'op': 'open', 'project_revision': hashlib.sha256(game.encode()).hexdigest(),
        'input_actions': {'input:move': 'number'}, 'persistence': 'native-persistence-mailbox/1',
        'registry': registry, 'objects': [o['id'] for o in scene['objects']],
        'components': [[{'object': o['id'], 'component': c['id']}, {'component_type': c['type'], 'value': c['data']}]
                       for o in scene['objects'] for c in o['components']],
        'modules': [{'id': 'fixture:movement', 'source': 'scripts/movement.js', 'code': game}],
        'systems': [{'id': 'fixture:movement', 'module': 'fixture:movement', 'export': 'movement',
                     'writable': [{'object': 'fixture:actor', 'component': 'instance:transform'}], 'object_namespace': 'fixture'}],
        'seed': 7}}
    package = {'schemaVersion': '2.0.0', 'kind': 'ai-game-studio/player-package',
               'project': {'id': 'fixture:window-save', 'name': 'R10 persistence window fixture', 'version': '1'},
               'scene': scene, 'inputActions': [{'id': 'input:move', 'keys': ['KeyW']}],
               'runtime': {'tickRate': 60, 'manifest': {}, 'modules': [], 'memoryBytes': 256*1024*1024,
                           'stackBytes': 1024*1024, 'native': program}}
    package_file = OUT / 'player-package.json'
    package_file.write_text(json.dumps(package), encoding='utf-8')
    report['packageHash'] = digest(package_file)
    environment = os.environ.copy()
    environment['LOCALAPPDATA'] = str(OUT / 'host-data')
    environment['PATH'] = str(Path(os.environ['SystemRoot']) / 'System32')
    slot = OUT / 'host-data/AI Game Player/saves' / hashlib.sha256(b'fixture:window-save').hexdigest() / 'campaign.json'
    for actor in ['writer', 'reader']:
        capture = OUT / f'{actor}.png'
        command = [str(binary), '--package', str(package_file), '--smoke', '3', '--smoke-tick', '6',
                   '--native-debug-controls', '--smoke-capture', str(capture)]
        with (OUT / f'{actor}.stdout.json').open('w', encoding='utf-8') as stdout, (OUT / f'{actor}.stderr.txt').open('w', encoding='utf-8') as stderr:
            child = subprocess.Popen(command, cwd=OUT, env=environment, stdout=stdout, stderr=stderr)
            try:
                code = child.wait(timeout=45)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
                raise
        assert code == 0, (OUT / f'{actor}.stderr.txt').read_text(encoding='utf-8')[-4000:]
        result = json.loads((OUT / f'{actor}.stdout.json').read_text(encoding='utf-8'))
        assert result['ticksExecuted'] == 6 and result['framesPresented'] >= 3
        assert result['renderer'] == 'wgpu-surface' and result['capturedGpuFrame']
        assert capture.read_bytes().startswith(b'\x89PNG\r\n\x1a\n') and capture.stat().st_size > 100
        receipts = result['nativePersistence']
        assert [r['status'] for r in receipts] == (['missing', 'saved'] if actor == 'writer' else ['loaded'])
        if actor == 'writer':
            slot_hash = digest(slot)
            shutil.copyfile(slot, OUT / 'saved-envelope.json')
        else:
            assert digest(slot) == slot_hash
            assert receipts[0]['tick'] == 2
        render = result['nativeDebugRender']
        drawable = next(d for d in render['payload']['drawables'] if d['objectId'] == 'fixture:actor')
        assert drawable['transform2d']['position'] == [5, 0]
        report['runs'].append({'actor': actor, 'pid': child.pid, 'result': result, 'captureHash': digest(capture), 'slotHash': digest(slot)})
    writer, reader = report['runs']
    assert writer['pid'] != reader['pid']
    assert writer['result']['nativeDebugRender']['sessionId'] != reader['result']['nativeDebugRender']['sessionId']
    assert writer['result']['nativeDebugRender']['payload'] == reader['result']['nativeDebugRender']['payload']
    assert before == {str(p.relative_to(ROOT)): digest(p) for p in sources}
    report['status'] = 'PASS'
except Exception as error:
    report['error'] = repr(error)
finally:
    (OUT / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(report['status'], OUT, flush=True)
    if report['status'] != 'PASS':
        print(report.get('error'), flush=True)
raise SystemExit(0 if report['status'] == 'PASS' else 1)
