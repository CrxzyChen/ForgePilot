"""Compiler-indexed ordinary control12 window; real controller resident upload events."""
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
job = fixture
binary = ROOT / 'target/debug/ai-game-player.exe'
base = ROOT / 'artifacts/engine-functional/r17-animation-derived-upload'
out = Path(tempfile.mkdtemp(prefix='live-', dir=base))


HASH_CACHE={}
def sha(p):
    p=Path(p).resolve();st=p.stat();key=(str(p),st.st_size,st.st_mtime_ns)
    if key not in HASH_CACHE:
        with p.open('rb') as f:HASH_CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
    return HASH_CACHE[key]


def write(p, value):
    Path(p).write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


for p, h in fixture['hashes'].items():
    assert sha(p) == h, p
inputs = [Path(__file__), fixture_path, binary, ROOT / 'docs/design/R17-ANIMATION-DERIVED-UPLOAD-v1.json', *sorted((ROOT / 'crates').rglob('*.rs'))]
hashes = {**fixture['hashes'], **{str(p): sha(p) for p in inputs}}
package=json.loads(Path(job['package']).read_text(encoding='utf8'));native=package['runtime']['native']
assert json.loads((Path(job['root'])/'scripts/runtime.json').read_text())['version']=='game-project/10'
assert len(native['program']['animation']['bindings'])==32 and len(native['program']['animation']['skins'])==128
expected={}
for skin in native['program']['animation']['skins']:
 expected[skin['value']['skinId']]=skin['value']
resources={r['id']:r for r in native['resources']}
protocol = 'native-player-control/14'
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
                assert len(line) <= 1024 * 1024 and size <= 528 * 540672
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
    request = {'protocol': protocol, 'requestId': 'controller:1', 'owner': attached['owner'], 'operation': {'op': 'read-frame-uploads'}}
    assert call({**request, 'owner': 'session:obsolete'})['error']['code'] == 'PLAYER_CONTROL_OWNER_STALE'
    assert call({**request, 'extra': True})['error']['code'] == 'PLAYER_CONTROL_REQUEST_INVALID'
    for i in range(64):
        reply = call({**request, 'requestId': f'controller:{i}'})
        assert reply['status'] == 'FRAME_UPLOADS_OBSERVED', reply
        data = reply['data']
        assert data['format'] == 'native-player-frame-upload-events/2'
        assert data['timing'] == 'CPU_API_CALLS_NOT_GPU_COMPLETION'
        assert data['complete'] == (data['droppedEvents'] == 0)
        assert len(data['events']) <= 256
        assert len(json.dumps(data).encode()) <= 524288
        context = data['context']
        assert context['sourceTick'] >= 0 and context['sourceGeneration'] == 1 and context['sourceSession'].startswith('session:')
        assert context['sceneId'] == package['scene']['id']
        for event in data['events']:
            assert not any(k in event for k in ['actor','slot','part','group','row','partIndex','cacheKey','buffer','firstCorner'])
            assert event['attribution']=='SHARED_RESOURCE_CALL_NOT_UNIQUE_DRAW_OR_CAUSAL_SOURCE'
            assert event['category'] in ['camera2d-uniform','scene3d-uniform','point-light-uniform','shadow-matrix','shadow-settings','shadow-fallback-instance','world-rectangle-instances','ui-rectangle-instances','ui-image-texture','ui-glyph-texture','animation-skin-vertices','animation-skin-palette','animation-original-attributes']
            assert event['payloadBytes'] > 0
            assert event['operation'] in ['buffer-write','buffer-initialize','texture-write']
            if event['category'] in ['shadow-matrix','shadow-settings']: assert event['payloadBytes']==(64 if event['category']=='shadow-matrix' else 16)
            if event['resource'].get('kind')=='engine':assert event['resource']['id']=='engine:'+event['category']
            if event['category'].startswith('animation-'):
                resource=event['resource'];assert resource['kind']=='animation-derived'
                skin=expected[resource['skinId']];mesh=resources[resource['meshId']]
                assert resource['sourceSha256']==skin['sourceHash'] and resource['meshSha256']==mesh['sourceHash']
                source=json.loads((Path(job['root'])/skin['sourcePath']).read_text(encoding='utf8'))
                assert resource['animationId']==source['animationId']
                assert resource['meaning']=='ADMITTED_DERIVATION_INPUTS_NOT_UPLOADED_BYTES_HASH'
                assert event['operation']=='buffer-initialize' and event['texture'] is None

        samples.append(data)
        time.sleep(0.025)
    events = [e for data in samples for e in data['events']]
    assert {'animation-skin-vertices','animation-skin-palette','animation-original-attributes','camera2d-uniform','scene3d-uniform'} <= {e['category'] for e in events}
    assert all(b['context']['renderAttempt'] > a['context']['renderAttempt'] for a, b in zip(samples, samples[1:]))
    for op, expected in [('read-controller-uploads','CONTROLLER_UPLOADS_OBSERVED'),('read-mesh-uploads','MESH_UPLOADS_OBSERVED'),('read-static-uploads', 'STATIC_UPLOADS_OBSERVED'), ('read-renderer-uploads', 'UPLOADS_OBSERVED'), ('read-renderer-resources', 'RENDERER_OBSERVED')]:
        inherited=call({**request, 'requestId': 'inherited:' + op, 'operation': {'op': op}});assert inherited['status'] == expected
        if op=='read-controller-uploads':assert inherited['data']['format']=='native-player-controller-upload-events/2'
    closed = call({**request, 'requestId': 'controller:close', 'operation': {'op': 'request-close'}})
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
    result = {'identity': 'r17-animation-derived-upload-live/1', 'status': status, 'args': args, 'hashes': hashes,
              'samples': samples, 'rows': rows, 'error': error, 'readerErrors': errors, 'exitCode': child.returncode,
              'forcedCleanup': forced, 'stderr': stderr, 'scope': 'SDK10_EXPLICIT_MIGRATION_512_STATIC_32_ACTORS_128_SKINS_WINDOW_CPU_CALLS_BOUNDED_PARTIAL_ALLOWED_NOT_HOST_GUI_OR_PERFORMANCE_QUALIFICATION', 'qualification': 'NOT_RUN', 'formalAdmission': False}
    write(out / 'result.json', result)
    print(json.dumps({'path': str(out / 'result.json'), 'status': status, 'samples': len(samples), 'events': sum(len(s['events']) for s in samples), 'forcedCleanup': forced, 'error': error}))
sys.exit(status != 'PASS')
