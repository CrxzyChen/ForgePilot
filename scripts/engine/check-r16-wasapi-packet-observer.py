"""One quiet endpoint capture to validate raw packet observation, not game audio."""
from array import array
import hashlib
import json
import math
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time
import traceback

binary, destination = sys.argv[1:]
out = Path(destination)
out.mkdir(parents=True, exist_ok=True)
events = queue.Queue()
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'scope': 'Quiet installed-endpoint observer metadata validation only; no game-host journey or audio-performance qualification.'}
stderr = (out / 'stderr.txt').open('wb')
child = subprocess.Popen([binary, str(out)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)


def read():
    with (out / 'stdout.jsonl').open('wb') as sink:
        for line in iter(child.stdout.readline, b''):
            sink.write(line)
            sink.flush()
            try:
                events.put(json.loads(line))
            except ValueError:
                events.put({'status': 'INVALID_JSON'})


thread = threading.Thread(target=read, daemon=True)
thread.start()


def request(op):
    child.stdin.write(json.dumps({'op': op}).encode('utf-8') + b'\n')
    child.stdin.flush()
    response = events.get(timeout=10)
    assert response.get('op') == op, response
    return response


try:
    ready = events.get(timeout=15)
    assert ready['status'] == 'ready' and ready['discontinuityFlags'] == 'RAW_WASAPI_GETBUFFER'
    report['ready'] = ready
    # Deterministic observer warmup precedes explicit start; prelude is retained.
    time.sleep(.25)
    report['start'] = request('start')
    time.sleep(1)
    report['stop'] = request('stop')
    child.stdin.close()
    child.wait(timeout=8)
    assert child.returncode == 0, child.returncode
    raw = json.loads((out / 'capture.json').read_text(encoding='utf-8'))
    assert raw['errors'] == [] and not raw['overrun'], raw
    assert raw['packets'] and raw['prelude']
    samples = array('f')
    samples.frombytes((out / 'capture.f32le').read_bytes())
    if sys.byteorder != 'little':
        samples.byteswap()
    assert len(samples) == raw['samples'] >= ready['sampleRate'] * ready['channels'] * .8
    assert all(math.isfinite(s) for s in samples)
    index = 0
    previous = raw['prelude'][-1]
    gaps = []
    callback_offsets_ms = []
    discontinuities = timestamp_errors = silent = unknown = 0
    for packet in raw['packets']:
        assert packet['firstSample'] == index
        assert packet['samples'] == packet['frames'] * 2
        assert packet['qpc100ns'] > previous['qpc100ns'] > 0
        # Preserve the signed offset. Loopback timestamps describe endpoint
        # positions; they are not guaranteed to precede callback delivery.
        # No callback-to-packet latency acceptance is inferred from this check.
        assert packet['callbackQpc100ns'] > 0
        callback_offsets_ms.append((packet['callbackQpc100ns'] - packet['qpc100ns']) / 10000)
        gap = packet['deviceFrame'] - previous['deviceFrame'] - previous['frames']
        if gap:
            gaps.append({'firstSample': index, 'deviceFrameGap': gap})
        flags = packet['flags']
        discontinuities += bool(flags & 1)
        timestamp_errors += bool(flags & 4)
        unknown += bool(flags & ~7)
        if flags & 2:
            silent += 1
            assert all(s == 0 for s in samples[index:index + packet['samples']])
        index += packet['samples']
        previous = packet
    assert index == len(samples)
    report['packets'] = {'count': len(raw['packets']), 'prelude': len(raw['prelude']), 'samples': index, 'discontinuities': discontinuities, 'timestampErrors': timestamp_errors, 'silent': silent, 'unknownFlags': unknown, 'deviceGaps': gaps}
    report['callbackMinusEndpointQpcMs'] = {'minimum': min(callback_offsets_ms), 'maximum': max(callback_offsets_ms), 'latencyQualification': 'NOT_RUN'}
    assert not (discontinuities or timestamp_errors or unknown or gaps), report['packets']
    rms = math.sqrt(sum(s * s for s in samples) / len(samples))
    report['rms'] = rms
    report['clippedSamples'] = sum(abs(s) >= 1 for s in samples)
    if rms > .001:
        report['status'] = 'ENVIRONMENT_CONTAMINATION'
        raise AssertionError('Quiet endpoint baseline contaminated; no other app was stopped or signal subtracted')
    assert report['clippedSamples'] == 0
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
finally:
    if child.poll() is None:
        child.kill()
        child.wait(timeout=5)
    thread.join(timeout=3)
    stderr.close()
    report['exit'] = child.returncode
    report['hashes'] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in out.iterdir() if p.is_file()}
    (out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
