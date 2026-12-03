"""Export actual endpoint samples at unchanged gain; never synthesize substitutes."""
from array import array
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import wave

player_receipt, studio_receipt, capacity_receipt, scene_folder = sys.argv[1:]
parent = Path('artifacts/engine-product/N06')
out = Path(tempfile.mkdtemp(prefix='listening-', dir=parent)).resolve()
hashes = {}


def read(path):
    p = Path(path)
    hashes[str(p)] = hashlib.sha256(p.read_bytes()).hexdigest()
    return json.loads(p.read_text(encoding='utf8'))


def receipt(path):
    r = read(path)
    assert r['status'] == 'PASS' and not r['failures'] and not r['changedInputs']
    for p, expected in {**r['hashes'], **r['artifactHashes']}.items():
        assert hashlib.sha256(Path(p).read_bytes()).hexdigest() == expected, p
    return r


def export(name, rate, channels, sources):
    pcm = array('h')
    stages = []
    for stage, p in sources:
        raw = Path(p).read_bytes()
        hashes[str(p)] = hashlib.sha256(raw).hexdigest()
        samples = array('f')
        samples.frombytes(raw)
        if sys.byteorder != 'little':
            samples.byteswap()
        assert len(samples) % channels == 0 and all(math.isfinite(v) and abs(v) <= 1 for v in samples)
        start = len(pcm) / channels / rate
        pcm.extend(max(-32768, min(32767, round(v * 32768))) for v in samples)
        stages.append(dict(stage=stage, startSeconds=start, durationSeconds=len(samples)/channels/rate, source=str(p)))
    if sys.byteorder != 'little':
        pcm.byteswap()
    wav = out / (name + '.wav')
    with wave.open(str(wav), 'wb') as stream:
        stream.setnchannels(channels)
        stream.setsampwidth(2)
        stream.setframerate(rate)
        stream.writeframes(pcm.tobytes())
    return dict(name=name, file=str(wav), sha256=hashlib.sha256(wav.read_bytes()).hexdigest(),
                sampleRate=rate, channels=channels, stages=stages, gain=1, normalization=False)


clips = []
for name, path in [('player-controls', player_receipt), ('studio-controls', studio_receipt)]:
    r = receipt(path)
    root = Path(r['cases'][0]['details']['destination']) / 'loopback'
    info = read(root / 'capture.json')
    clips.append(export(name, info['sampleRate'], info['channels'], [('continuous-control-journey', root / 'capture.f32le')]))
r = receipt(capacity_receipt)
root = Path(r['cases'][1]['details']['receipt']).parent
info = read(root / 'result.json')['loopback']['ready']
clips.append(export('player-128-voices', info['sampleRate'], info['channels'],
                    [(s, root / 'loopback' / (s + '.f32le')) for s in ['initial', 'playing', 'recovered', 'closed', 'shutdown']]))
root = Path(scene_folder)
info = read(root / 'observer-ready.json')
scenes = read(root / 'workbench-result.json')
assert scenes['status'] == 'PASS' and len(scenes['cases']) == 5 and not scenes['errors']
clips.append(export('studio-scenes-device', info['sampleRate'], info['channels'],
                    [(s['name'], root / 'loopback' / (s['name'] + '.f32le')) for s in scenes['stages']]))
hashes[__file__] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
(out / 'result.json').write_text(json.dumps(dict(identity='engine-audio-listening-export/1', status='PREPARED_NOT_LISTENED',
    listening='PENDING_USER', clips=clips, hashes=hashes,
    scope='Actual default OS endpoint mix, PCM16 quantization only; unchanged gain, no normalization or synthesized sounds. Listening is separate from numerical or acoustic qualification.'), indent=2), encoding='utf8')
print(json.dumps(dict(out=str(out), clips=[dict(name=c['name'], file=c['file'], seconds=sum(s['durationSeconds'] for s in c['stages'])) for c in clips])))
