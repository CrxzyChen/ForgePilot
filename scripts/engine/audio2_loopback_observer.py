"""Bounded external endpoint observer, shared by ordinary-host measurement gates."""
from array import array
import json
import math
from pathlib import Path
import queue
import subprocess
import threading


class LoopbackObserver:
    def __init__(self, binary, destination):
        self.root = Path(destination)
        self.root.mkdir(parents=True, exist_ok=True)
        self.queue = queue.Queue()
        self.stderr = (self.root / 'observer-stderr.txt').open('wb')
        self.child = subprocess.Popen([binary, str(self.root)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.stderr, creationflags=subprocess.CREATE_NO_WINDOW)
        self.thread = threading.Thread(target=self.read, daemon=True)
        self.thread.start()
        self.ready = self.queue.get(timeout=15)
        assert self.ready['status'] == 'ready', self.ready
        self.stages = []

    def read(self):
        with (self.root / 'observer-stdout.jsonl').open('wb') as sink:
            for line in iter(self.child.stdout.readline, b''):
                sink.write(line)
                sink.flush()
                try:
                    self.queue.put(json.loads(line))
                except ValueError:
                    self.queue.put({'status': 'INVALID_REPLY'})

    def capture(self, name):
        self.child.stdin.write(name.encode('ascii') + b'\n')
        self.child.stdin.flush()
        row = self.queue.get(timeout=10)
        assert row['stage'] == name and row['callbacks'], row
        assert row['errors'] == [] and row['overrun'] is False, row
        samples = array('f')
        samples.frombytes((self.root / (name + '.f32le')).read_bytes())
        assert len(samples) == row['samples'] and all(math.isfinite(x) for x in samples)
        channels, rate = self.ready['channels'], self.ready['sampleRate']
        assert len(samples) % channels == 0
        frames = len(samples) // channels
        assert frames >= rate * .35, (name, frames, rate)
        bands = []
        for hz in [440, 660, 880, 1100]:
            real = imag = 0
            for n in range(frames):
                phase = 2 * math.pi * hz * n / rate
                real += samples[n * channels] * math.cos(phase)
                imag += samples[n * channels] * math.sin(phase)
            bands.append(2 * math.hypot(real, imag) / frames)
        result = {'stage': name, 'frames': frames, 'amplitudes': bands}
        self.stages.append(result)
        return result

    def verify(self, has_audio, mode):
        stages = {s['stage']: s for s in self.stages}
        expected = ['initial', 'playing', 'recovered', 'closed' if mode == 'close' else 'eof', 'shutdown']
        assert list(stages) == expected, stages
        playing = stages['playing']['amplitudes']
        for name, row in stages.items():
            for index, value in enumerate(row['amplitudes']):
                if has_audio and name in ['playing', 'recovered', 'eof']:
                    assert value > .0001, (name, index, value)
                    assert .85 <= value / playing[index] <= 1.15, (name, index, value, playing[index])
                else:
                    assert value < .0001, (name, index, value)
                    if has_audio and name in ['closed', 'shutdown']:
                        assert value < playing[index] * .05, (name, index, value)
        return {'ready': self.ready, 'stages': self.stages, 'scope': 'OS_ENDPOINT_MIX_NOT_ACOUSTIC_OR_FULL_QUALIFICATION'}

    def close(self):
        try:
            if self.child.poll() is None:
                self.child.stdin.write(b'close\n')
                self.child.stdin.flush()
                self.child.stdin.close()
                self.child.wait(timeout=8)
            assert self.child.returncode == 0, self.child.returncode
        finally:
            if self.child.poll() is None:
                self.child.kill()
                self.child.wait(timeout=3)
            self.thread.join(timeout=3)
            self.stderr.close()
