"""Prepare a fresh immutable capture and ordinary control; never start WPR."""
import ast
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-gpu-history-capture'
CONTRACT = ROOT / 'docs/testing/R16-CURRENT-GPU-HISTORY-CAPTURE-v1.json'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def main():
    spec = read(CONTRACT)
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
    hashes, deltas, commands = {}, [], []

    def bind(path, expected=None):
        path = Path(path).resolve()
        value = sha(path)
        assert expected is None or value == expected, 'CHANGED_INPUT:' + str(path)
        if str(path) in hashes:
            assert hashes[str(path)] == value, 'CONFLICTING_INPUT:' + str(path)
        hashes[str(path)] = value

    def derive(source, destination, changes):
        before = Path(source).read_text(encoding='utf8')
        after = before
        for old, new in changes:
            assert after.count(old) == 1, old
            after = after.replace(old, new)
        reverse = after
        for old, new in reversed(changes):
            assert reverse.count(new) == 1, new
            reverse = reverse.replace(new, old)
        assert reverse == before
        destination.write_text(after, encoding='utf8')
        bind(source)
        bind(destination)
        deltas.append({'source': str(source), 'destination': str(destination),
                       'changes': [{'before': a, 'after': b} for a, b in changes]})

    for path in [Path(__file__), CONTRACT, *[ROOT / spec[k] for k in ['profileRecord', 'build', 'buildPrecheck', 'historicalRequest']]]:
        bind(path)
    build = read(ROOT / spec['build'])
    assert build['status'] == 'PASS' and build['failures'] == build['skips'] == build['changedInputs'] == []
    for path, expected in {**build['hashes'], **build['artifactHashes']}.items():
        bind(path, expected)
    profile_record = read(ROOT / spec['profileRecord'])
    assert profile_record['status'] == 'PROFILE_VALIDATED_NOT_RECORDED'
    profile_source = Path(profile_record['profile'])
    bind(profile_source, profile_record['artifactHashes'][str(profile_source)])
    profile = out / 'r16-gpu-history.wprp'
    shutil.copyfile(profile_source, profile)
    bind(profile)

    historical = read(ROOT / spec['historicalRequest'])
    historical_probe = Path(historical['entry'])
    bind(historical_probe, historical['hashes'][str(historical_probe)])
    historical_root = Path(read(historical['config'])['root'])
    project_files = [(Path(p), h) for p, h in historical['hashes'].items() if Path(p).is_relative_to(historical_root)]
    assert len(project_files) == 77
    for path, expected in project_files:
        bind(path, expected)
    manifest = read(historical_root / 'scripts/runtime.json')
    assert manifest['version'] == 'game-project/10'
    assert manifest['audio']['version'] == 'native-scene-audio/2'
    assert manifest['ui']['version'] == 'native-ui-catalog/5'

    original_app = Path(build['cases'][0]['details']['appRoot'])
    app = out / 'app'
    app.mkdir()
    for name in ['dist', 'target', 'templates', 'schemas', 'third-party', 'assets']:
        source = original_app / name if name in ['dist', 'target'] else ROOT / name
        files = [p for p in source.rglob('*') if p.is_file()]
        for p in files:
            bind(p)
        shutil.copytree(source, app / name)
        for p in files:
            copied = app / name / p.relative_to(source)
            bind(copied, hashes[str(p.resolve())])

    probe = out / 'probe.mjs'
    shutil.copyfile(historical_probe, probe)
    bind(probe, historical['hashes'][str(historical_probe)])
    for source in ['scripts/engine/r16-cdp-trace-stream.mjs', 'scripts/engine/owned-process-tree.py', 'scripts/engine/probe-r16-process-identity.py']:
        bind(ROOT / source)
    recorder = out / 'recorder.py'
    recorder_source = ROOT / 'scripts/engine/capture-r16-studio-wpr.py'
    identity = spec['identity']
    derive(recorder_source, recorder, [
        ('root = Path(__file__).resolve().parents[2]', 'root = Path(' + repr(str(ROOT)) + ')'),
        ("root / 'artifacts/engine-functional/r16-studio-wpr-window'", 'Path(' + repr(str(BASE)) + ')'),
        ("assert request['identity'] == 'r16-studio-wpr-window/1'", "assert request['identity'] == " + repr(identity)
         + '\nhistory_profile = Path(' + repr(str(profile)) + ')\nassert request[\'profile\'] == str(history_profile)\nassert str(history_profile) in request[\'hashes\']'),
        ("instance = 'R16Studio-' + request['nonce']", "instance = 'R16History-' + request['nonce']"),
        ("command('-start', 'GPU', '-instancename', instance)", "command('-start', str(history_profile) + '!R16GpuHistory', '-instancename', instance)")])
    wrapper = out / 'recorder-file-output.py'
    derive(ROOT / 'scripts/engine/capture-r16-studio-wpr-file-output.py', wrapper, [
        ('root = Path(__file__).resolve().parents[2]', 'root = Path(' + repr(str(ROOT)) + ')'),
        ("root / 'artifacts/engine-functional/r16-studio-wpr-window'", 'Path(' + repr(str(BASE)) + ')'),
        ("request['identity'] == 'r16-studio-wpr-window/1'", "request['identity'] == " + repr(identity)),
        ("root / 'scripts/engine/capture-r16-studio-wpr.py'", 'Path(' + repr(str(recorder)) + ')')])
    runner = out / 'run-host.mjs'
    derive(ROOT / 'scripts/engine/run-r16-studio-wpr-limited-identity.mjs', runner, [
        ("import {hashFile} from './evidence.ts';", "import {hashFile} from '" + (ROOT / 'scripts/engine/evidence.ts').as_uri() + "';"),
        ("request.identity,'r16-studio-wpr-window/1'", 'request.identity,' + json.dumps(identity))])
    for p in [recorder, wrapper]:
        ast.parse(p.read_text(encoding='utf8'))
    node = Path(shutil.which('node')).resolve()
    electron = ROOT / 'node_modules/electron/dist/electron.exe'
    wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
    for p in [node, electron, wpr, Path(sys.executable), ROOT / 'scripts/engine/evidence.ts']:
        bind(p)
    for p in [probe, runner]:
        completed = subprocess.run([str(node), '--check', str(p)], capture_output=True, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
        commands.append({'command': [str(node), '--check', str(p)], 'exitCode': completed.returncode,
                         'stdout': completed.stdout.decode('utf8'), 'stderr': completed.stderr.decode('utf8')})
        assert completed.returncode == 0
    requests = {}
    for arm in ['control', 'capture']:
        arm_root = out / arm
        arm_root.mkdir()
        control = arm_root / 'wpr-control'
        control.mkdir()
        project = arm_root / 'project'
        for source, expected in project_files:
            destination = project / source.relative_to(historical_root)
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, destination)
            bind(destination, expected)
        config = arm_root / 'config.json'
        nonce = uuid.uuid4().hex
        save(config, {'out': str(arm_root), 'root': str(project), 'appRoot': str(app),
                      'observer': str(ROOT / 'scripts/engine/owned-process-tree.py'), 'wprControl': str(control), 'wprNonce': nonce})
        bind(config)
        requests[arm] = {'identity': identity, 'nonce': nonce, 'control': str(control), 'config': str(config),
                         'entry': str(probe), 'electron': str(electron), 'profile': str(profile),
                         'qualification': 'NOT_RUN', 'scope': 'Fresh current ordinary workload; new privileged capture not authorized by preparation.'}
    delta_path = out / 'exact-specializations.json'
    save(delta_path, deltas)
    bind(delta_path)
    for path, expected in hashes.items():
        assert sha(path) == expected, 'CHANGED_DURING_PREPARATION:' + path
    request_paths = {}
    external = [p for p in hashes if not Path(p).is_relative_to(ROOT)]
    for arm, request in requests.items():
        request.update(hashes=hashes, toolPaths=sorted(set(external + [str(node), str(electron), str(wpr), str(Path(sys.executable))])))
        path = out / arm / 'capture-request.json'
        save(path, request)
        request_paths[arm] = str(path)
    completed = subprocess.run([sys.executable, '-X', 'utf8', str(recorder), request_paths['capture'], '--validate-only'],
                               capture_output=True, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)
    commands.append({'command': [sys.executable, '-X', 'utf8', str(recorder), request_paths['capture'], '--validate-only'],
                     'exitCode': completed.returncode, 'stdout': completed.stdout.decode('utf8'), 'stderr': completed.stderr.decode('utf8')})
    save(out / 'commands.json', commands)
    assert completed.returncode == 0, completed.stderr
    # This launcher is only a reviewable artifact. Preparation never executes it.
    launcher = out / 'start-recorder-admin.cmd'
    launcher.write_text('@echo off\n"' + sys.executable + '" -X utf8 "' + str(wrapper) + '" "' + request_paths['capture'] + '"\n', encoding='utf8')
    result = {'identity': identity, 'status': 'PREPARED_NOT_RUN', 'requests': request_paths,
              'hostRunner': str(runner), 'recorder': str(recorder), 'recorderWrapper': str(wrapper), 'launcher': str(launcher),
              'profile': str(profile), 'probeUnchanged': True, 'projectFilesPerArm': 77,
              'sourceAndBinaryBindings': len(hashes), 'commands': commands, 'hashes': hashes,
              'artifactHashes': {str(p): sha(p) for p in [*map(Path, request_paths.values()), launcher, out / 'commands.json']},
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    save(out / 'preparation.json', result)
    print(json.dumps({'status': result['status'], 'preparation': str(out / 'preparation.json'), 'requests': request_paths}))


if __name__ == '__main__':
    main()
