"""Ordinary Player counter off/on: unchanged complete focus/resize journey.

Run six sequential, addressed Player windows. Both arms execute the entire
original thirty-case journey. This is functional entry equivalence, not the
older uninterrupted latency experiment or whole performance qualification.
"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import traceback
import zlib

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/'artifacts/engine-functional/r16-p86-player-counter-entry'
CONTRACT = 'docs/testing/R16-P86-PLAYER-COUNTER-ENTRY.json'


def sha(path):
    with (ROOT/path).resolve().open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads((ROOT/path).read_text(encoding='utf8'))


def write(path, value):
    (ROOT/path).write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')


def prepare():
    policy = read(CONTRACT)
    gate = read(policy['originalGate'])
    assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips'] and not gate['failures']
    bindings = {**gate['hashes'], **gate['artifactHashes']}
    bindings[str((ROOT/policy['originalGate']).resolve())] = sha(policy['originalGate'])
    for path, expected in bindings.items():
        assert sha(path) == expected, path
    package = next(p for p in gate['hashes'] if p.endswith('input.player.json'))
    program = read(package)
    assert program['runtime']['native']['program']['seed'] == 1601
    assert len(program['runtime']['native']['program']['audio']['voices']) == 32
    assert len(program['runtime']['native']['program']['audio']['clips']) == 4
    binary = ROOT/'target/release/ai-game-player.exe'
    assert sha(binary) == policy['binarySha256']
    original = ROOT/policy['originalHelper']
    observer = ROOT/policy['eventObserver']
    source = original.read_text(encoding='utf8')
    anchor = "exec(compile('try:\\n' + body, 'scripts/engine/check-r16-mixed-player-input-window.py', 'exec'))"
    replacement = """from window_event_observer import WindowEvents
event_observer = None
event_wait = wait
event_post = post
posted_diagnostic = []


def wait(predicate, timeout=8):
    global event_observer
    value = event_wait(predicate, timeout)
    if predicate is window:
        event_observer = WindowEvents(value, child.pid)
        event_observer.mark('owned-window-placed')
    return value


def post(message, param=0, detail=0):
    if event_observer:
        event_observer.mark('post-' + str(len(posted_diagnostic)))
    posted_diagnostic.append(dict(message=message, param=param, detail=detail))
    return event_post(message, param, detail)


try:
    exec(compile('try:\\n' + body, 'scripts/engine/check-r16-mixed-player-input-window.py', 'exec'))
finally:
    (root/'posted-diagnostic.json').write_text(json.dumps(posted_diagnostic, indent=2)+'\\n', encoding='utf8')
    if event_observer:
        observation = event_observer.close()
        (root/'os-events.json').write_text(json.dumps(observation, indent=2)+'\\n', encoding='utf8')
"""
    assert source.count(anchor) == 1
    generated = source.replace(anchor, replacement)
    compile(generated, 'entry150.py', 'exec')
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
    helper = out/'entry150.py'
    helper.write_text(generated, encoding='utf8')
    (out/'window_event_observer.py').write_bytes(observer.read_bytes())
    for path in [__file__, CONTRACT, policy['originalHelper'], policy['originalBody'], policy['eventObserver'],
                 policy['priorFailure'], policy['priorFailureAnalysis'], package, binary, helper, out/'window_event_observer.py']:
        bindings[str((ROOT/path).resolve())] = sha(path)
    method = dict(identity=policy['identity'], contract=CONTRACT, original=str(original), originalSha256=sha(original),
                  generated=str(helper), generatedSha256=sha(helper), anchor=anchor, replacement=replacement,
                  observer=policy['eventObserver'], package=package, packageSha256=sha(package),
                  binary=str(binary), binarySha256=sha(binary), hashes=bindings,
                  repetitions=3, armOrder=[False, True], originalBodyUnchanged=True,
                  fullOriginalCaseIds=policy['originalCaseIds'], qualification='NOT_RUN',
                  historicalFailuresReplaced=False)
    write(out/'method.json', method)
    return out/'method.json'


def decode_png(path):
    data = Path(path).read_bytes()
    assert data[:8] == b'\x89PNG\r\n\x1a\n'
    offset, compressed, header = 8, b'', None
    while offset < len(data):
        n = struct.unpack('>I', data[offset:offset+4])[0]
        kind, value = data[offset+4:offset+8], data[offset+8:offset+8+n]
        assert struct.unpack('>I', data[offset+8+n:offset+12+n])[0] == zlib.crc32(kind+value) & 0xffffffff
        if kind == b'IHDR':
            header = struct.unpack('>IIBBBBB', value)
        elif kind == b'IDAT':
            compressed += value
        offset += n+12
    width, height, depth, color, compression, filtration, interlace = header
    assert (depth, color, compression, filtration, interlace) == (8, 2, 0, 0, 0)
    raw = zlib.decompress(compressed)
    assert len(raw) == (width*3+1)*height
    assert all(raw[y*(width*3+1)] == 0 for y in range(height))
    rgb = b''.join(raw[y*(width*3+1)+1:(y+1)*(width*3+1)] for y in range(height))
    return dict(width=width, height=height, rgbSha256=hashlib.sha256(rgb).hexdigest())


def assess(folder, observed, policy):
    raw = read(folder/'result.json')
    assert raw['status'] == 'PASS' and not raw['failures'] and not raw['skips']
    assert [c['id'] for c in raw['cases']] == policy['originalCaseIds']
    assert all(c['status'] == 'PASS' for c in raw['cases'])
    assert raw['dpi'] == 1.5 and raw['clientPhysical'] == [1920, 1080]
    terminal = raw['close']['close']['nativeUiRetirement']
    ui, retired = terminal['before'], terminal['after']
    assert (ui['work'] is not None) == observed and (ui['glyphWork'] is not None) == observed
    assert ui['sourceSha256'] == policy['uiDocumentSha256']
    assert ui['accepted'] >= 20 and ui['activated'] == 8
    assert retired['closed'] and retired['focus'] is None and retired['paintNodes'] == 0
    assert retired['glyphResidency'] == dict(entries=0, leasedEntries=0, payloadBytes=0)
    assert raw['audioCheck'] == dict(status='PASS', uniqueVoices=32, starts=32, terminalStops=32, hotRestarts=0, endpointSignal='NOT_RUN')
    assert raw['close']['ok'] and raw['close']['close']['status'] == 'completed'
    sidecar = read(folder/'os-events.json')
    posts = read(folder/'posted-diagnostic.json')
    assert sidecar['pid'] == raw['pid'] and sidecar['hwnd'] == raw['hwnd']
    assert sidecar['readOnly'] and sidecar['threadExited'] and not sidecar['truncated'] and not sidecar['errors']
    assert sidecar['hooksInstalled'] == sidecar['hooksRemoved'] == 5
    assert [m['label'] for m in sidecar['marks']] == ['owned-window-placed', *['post-'+str(i) for i in range(len(posts))], 'observer-stop-requested']
    assert sum(p['message'] == 0x8 for p in posts) == 2 and sum(p['message'] == 0x7 for p in posts) == 1
    assert posts[-1]['message'] == 0x10
    projection = {k:v for k,v in ui.items() if k not in ['work', 'glyphWork']}
    case_projection = [{k:c[k] for k in ['id', 'status', 'actual', 'activationText', 'releaseText'] if k in c} for c in raw['cases']]
    decisions = [r['details'] for r in raw['trace'] if r['stage'] == 'input-decision']
    captures = {p.stem:decode_png(p) for p in folder.glob('*.png')}
    assert set(captures) == {'initial', 'resized', 'final'}
    return dict(identity=[raw['pid'], raw['birthFiletime100ns']], ui=projection, cases=case_projection,
                decisions=decisions, posted=posts, captures=captures, audio=raw['audioCheck'],
                originalCases=len(raw['cases']), acceptedInputs=ui['accepted'], hooksRetired=5,
                knownResizeEvents=raw['resizes'], actualWindowDpi=raw['dpi'], endpointSignal='NOT_RUN')


def collect(method_path):
    method, policy = read(method_path), read(CONTRACT)
    for path, h in method['hashes'].items():
        assert sha(path) == h, path
    restored = Path(method['generated']).read_text(encoding='utf8')
    assert restored.count(method['replacement']) == 1
    assert restored.replace(method['replacement'], method['anchor']) == Path(method['original']).read_text(encoding='utf8')
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    cases, pairs = [], []
    groups = []
    for repetition in range(3):
        arms = []
        for observed in [False, True]:
            name = 'rep-'+str(repetition)+'-'+('on' if observed else 'off')
            folder = out/name
            folder.mkdir()
            env = os.environ.copy()
            env.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK', None)
            if observed:
                env['AI_GAME_PLAYER_OBSERVE_UI_WORK'] = '1'
            command = [sys.executable, '-X', 'utf8', method['generated'], method['binary'], method['package'], str(folder)]
            try:
                run = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, timeout=90,
                                     creationflags=subprocess.CREATE_NO_WINDOW)
                write(folder/'process.json', dict(command=command, exit=run.returncode,
                                                  uiObservation=env.get('AI_GAME_PLAYER_OBSERVE_UI_WORK'),
                                                  stdout=run.stdout.decode('utf8'), stderr=run.stderr.decode('utf8')))
                assert run.returncode == 0, run.stderr.decode('utf8')
                detail = assess(folder, observed, policy)
                arms.append(detail)
                item = dict(id=name, status='PASS', details=detail)
            except Exception:
                item = dict(id=name, status='FAIL', error=traceback.format_exc())
            cases.append(item)
            groups.append(dict(name=name, observed=observed, result=str(folder/'result.json')))
            print(json.dumps(dict(id=name, status=item['status'], error=item.get('error'))), flush=True)
        try:
            assert len(arms) == 2
            assert arms[0]['identity'] != arms[1]['identity']
            for field in ['ui', 'cases', 'decisions', 'posted', 'captures', 'audio', 'knownResizeEvents']:
                assert arms[0][field] == arms[1][field], 'OBSERVATION_ENTRY_DIFFERS:'+field
            item = dict(id='rep-'+str(repetition)+'-exact-functional-entry-equivalence', status='PASS',
                        originalCasesPerArm=30, matchedUiFields=len(arms[0]['ui']),
                        matchedDecisionRecords=len(arms[0]['decisions']), matchedRgbImages=3,
                        sameControlledPostedEvents=len(arms[0]['posted']), actualDpi=1.5)
        except Exception:
            item = dict(id='rep-'+str(repetition)+'-exact-functional-entry-equivalence', status='FAIL', error=traceback.format_exc())
        cases.append(item)
        pairs.append(item)
        print(json.dumps(item), flush=True)
        # A failed pair is preserved and ends this bounded attempt. Never repeat
        # a failed parent until it passes, or start later pairs after failure.
        if any(c['status'] != 'PASS' for c in cases):
            break
    hashes = {**method['hashes'], str((ROOT/method_path).resolve()):sha(method_path)}
    changed = [p for p,h in hashes.items() if sha(p) != h]
    result = dict(identity=policy['identity'], status='PASS' if len(cases) == 9 and all(c['status'] == 'PASS' for c in cases) and not changed else 'FAIL',
                  cases=cases, groups=groups, failures=[c['id'] for c in cases if c['status'] != 'PASS'],
                  notExecutedPairs=3-len(pairs), skips=[], changedInputs=changed, hashes=hashes,
                  artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()}, method=str(method_path),
                  actualHost='Ordinary unchanged Release Player, actual144DPI, addressed posted input and composed desktop PNGs.',
                  actualDistinctDeviceSwitch='DEFERRED_NOT_RUN', historicalFailure=policy['priorFailure'],
                  historicalCause='UNEXPLAINED', fullPerformanceQualification='NOT_RUN', formalCaseAdmission=False,
                  scope=policy['scope'], qualification='NOT_RUN')
    write(out/'result.json', result)
    print(json.dumps(dict(path=str(out/'result.json'), status=result['status'], cases=len(cases), failures=result['failures'])), flush=True)
    return 0 if result['status'] == 'PASS' else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--method', type=Path)
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    BASE.mkdir(parents=True, exist_ok=True)
    method = args.method or prepare()
    if args.prepare_only:
        print(json.dumps(dict(status='PREPARED_NOT_EXECUTED', method=str(method))))
        return 0
    return collect(method)


if __name__ == '__main__':
    raise SystemExit(main())
