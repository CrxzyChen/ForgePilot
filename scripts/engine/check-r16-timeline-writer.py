"""Bounded logging faults plus original coverage and short native observer cases."""
import ast
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import threading
import traceback
import sys
from types import SimpleNamespace
from r16_bounded_sample_writer import BoundedSampleWriter, SampleLogError

ROOT = Path(__file__).resolve().parents[2]
def module(name, file):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(file))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value
v4 = module('timeline_v4_candidate', 'observe-r16-owned-memory-timeline-v4.py')
original_checks = module('timeline_original_checks', 'check-r16-memory-timeline.py')
original_synthetic = original_checks.synthetic
def synthetic(*args, **kwargs):
    row = original_synthetic(*args, **kwargs)
    for p in row['sample']['observation']['processes']:
        p['lifetimeRssPeakStatus'] = 'AVAILABLE'
    return row
original_checks.synthetic = synthetic
original_checks.timeline = v4

class Sink:
    def __init__(self, *, block=False, failure=None):
        self.entered, self.release = threading.Event(), threading.Event()
        if not block: self.release.set()
        self.data, self.closed, self.failure = bytearray(), False, failure
    def __enter__(self):
        if self.failure == 'open': raise OSError('controlled open failure')
        return self
    def write(self, data):
        if self.failure == 'write': raise OSError('controlled write failure')
        self.data.extend(data)
        return len(data) - 1 if self.failure == 'short' else len(data)
    def flush(self):
        self.entered.set()
        assert self.release.wait(5), 'fixture release timeout'
        if self.failure == 'flush': raise OSError('controlled flush failure')
    def __exit__(self, *_): self.closed = True

def rejected(action, contains):
    try:
        action()
    except SampleLogError as exc:
        assert contains in str(exc), str(exc)
        return
    raise AssertionError('Expected rejection: ' + contains)

def blocked_publication():
    sink = Sink(block=True)
    writer = BoundedSampleWriter('unused', opener=lambda: sink)
    rows = [json.dumps({'slot': i, 'text': '原始记录'}, ensure_ascii=False) + '\n' for i in range(6)]
    with writer:
        try:
            writer.write(rows[0]); writer.flush()
            assert sink.entered.wait(2)
            # The worker cannot finish the first flush until release is set;
            # all remaining producer calls must nevertheless complete.
            for row in rows[1:]: writer.write(row); writer.flush()
            pending = writer.report()
            assert pending['pendingRecords'] == 6 and pending['writtenRecords'] == 0
            assert pending['pendingBytes'] == len(''.join(rows).encode('utf-8'))
        finally:
            sink.release.set()
    result = writer.report()
    assert bytes(sink.data) == ''.join(rows).encode('utf-8') and sink.closed
    assert result['sealed'] and result['writtenRecords'] == 6 and result['pendingBytes'] == 0
    return result

def capacity():
    receipts = []
    for label, kwargs, rows in [
        ('inflight-record-count', {'maximum_records': 2}, ['a\n', 'b\n', 'c\n']),
        ('inflight-utf8-bytes', {'maximum_bytes': 8}, ['中\n', '文\n', 'x']),
        ('single-oversize', {'maximum_bytes': 3}, ['abcd'])]:
        sink = Sink(block=True)
        writer = BoundedSampleWriter('unused', opener=lambda: sink, **kwargs)
        writer.__enter__()
        try:
            if len(rows) > 1:
                writer.write(rows[0]); assert sink.entered.wait(2)
                writer.write(rows[1])
            rejected(lambda: writer.write(rows[-1]), 'WRITER_BACKLOG_EXCEEDED')
            snapshot = writer.report()
            assert snapshot['peakPendingRecords'] <= writer.maximum_records
            assert snapshot['peakPendingBytes'] <= writer.maximum_bytes
        finally:
            sink.release.set()
            rejected(writer.close, 'WRITER_BACKLOG_EXCEEDED')
        report = writer.report()
        assert report['sealed'] and report['pendingRecords'] == report['pendingBytes'] == 0
        expected = ''.join(rows[:-1]).encode('utf-8')
        assert bytes(sink.data) == expected
        receipts.append({'control': label, 'report': report})
    return receipts

def io_failures():
    receipts = []
    for failure in ['open', 'write', 'short', 'flush']:
        sink = Sink(failure=failure)
        writer = BoundedSampleWriter('unused', opener=lambda: sink)
        def run():
            with writer: writer.write('record\n')
        rejected(run, 'WRITER_SHORT_WRITE' if failure == 'short' else f'controlled {failure} failure')
        writer.thread.join(2)
        report = writer.report()
        assert report['failure'] and not report['sealed'] and not writer.thread.is_alive()
        receipts.append({'control': failure, 'report': report})
    return receipts

def close_timeout():
    sink = Sink(block=True)
    writer = BoundedSampleWriter('unused', opener=lambda: sink, close_seconds=.1)
    writer.__enter__()
    try:
        writer.write('record\n'); assert sink.entered.wait(2)
        rejected(writer.close, 'WRITER_CLOSE_TIMEOUT')
        failed = writer.report()
        assert not failed['sealed'] and failed['pendingRecords'] == 1
    finally:
        sink.release.set(); writer.thread.join(2)
    assert not writer.thread.is_alive() and writer.report()['failure'] == 'WRITER_CLOSE_TIMEOUT'
    return failed

def unchanged_decisions():
    old, new = ast.parse(v4.base.source), ast.parse(v4.source)
    def selected(tree, kind, name=None):
        return next(n for n in ast.walk(tree) if isinstance(n, kind) and (name is None or n.name == name))
    for kind, name in [(ast.ClassDef, 'Summary'), (ast.While, None)]:
        assert ast.dump(selected(old, kind, name)) == ast.dump(selected(new, kind, name))
    controls = original_checks.coverage_decisions()
    peaks = original_checks.non_simultaneous_peaks()
    # V2's read function uses the original ancestry selector in its globals;
    # the wrapper module itself does not re-export that function.
    assert v4.native_snapshot.namespace['select_owners'] is v4.native_snapshot.original.select_owners
    original_checks.timeline = SimpleNamespace(native_snapshot=v4.native_snapshot.original)
    try:
        identities = original_checks.owner_generations()
    finally:
        original_checks.timeline = v4
    raw = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-Fi5u2e/pair-1-idle/timeline/samples.jsonl'
    original_result = json.loads((raw.parent / 'final.json').read_text(encoding='utf-8'))
    summary = v4.Summary(original_result['rootPid'], original_result['rootBirth'])
    for line in raw.read_text(encoding='utf-8').splitlines(): summary.add(json.loads(line))
    replay = summary.result('EXPLICIT_STOP')
    assert replay['coverage'] == 'NOT_RUN' and replay['skippedSlots'] == 24
    for key, value in replay.items(): assert original_result[key] == value, key
    return {'originalCoverageControls': controls, 'originalPeaks': peaks, 'originalIdentities': identities,
            'historicalFailedSlotsStillRejected': 24, 'summaryAndSamplerAstIdentical': True}

def main_close_failure(out):
    directory = out / 'controlled-close-failure'
    sink = Sink(block=True)
    writers = []
    class RealBlockedSink(Sink):
        def __enter__(self):
            self.file = (directory / 'samples.jsonl').open('xb')
            return self
        def write(self, data): return self.file.write(data)
        def flush(self):
            self.file.flush()
            sink.entered.set()
            assert sink.release.wait(5)
        def __exit__(self, *_): self.file.close()
    def writer_factory(path):
        value = BoundedSampleWriter(path, opener=RealBlockedSink, close_seconds=.05)
        writers.append(value)
        return value
    class Reader:
        def __init__(self, *_): pass
        def read(self): return synthetic(0)['sample']
    original_reader, original_writer, argv = v4.Reader, v4.BoundedSampleWriter, sys.argv
    def stop_after_first_write():
        assert sink.entered.wait(2)
        (directory / 'stop.json').write_text(json.dumps({'identity': v4.IDENTITY, 'rootPid': 1, 'rootBirth': '1'}), encoding='utf-8')
    stopper = threading.Thread(target=stop_after_first_write)
    try:
        v4.Reader, v4.BoundedSampleWriter = Reader, writer_factory
        sys.argv = ['observer', '1', '1', str(directory), '--maximum-seconds', '2']
        stopper.start()
        assert v4.main() == 1
        report = json.loads((directory / 'final.json').read_text(encoding='utf-8'))
        assert report['status'] == 'FAIL' and report['coverage'] == 'NOT_RUN'
        assert report['completeSamples'] >= 2 and report['completion'] == 'LOGGING_FAILED'
        assert report['writer']['failure'] == 'WRITER_CLOSE_TIMEOUT' and not report['writer']['sealed']
        assert (directory / 'samples.jsonl').exists()
        assert str(directory / 'samples.jsonl') not in report['artifactHashes']
    finally:
        sink.release.set()
        stopper.join(2)
        for writer in writers: writer.thread.join(2)
        v4.Reader, v4.BoundedSampleWriter, sys.argv = original_reader, original_writer, argv
    assert all(not w.thread.is_alive() for w in writers)
    return {'result': str(directory / 'final.json'), 'completedNativeFixtureSamples': report['completeSamples'],
            'lateDrainNeverPromoted': True, 'unsealedFileNotHashedByObserver': True}

def main():
    base = ROOT / 'artifacts/engine-functional/r16-timeline-writer'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='checks-', dir=base))
    cases = []
    for name, action in [
        ('sampling-publication-continues-during-blocked-flush-and-drains-exact-bytes', blocked_publication),
        ('record-and-utf8-ceilings-include-inflight-write', capacity),
        ('open-write-short-write-and-flush-failures-reject', io_failures),
        ('close-timeout-remains-failed-after-late-drain', close_timeout),
        ('original-sampling-summary-controls-and-real-failure-preserved', unchanged_decisions),
        ('observer-main-rejects-unsealed-finalization-and-omits-unstable-hash', lambda: main_close_failure(out)),
        ('original-real-native-peak-and-child-retirement', lambda: original_checks.real_peak(out)),
        ('original-real-wrong-birth-rejection', lambda: original_checks.wrong_birth(out))]:
        try:
            cases.append({'id': name, 'status': 'PASS', 'details': action()})
        except Exception:
            cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})
    bound = [Path(__file__).resolve(), Path(v4.__file__), v4.V3, v4.ORIGINAL, v4.WRITER,
        v4.READER, v4.READER.with_name('owned-process-native-snapshot.py'), v4.CONTRACT,
        Path(original_checks.__file__), ROOT / 'scripts/engine/check-r16-timeline-writer-baseline.py']
    result = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
        'cases': cases, 'failures': [c for c in cases if c['status'] == 'FAIL'], 'skips': [],
        'qualification': 'NOT_RUN', 'formalAdmission': False,
        'hashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in bound},
        'artifactHashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in out.rglob('*') if p.is_file()}}
    (out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'failures': result['failures']}))
    return int(result['status'] != 'PASS')

if __name__ == '__main__':
    raise SystemExit(main())
