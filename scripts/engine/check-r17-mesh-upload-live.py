"""Compiler-indexed ordinary control10 window; real mesh/material upload events."""
import hashlib
import json
from pathlib import Path
import queue
import subprocess
import sys
import tempfile
import threading
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
fixture_path = Path(sys.argv[1]).resolve()
fixture = json.loads(fixture_path.read_text(encoding='utf8'))
job = fixture['jobs'][0]
binary = ROOT / 'target/debug/ai-game-player.exe'
base = ROOT / 'artifacts/engine-functional/r17-mesh-upload-events'
out = Path(tempfile.mkdtemp(prefix='live-', dir=base))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


for p, h in fixture['hashes'].items():
    assert sha(p) == h, p
inputs = [Path(__file__), fixture_path, binary, ROOT / 'docs/design/R17-MESH-UPLOAD-EVENTS-v1.json', ROOT / 'docs/design/R17-MESH-UPLOAD-SAMPLING-v2.json', *sorted((ROOT / 'crates').rglob('*.rs'))]
hashes = {**fixture['hashes'], **{str(p): sha(p) for p in inputs}}
protocol = 'native-player-control/10'
args = [str(binary), '--package', job['package'], '--observe-player-resource-decode', 'native-player-live-decode/1', '--player-control-stdio', protocol]
child = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
messages, errors, captured, stderr = queue.Queue(), [], [], []
rows, samples, status, error, forced = [], [], 'FAIL', None, False


def drain(stream, path, is_stdout):
    try:
        size = 0
        with path.open('wb') as log:
            while line := stream.readline(1024 * 1024 + 1):
                size += len(line)
                assert len(line) <= 1024 * 1024 and size <= 32 * 1024 * 1024
                log.write(line)
                log.flush()
                try:
                    value = json.loads(line)
                except (ValueError, UnicodeDecodeError):
                    continue
                (captured if is_stdout else stderr).append(value)
                if is_stdout and value.get('protocol') == protocol:
                    messages.put(value)
    except Exception:
        errors.append(traceback.format_exc())
    finally:
        if is_stdout:
            messages.put(None)


threads = [threading.Thread(target=drain, args=(child.stdout, out / 'stdout.jsonl', True)), threading.Thread(target=drain, args=(child.stderr, out / 'stderr.jsonl', False))]
for thread in threads:
    thread.start()


def receive():
    value = messages.get(timeout=15)
    assert value is not None, 'Player exited without reply'
    return value


def call(request):
    assert child.poll() is None
    child.stdin.write((json.dumps(request) + '\n').encode())
    child.stdin.flush()
    reply = receive()
    row = {'request': request, 'reply': reply}
    rows.append(row)
    with (out / 'requests.jsonl').open('ab') as log:
        log.write((json.dumps(row) + '\n').encode())
    return reply


try:
    attached = receive()
    assert attached['status'] == 'ATTACHED'
    request = {'protocol': protocol, 'requestId': 'mesh:1', 'owner': attached['owner'], 'operation': {'op': 'read-mesh-uploads'}}
    assert call({**request, 'owner': 'session:obsolete'})['error']['code'] == 'PLAYER_CONTROL_OWNER_STALE'
    assert call({**request, 'extra': True})['error']['code'] == 'PLAYER_CONTROL_REQUEST_INVALID'
    for i in range(512):
        reply = call({**request, 'requestId': f'mesh:{i}'})
        assert reply['status'] == 'MESH_UPLOADS_OBSERVED', reply
        data = reply['data']
        assert data['format'] == 'native-player-mesh-upload-events/1'
        assert data['timing'] == 'CPU_API_CALLS_NOT_GPU_COMPLETION'
        assert data['complete'] and data['droppedEvents'] == 0 and data['unattributedEvents'] == 0
        assert data['omittedIdentityBindings'] == 0 and len(data['events']) <= 256
        assert len(json.dumps(data).encode()) <= 524288
        context = data['context']
        assert context['sourceTick'] >= 0 and context['sourceGeneration'] == 1 and context['sourceSession'].startswith('session:')
        assert context['source'] == {'format': 'native-scene-source-address/1', **job['source'], 'sourceRevision': context['source']['sourceRevision']}
        for event in data['events']:
            assert not any(k in event for k in ['slot', 'partIndex', 'cacheKey', 'buffer'])
            if event['category'] == 'mesh-instance':
                assert event['payloadBytes'] == 148
                assert event['objectId'] in [f'fixture:mesh-{n}' for n in range(5)]
                assert event['renderId'].startswith('render:')
                assert event['meshComponentId'] == 'instance:mesh3d' and event['materialComponentId'] == 'instance:material'
                assert event['attribution'] == 'KNOWN_DRAW_COMPONENTS_NOT_CAUSAL_PROOF'
                assert event['operation'] in ['buffer-write', 'buffer-initialize']
            else:
                assert event['category'] == 'material-data-settings' and event['payloadBytes'] == 16
                assert event['attribution'] == 'SHARED_BINDING_NOT_UNIQUE_DRAW'
                assert event['operation'] == 'buffer-initialize'
                assert {r['role'] for r in event['resources']} == {'mesh', 'normal'}
                for resource in event['resources']:
                    assert sha(Path(job['root']) / resource['path']) == resource['contentSha256']
        samples.append(data)
        time.sleep(0.025)
    events = [e for data in samples for e in data['events']]
    assert {e['category'] for e in events} == {'mesh-instance', 'material-data-settings'}
    assert any(e['category'] == 'mesh-instance' and e['operation'] == 'buffer-write' for e in events)
    assert all(b['context']['renderAttempt'] > a['context']['renderAttempt'] for a, b in zip(samples, samples[1:]))
    for op, expected in [('read-static-uploads', 'STATIC_UPLOADS_OBSERVED'), ('read-renderer-uploads', 'UPLOADS_OBSERVED'), ('read-renderer-resources', 'RENDERER_OBSERVED')]:
        assert call({**request, 'requestId': 'inherited:' + op, 'operation': {'op': op}})['status'] == expected
    closed = call({**request, 'requestId': 'mesh:close', 'operation': {'op': 'request-close'}})
    assert closed['status'] == 'CLOSED' and closed['data']['teardownComplete']
    child.stdin.close()
    assert child.wait(timeout=30) == 0
    status = 'PASS'
except Exception:
    error = traceback.format_exc()
finally:
    if child.poll() is None:
        child.kill()
        child.wait(timeout=10)
        forced = True
    for thread in threads:
        thread.join(timeout=5)
        assert not thread.is_alive()
    if errors or any(sha(p) != h for p, h in hashes.items()):
        status = 'FAIL'
    result = {'identity': 'r17-mesh-upload-live/1', 'status': status, 'args': args, 'hashes': hashes,
              'samples': samples, 'rows': rows, 'error': error, 'readerErrors': errors, 'exitCode': child.returncode,
              'forcedCleanup': forced, 'stderr': stderr, 'scope': 'COMPILER_INDEXED_ORDINARY_WINDOW_NOT_HOST_GUI_OR_PERFORMANCE_QUALIFICATION', 'qualification': 'NOT_RUN', 'formalAdmission': False}
    write(out / 'result.json', result)
    print(json.dumps({'path': str(out / 'result.json'), 'status': status, 'samples': len(samples), 'events': sum(len(s['events']) for s in samples), 'forcedCleanup': forced, 'error': error}))
sys.exit(status != 'PASS')
