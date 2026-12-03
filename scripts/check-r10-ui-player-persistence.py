"""Ordinary exported UI state across disk saves and fresh Winit/wgpu processes."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys
from r10.player_ui_restore_input import activate_restored_ui

ROOT = Path(__file__).resolve().parents[1]
SCENES = '--scenes' in sys.argv
INPUT = '--input' in sys.argv
assert not INPUT or SCENES
BASE = ROOT / ('artifacts/r10-ui-player-restore-input-v1' if INPUT else 'artifacts/r10-ui-player-scene-persistence-v1' if SCENES else 'artifacts/r10-ui-player-persistence-v1')
BASE.mkdir(parents=True, exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
FLAGS = subprocess.CREATE_NO_WINDOW

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def run(name, command):
    result = subprocess.run(command, cwd=ROOT, creationflags=FLAGS, capture_output=True,
                            text=True, encoding='utf-8', errors='replace', timeout=300)
    (OUT / f'{name}.log').write_text(result.stdout + result.stderr, encoding='utf-8')
    assert result.returncode == 0, result.stderr[-3000:]
    return result.stdout

paths = [ROOT / p for p in json.loads(run('source-inventory', ['node', '--input-type=module', '-e',
    "import {nativeRuntimeEvidenceSources} from './scripts/r10/native-runtime-sources.ts';console.log(JSON.stringify(nativeRuntimeEvidenceSources()))"]))]
paths += [p for folder in ['crates/player', 'crates/ui', 'fixtures/r10/native-ui-persistence']
          for p in (ROOT / folder).rglob('*') if p.is_file()]
paths += [ROOT / p for p in ['scripts/check-r10-ui-player-persistence.py',
    'templates/sdk/files/scripts/game-sdk.d.ts',
    'scripts/prepare-r10-ui-player-window.ts', 'studio/compiler/native-ui-delivery.ts',
    'studio/workspace/native-player-package.ts', 'docs/testing/R10-NATIVE-UI-PLAYER-PERSISTENCE-v1.json']]
if SCENES:
    paths += [ROOT / 'docs/testing/R10-NATIVE-UI-PLAYER-SCENE-PERSISTENCE-v1.json']
paths += [ROOT / 'scripts/r10/player_ui_restore_input.py']
if INPUT:
    paths += [ROOT / 'docs/testing/R10-NATIVE-UI-PLAYER-RESTORE-INPUT-v1.json']
before = {str(p.relative_to(ROOT)): digest(p) for p in paths}
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'sources': before, 'rounds': [],
          'scope': 'Ordinary project export, fresh Player processes, isolated disk saves and real GPU capture', 'postedInput': INPUT}
try:
    run('prepare', ['node', 'scripts/prepare-r10-ui-player-window.ts', str(OUT), '--state-save-scenes' if SCENES else '--state-save'])
    (OUT / 'source').rename(OUT / 'source-not-at-original-path')
    run('build', ['cargo', 'build', '--locked', '--offline', '-p', 'ai-game-player', '--bin', 'ai-game-player'])
    binary = OUT / 'Player.exe'
    shutil.copyfile(ROOT / 'target/debug/ai-game-player.exe', binary)
    package = OUT / 'player-package.json'
    report['binaryHash'] = digest(binary)
    report['packageHash'] = digest(package)
    for index in range(3):
        directory = OUT / f'round-{index}'
        directory.mkdir()
        environment = os.environ.copy()
        environment['LOCALAPPDATA'] = str(directory / 'host-data')
        environment['PATH'] = str(Path(os.environ['SystemRoot']) / 'System32')
        slot = directory / 'host-data/AI Game Player/saves' / hashlib.sha256(b'fixture:ui-window').hexdigest() / 'campaign.json'
        records = []
        report['rounds'].append(records)
        actors = [('writer', 6), ('restored', 2), ('continued', 6)] + ([('input', 120)] if INPUT else [])
        for actor, target in actors:
            capture = directory / f'{actor}.png'
            command = [str(binary), '--package', str(package), '--smoke', '3', '--smoke-tick', str(target),
                       '--native-debug-controls', '--smoke-capture', str(capture)]
            output = directory / f'{actor}.stdout.json'
            errors = directory / f'{actor}.stderr.txt'
            with output.open('w', encoding='utf-8') as stdout, errors.open('w', encoding='utf-8') as stderr:
                child = subprocess.Popen(command, cwd=directory, env=environment, stdout=stdout,
                                         stderr=stderr, creationflags=FLAGS)
                try:
                    input_receipt = activate_restored_ui(child, errors) if actor == 'input' else None
                    code = child.wait(timeout=45)
                except Exception:
                    if child.poll() is None:
                        child.kill()
                        child.wait()
                    raise
            assert code == 0, errors.read_text(encoding='utf-8')[-3000:]
            result = json.loads(output.read_text(encoding='utf-8'))
            assert result['ticksExecuted'] == target and result['framesPresented'] >= 3
            assert result['renderer'] == 'wgpu-surface' and result['capturedGpuFrame']
            assert capture.read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
            receipts = result['nativePersistence']
            expected_receipts = (['missing', 'switched', 'saved'] if SCENES else ['missing', 'saved']) if actor == 'writer' else ['loaded']
            assert [r['status'] for r in receipts] == expected_receipts, receipts
            expected = '已保存 · 中文状态' if actor == 'restored' else '继续运行 · 第5帧'
            if SCENES:
                expected = '第二场景 · 已保存' if actor == 'restored' else '第二场景 · 第5帧'
                assert result['nativeDebugRender']['payload']['activeSceneId'] == 'fixture:second'
                assert result['nativeUi']['document'] == 'ui:second'
                assert result['nativeUi']['bindings'] == {'menu:start': 'input:next'}
                if actor == 'input':
                    expected = '第二场景 · 输入2'
                    assert result['nativeUi']['focus'] == 'menu:start'
                    assert result['nativeUi']['activated'] == 2 and result['nativeUi']['consumed'] == 6
                    assert result['nativeInputAudit']['accepted'] == 2 and result['nativeInputAudit']['applied'] == 2
                    assert result['nativeInputRejections'] == 0
                else:
                    assert result['nativeUi']['focus'] is None and result['nativeUi']['activated'] == 0
            assert result['nativeUi']['state'] == [{'node': 'second:title' if SCENES else 'menu:title', 'text': expected, 'visible': True, 'enabled': True}], result['nativeUi']
            assert result['nativeUi']['work']['parse_attempts'] == 1
            if actor == 'writer':
                slot_hash = digest(slot)
                shutil.copyfile(slot, directory / 'saved-envelope.json')
                assert receipts[-1]['tick'] == 2, receipts
            else:
                assert digest(slot) == slot_hash
                assert receipts[0]['tick'] == 2
            drawable = next(d for d in result['nativeDebugRender']['payload']['drawables'] if d['objectId'] == 'fixture:actor')
            assert drawable['transform2d']['position'] == [target - 1, 0], drawable
            records.append({'actor': actor, 'pid': child.pid, 'exitCode': code, 'result': result,
                            'captureHash': digest(capture), 'slotHash': digest(slot), 'postedInput': input_receipt})
        assert len({r['pid'] for r in records}) == len(actors)
        assert len({r['result']['nativeDebugRender']['sessionId'] for r in records}) == len(actors)
        assert records[0]['result']['nativeDebugRender']['payload'] == records[2]['result']['nativeDebugRender']['payload']
        assert records[0]['result']['nativeUi']['state'] == records[2]['result']['nativeUi']['state']
    assert digest(binary) == report['binaryHash'] and digest(package) == report['packageHash']
    assert before == {str(p.relative_to(ROOT)): digest(p) for p in paths}
    report['status'] = 'PASS'
except Exception as error:
    report['error'] = repr(error)
finally:
    (OUT / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'out': str(OUT), 'error': report.get('error')}), flush=True)
raise SystemExit(0 if report['status'] == 'PASS' else 1)
