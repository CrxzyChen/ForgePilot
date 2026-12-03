"""Actual preimplementation control rejection and legacy window observation."""
import hashlib
import json
from pathlib import Path
import queue
import subprocess
import tempfile
import threading
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-sprite-upload-events'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='baseline-', dir=BASE))
BINARY = ROOT / 'target/debug/ai-game-player.exe'
CONTRACT = ROOT / 'docs/design/R17-SPRITE-UPLOAD-EVENTS-v1.json'


def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def read(p): return json.loads(Path(p).read_text(encoding='utf-8'))
def write(p, value): Path(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())


prior_path = ROOT / 'artifacts/engine-functional/R17/player-live-decode/run-rD8kYN/result.json'
prior = read(prior_path)
raw = Path(next(p for p in prior['artifactHashes'] if p.endswith('observations.json')))
assert sha(raw) == prior['artifactHashes'][str(raw)]
fixture = next(f for f in read(raw) if f['id'] == 'ui-sprite-audio')
inputs = [Path(__file__), CONTRACT, prior_path, raw, BINARY, ROOT / 'Cargo.toml', ROOT / 'Cargo.lock', ROOT / 'crates/player/Cargo.toml', *sorted((ROOT / 'crates').rglob('*.rs'))]
for p in Path(fixture['root']).rglob('*'):
    if p.is_file():
        assert sha(p) == prior['hashes'][str(p)], p
        inputs.append(p)
hashes = {str(p): sha(p) for p in dict.fromkeys(inputs)}
snapshots = {}
for p in [CONTRACT, BINARY, ROOT / 'crates/player/src/main.rs', ROOT / 'crates/player/src/native_sprite_instances.rs', ROOT / 'crates/player/src/player_control_stdio.rs', ROOT / 'crates/player/src/native_player_worker.rs', ROOT / 'crates/player/src/native_sprites_selected.rs', ROOT / 'crates/player/src/native_player.rs']:
    target = OUT / 'before' / p.relative_to(ROOT)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(p.read_bytes())
    assert sha(target) == hashes[str(p)]
    snapshots[str(p)] = str(target)
rows = []
for version in [8, 7]:
    protocol = f'native-player-control/{version}'
    folder = OUT / f'control-{version}'; folder.mkdir()
    args = [str(BINARY), '--package', fixture['package'], '--native-window-input-trace', '--smoke', '120', '--observe-player-resource-decode', 'native-player-live-decode/1', '--player-control-stdio', protocol]
    row = {'id': 'native-selection-and-live-delivery' if version == 8 else 'control7-regression', 'args': args, 'status': 'FAIL', 'requests': []}
    rows.append(row)
    child = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    messages = queue.Queue(); errors = []; stdout_values = []; stderr_values = []
    def drain(stream, path, is_stdout):
        try:
            size = 0
            with path.open('wb') as log:
                while line := stream.readline(1024 * 1024 + 1):
                    size += len(line)
                    assert len(line) <= 1024 * 1024 and size <= 32 * 1024 * 1024
                    log.write(line); log.flush()
                    try: value = json.loads(line)
                    except (ValueError, UnicodeDecodeError): continue
                    (stdout_values if is_stdout else stderr_values).append(value)
                    if is_stdout and value.get('protocol') == protocol: messages.put(value)
        except Exception: errors.append(traceback.format_exc())
        finally:
            if is_stdout: messages.put(None)
    threads = [threading.Thread(target=drain, args=(child.stdout, folder / 'stdout.jsonl', True)), threading.Thread(target=drain, args=(child.stderr, folder / 'stderr.jsonl', False))]
    for thread in threads: thread.start()
    def receive():
        value = messages.get(timeout=10)
        assert value is not None, 'Player exited without selected control attachment or reply'
        return value
    def call(request):
        assert child.poll() is None
        child.stdin.write((json.dumps(request) + '\n').encode()); child.stdin.flush()
        result = receive(); row['requests'].append({'request': request, 'reply': result})
        return result
    try:
        attached = receive(); row['attached'] = attached
        assert attached['status'] == 'ATTACHED'
        request = {'protocol': protocol, 'requestId': 'upload:read', 'owner': attached['owner'], 'operation': {'op': 'read-renderer-uploads' if version == 8 else 'read-renderer-resources'}}
        sample = call(request); row['sample'] = sample
        if version == 8:
            assert sample['status'] == 'UPLOADS_OBSERVED'
            assert sample['data']['format'] == 'native-player-sprite-upload-events/1'
        else:
            assert sample['status'] == 'RENDERER_OBSERVED'
            assert sample['data']['format'] == 'native-player-renderer-resources/3'
            assert sample['data']['frame'] > 0 and sample['data']['spriteWork']['outputUploads'] > 0
            assert 'uploadEvents' not in sample['data'] and 'events' not in sample['data']
            row['legacyLimitation'] = 'Actual sprite uploads occurred; current reply exposes cumulative counters, no individual call/Tick/source-field event records.'
        close = call({**request, 'requestId': 'upload:close', 'operation': {'op': 'request-close'}})
        assert close['status'] == 'CLOSED' and close['data']['teardownComplete'] is True
        child.stdin.close(); assert child.wait(timeout=30) == 0
        row['status'] = 'PASS'
    except Exception: row['error'] = traceback.format_exc()
    finally:
        if child.poll() is None: child.kill(); child.wait(timeout=10); row['terminatedByProbe'] = True
        for thread in threads: thread.join(timeout=5); assert not thread.is_alive()
        row['exitCode'] = child.returncode; row['readerErrors'] = errors
        row['stdout'] = stdout_values; row['stderr'] = stderr_values
        assert not errors, errors
        write(OUT / 'observations.json', rows)
for p, h in hashes.items(): assert sha(p) == h, p
result = {'identity': 'r17-sprite-upload-baseline/1', 'status': 'PASS' if all(r['status'] == 'PASS' for r in rows) else 'FAIL', 'cases': rows, 'hashes': hashes, 'sourceSnapshots': snapshots, 'scope': 'Actual current binary control8 capability baseline plus actual current control7 rendering regression. Existing fixture has no source index; source-qualified event tests require a freshly compiled selected-sprite fixture after implementation.', 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(OUT / 'result.json', result)
print(json.dumps({'path': str(OUT / 'result.json'), 'sha256': sha(OUT / 'result.json'), 'status': result['status'], 'cases': [{'id': r['id'], 'status': r['status'], 'exitCode': r['exitCode']} for r in rows]}))
raise SystemExit(result['status'] != 'PASS')
