"""Use ordinary Studio-authored prefab fixtures in fresh embedded Player processes."""
import base64, hashlib, json, os, subprocess, sys, traceback
from pathlib import Path
from tempfile import mkdtemp

navigation = '--navigation' in sys.argv
definition_check = '--definition' in sys.argv
assert not (navigation and definition_check), 'Definition fixture uses AIGEXEC1 physical scenes'
dimensions = ['3d', 'mixed'] if navigation else ['2d', '3d']
ticks = [11, 202, 203] if navigation else [1, 2, 3]
continued = 32 if navigation else 9
fixture_name = 'navigation' if navigation else 'prefab'
def reference_name(dimension, host, tick):
    return f'{dimension}-{host}-save-{tick}' if navigation else f'{dimension}-{host}-prefab-{tick}'
root = Path.cwd()
studio = Path(sys.argv[1]).resolve()
studio_report = json.loads((studio / 'result.json').read_text())
assert studio_report['status'] == 'PASS'
for path, digest in studio_report['hashes'].items():
    assert hashlib.sha256(Path(path).read_bytes()).hexdigest() == digest, f'Stale Studio evidence: {path}'
base = root / ('artifacts/r10-physics-definition-player-v1' if definition_check else 'artifacts/r10-navigation-player-save-v1' if navigation else 'artifacts/r10-physics-prefab-player-save-v1')
base.mkdir(parents=True, exist_ok=True)
out = Path(mkdtemp(prefix='run-', dir=base))
paths = [Path('Cargo.toml'), Path('Cargo.lock'), Path(__file__).relative_to(root),
         Path('docs/testing/R10-PHYSICS-PREFAB-HOST-SAVE-v1.json'),
         Path('docs/testing/R10-PHYSICS-PREFAB-PLAYER-SAVE-v1.json'),
         Path('scripts/r10/physics-prefab-host-save.ts'), Path('scripts/r10/navigation-host-save.ts'),
         Path('docs/testing/R10-NAVIGATION-PLAYER-SAVE-v1.json'), studio / 'result.json']
if definition_check:
    paths.append(Path('docs/testing/R10-PHYSICS-DEFINITION-PLAYER-v1.json'))
paths += [p for parent in ['crates', 'third-party/rapier2d', 'third-party/rapier3d']
          for p in Path(parent).rglob('*') if p.is_file()]
paths += [studio / f'{dimension}-{fixture_name}-save-player.json' for dimension in dimensions]
paths += [studio / reference_name(dimension, host, tick) / 'reference.json'
          for dimension in dimensions for host in ['direct', 'worker'] for tick in ticks]
def hashes():
    return {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before = hashes()
rows = []
failure = None
binary_evidence = None
try:
    build = subprocess.run(['cargo', 'test', '--locked', '-p', 'ai-game-player', '--bin',
                            'ai-game-player', '--no-run', '--message-format=json'],
                           capture_output=True, text=True, encoding='utf-8', timeout=600)
    (out / 'build.log').write_text(build.stdout + '\n' + build.stderr, encoding='utf-8')
    assert build.returncode == 0, build.stderr[-3000:]
    executables = [Path(row['executable']) for line in build.stdout.splitlines()
                   if (row := json.loads(line)).get('reason') == 'compiler-artifact'
                   and row.get('executable') and row.get('profile', {}).get('test')]
    assert len(executables) == 1
    binary = executables[0]
    binary_hash = hashlib.sha256(binary.read_bytes()).hexdigest()
    binary_evidence = {'path': str(binary), 'sha256': binary_hash}
    for dimension in dimensions:
        for tick in ticks:
            case = out / f'{dimension}-{tick}'
            case.mkdir()
            env = os.environ.copy()
            for name in ['R10_PHYSICS_PLAYER_ACTOR', 'R10_PHYSICS_PLAYER_ROOT']:
                env.pop(name, None)
            env.pop('R10_PHYSICS_PLAYER_CHECK_DEFINITION', None)
            if definition_check:
                env['R10_PHYSICS_PLAYER_CHECK_DEFINITION'] = '1'
            env.update(R10_PHYSICS_PLAYER_FIXTURE=str(studio / f'{dimension}-{fixture_name}-save-player.json'),
                       R10_PHYSICS_PLAYER_SAVE_TICK=str(tick), R10_PHYSICS_PLAYER_EVIDENCE_DIR=str(case))
            result = subprocess.run([str(binary), '--exact',
                'native_player::persistence::physics_tests::native_player_physics_save_new_process',
                '--nocapture'], env=env, capture_output=True, text=True, encoding='utf-8', timeout=90)
            (case / 'test.log').write_text(result.stdout + '\n' + result.stderr, encoding='utf-8')
            assert result.returncode == 0 and '1 passed; 0 failed' in result.stdout, result.stdout[-3000:] + result.stderr[-1000:]
            data = case / dimension
            processes = json.loads((data / 'processes.json').read_text())
            assert [p['stage'] for p in processes] == ['writer', 'reader']
            assert len({p['pid'] for p in processes}) == 2 and all(p['exitCode'] == 0 for p in processes)
            trace = json.loads((data / 'trace.json').read_text())
            if definition_check:
                rejection = json.loads((data / 'definition-rejection.json').read_text())
                assert rejection['status'] == 'PASS' and 'SDK_PHYSICS_CHECKPOINT_INVALID' in rejection['error']
                assert all(rejection[key] is True for key in ['sessionPreserved','solverPreserved','presentationPreserved','originalSlotPreserved'])
            assert [p['tick'] for p in trace] == list(range(tick + 1, tick + continued + 1))
            for host in ['direct', 'worker']:
                saved = json.loads((studio / reference_name(dimension, host, tick) / 'reference.json').read_text())
                payload = json.loads(saved['payload'])
                identity = json.dumps([saved['formatVersion'], saved['gameId'], saved['dataVersion'], saved['payload']], ensure_ascii=False, separators=(',', ':'))
                assert hashlib.sha256(identity.encode()).hexdigest() == saved['sha256'], 'Studio save envelope identity mismatch'
                assert (data / 'expected.bin').read_bytes() == base64.b64decode(payload['checkpoint']['base64'], validate=True), f'{dimension} {tick} {host} full solver mismatch'
            rows.append({'dimension': dimension, 'savedTick': tick, 'finalTick': tick + continued,
                         'processes': processes, 'studioAndWorkerMatch': True,
                         'artifacts': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in data.iterdir() if p.is_file()}})
    assert len(rows) == len(dimensions) * len(ticks), 'Incomplete Player case matrix'
    assert before == hashes(), 'Evidence source changed during run'
    assert binary_hash == hashlib.sha256(binary.read_bytes()).hexdigest()
except Exception as error:
    failure = traceback.format_exc()
report = {'status': 'FAIL' if failure is not None else 'PASS', 'qualification': 'NOT_RUN', 'navigation': navigation, 'definitionCheck': definition_check,
          'hashes': before, 'binary': binary_evidence, 'studioEvidence': str(studio / 'result.json'), 'cases': rows, 'failure': failure,
          'boundary': 'Ordinary source compilation and embedded Player writer/reader processes; no rendered window or installed release qualification.'}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(report['status'], out)
if failure is not None:
    print(failure)
    raise SystemExit(1)
