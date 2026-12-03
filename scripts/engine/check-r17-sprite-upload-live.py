"""Compiler-indexed ordinary window upload events and control rejection cases."""
import hashlib
import json
from pathlib import Path
import queue
import re
import subprocess
import sys
import tempfile
import threading
import traceback

ROOT = Path(__file__).resolve().parents[2]
fixture_path = Path(sys.argv[1]).resolve()
fixture = json.loads(fixture_path.read_text(encoding='utf8'))
base = ROOT / 'artifacts/engine-functional/r17-sprite-upload-events'
out = Path(tempfile.mkdtemp(prefix='live-', dir=base))


def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, value): Path(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())


for p, h in fixture['hashes'].items(): assert sha(p) == h, p
hashes = {**fixture['hashes'], str(fixture_path): sha(fixture_path), str(Path(__file__).resolve()): sha(Path(__file__).resolve())}
for p in (ROOT / 'crates').rglob('*.rs'): hashes[str(p)] = sha(p)
protocol = 'native-player-control/8'
args = [fixture['binary'], '--package', fixture['package'], '--native-window-input-trace', '--smoke', '120', '--observe-player-resource-decode', 'native-player-live-decode/1', '--player-control-stdio', protocol]
child = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
messages = queue.Queue(); errors = []; captured = []; traces = []


def drain(stream, path, stdout):
    try:
        size = 0
        with path.open('wb') as log:
            while line := stream.readline(1024 * 1024 + 1):
                size += len(line)
                assert len(line) <= 1024 * 1024 and size <= 32 * 1024 * 1024
                log.write(line); log.flush()
                try: value = json.loads(line)
                except (ValueError, UnicodeDecodeError): continue
                (captured if stdout else traces).append(value)
                if stdout and value.get('protocol') == protocol: messages.put(value)
    except Exception: errors.append(traceback.format_exc())
    finally:
        if stdout: messages.put(None)


threads = [threading.Thread(target=drain, args=(child.stdout, out / 'stdout.jsonl', True)), threading.Thread(target=drain, args=(child.stderr, out / 'stderr.jsonl', False))]
for thread in threads: thread.start()
rows = []; samples = []; status = 'FAIL'; error = None


def receive():
    v = messages.get(timeout=10)
    assert v is not None, 'Player ended without reply'
    return v
def call(value):
    assert child.poll() is None
    child.stdin.write((json.dumps(value) + '\n').encode()); child.stdin.flush()
    result = receive(); rows.append({'request': value, 'reply': result})
    write(out / 'requests.json', rows)
    return result


try:
    attached = receive(); assert attached['status'] == 'ATTACHED'
    owner = attached['owner']
    request = {'protocol': protocol, 'requestId': 'upload:1', 'owner': owner, 'operation': {'op': 'read-renderer-uploads'}}
    stale = call({**request, 'owner': 'session:obsolete'})
    assert stale['status'] == 'REJECTED' and stale['error']['code'] == 'PLAYER_CONTROL_OWNER_STALE'
    malformed = call({**request, 'extra': True})
    assert malformed['status'] == 'REJECTED' and malformed['error']['code'] == 'PLAYER_CONTROL_REQUEST_INVALID'
    for index in range(8):
        reply = call({**request, 'requestId': f'upload:{index}'})
        assert reply['status'] == 'UPLOADS_OBSERVED', reply
        data = reply['data']; samples.append(data)
        assert data['format'] == 'native-player-sprite-upload-events/1'
        assert data['timing'] == 'CPU_API_CALLS_NOT_GPU_COMPLETION'
        assert data['contextAppliesTo'] == 'all-events-in-this-attempt'
        assert data['complete'] and data['droppedEvents'] == 0 and data['unattributedEvents'] == 0
        assert len(data['events']) <= 256 and len(json.dumps(data).encode()) <= 524288
        context = data['context']; source = context['source']
        assert context['sourceTick'] >= 0 and context['sourceGeneration'] == 1
        assert context['sourceSession'].startswith('session:')
        assert context['deviceGeneration'] >= 1 and context['renderAttempt'] >= 1
        assert re.fullmatch('[a-f0-9]{64}', source['sourceRevision'])
        assert source == {'format': 'native-scene-source-address/1', **fixture['source'], 'sourceRevision': source['sourceRevision']}
        for event in data['events']:
            obj, component = event['objectId'], event['componentId']
            expected = 'render:' + hashlib.sha256(json.dumps([obj, component], separators=(',', ':')).encode()).hexdigest()
            assert event['renderId'] == expected
            assert obj.startswith('fixture:sprite-') and component == 'instance:sprite2d'
            assert event['operation'] in ['buffer-initialize', 'buffer-write']
            assert event['payloadBytes'] == {'sprite-instance': 64, 'sprite-affine': 16}[event['category']]
            assert event['attribution'] == 'KNOWN_DEPENDENCIES_NOT_CAUSAL_PROOF'
            assert event['changedOutputFields']
            for dependency in event['sourceDependencies']:
                assert dependency['componentType'] == 'render:sprite2d'
                assert dependency['field'] in ['size', 'pivot', 'tint', 'layer', 'texture', 'atlasRegion']
    assert sum(len(s['events']) for s in samples) > 0, 'No actual upload call observed'
    assert any(e['category'] == 'sprite-affine' for s in samples for e in s['events'])
    assert any('tint' in e['changedOutputFields'] for s in samples for e in s['events'])
    assert all(b['context']['renderAttempt'] > a['context']['renderAttempt'] for a, b in zip(samples, samples[1:]))
    closed = call({**request, 'requestId': 'upload:close', 'operation': {'op': 'request-close'}})
    assert closed['status'] == 'CLOSED' and closed['data']['teardownComplete']
    child.stdin.close(); assert child.wait(timeout=30) == 0
    status = 'PASS'
except Exception: error = traceback.format_exc()
finally:
    forced = child.poll() is None
    if forced: child.kill(); child.wait(timeout=10)
    for thread in threads: thread.join(timeout=5); assert not thread.is_alive()
    assert not errors, errors
    for p, h in hashes.items(): assert sha(p) == h, p
    record = {'identity': 'r17-sprite-upload-live/1', 'status': status, 'args': args, 'exitCode': child.returncode, 'forcedTermination': forced, 'error': error, 'requests': rows, 'samples': samples, 'hashes': hashes,
              'artifacts': {str(p): sha(p) for p in out.iterdir() if p.is_file()}, 'scope': 'Current compiler-indexed64-sprite ordinary SDK/window/control8 source/object/component/output-field/Tick event delivery; excludes full upload coverage, host GUI and performance qualification', 'qualification': 'NOT_RUN', 'formalAdmission': False}
    write(out / 'result.json', record)
    print(json.dumps({'path': str(out / 'result.json'), 'sha256': sha(out / 'result.json'), 'status': status, 'samples': len(samples), 'events': sum(len(s['events']) for s in samples)}))
raise SystemExit(status != 'PASS')
