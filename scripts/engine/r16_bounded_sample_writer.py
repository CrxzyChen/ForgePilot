"""Bounded ordered JSONL publication; the sampler never waits for disk capacity."""
from collections import deque
from pathlib import Path
import threading
import time

MAX_PENDING_RECORDS = 128
MAX_PENDING_BYTES = 1048576
CLOSE_DEADLINE_SECONDS = 5


class SampleLogError(RuntimeError):
    pass


class BoundedSampleWriter:
    def __init__(self, path, *, opener=None, maximum_records=MAX_PENDING_RECORDS,
                 maximum_bytes=MAX_PENDING_BYTES, close_seconds=CLOSE_DEADLINE_SECONDS):
        assert 0 < maximum_records <= MAX_PENDING_RECORDS
        assert 0 < maximum_bytes <= MAX_PENDING_BYTES
        assert 0 < close_seconds <= CLOSE_DEADLINE_SECONDS
        self.path = Path(path)
        self.opener = opener or (lambda: self.path.open('xb'))
        self.maximum_records, self.maximum_bytes = maximum_records, maximum_bytes
        self.close_seconds = close_seconds
        self.condition = threading.Condition()
        self.queue = deque()
        self.ready = threading.Event()
        self.closing = self.sealed = False
        self.failure = None
        self.pending_records = self.pending_bytes = 0
        self.peak_records = self.peak_bytes = 0
        self.accepted_records = self.accepted_bytes = 0
        self.written_records = self.written_bytes = 0
        self.write_ns = self.flush_ns = self.maximum_write_ns = self.maximum_flush_ns = 0
        self.thread = threading.Thread(target=self._run, name='r16-sample-writer', daemon=True)

    def _fail(self, message):
        with self.condition:
            self.failure = self.failure or message

    def _check(self):
        if self.failure:
            raise SampleLogError(self.failure)

    def __enter__(self):
        self.thread.start()
        if not self.ready.wait(self.close_seconds):
            self._fail('WRITER_OPEN_TIMEOUT')
        with self.condition:
            self._check()
        return self

    def write(self, text):
        data = text.encode('utf-8')
        with self.condition:
            self._check()
            if self.closing:
                self._fail('WRITE_AFTER_CLOSE')
                self._check()
            if (self.pending_records + 1 > self.maximum_records or
                    self.pending_bytes + len(data) > self.maximum_bytes):
                self._fail('WRITER_BACKLOG_EXCEEDED')
                self._check()
            self.pending_records += 1
            self.pending_bytes += len(data)
            self.accepted_records += 1
            self.accepted_bytes += len(data)
            self.peak_records = max(self.peak_records, self.pending_records)
            self.peak_bytes = max(self.peak_bytes, self.pending_bytes)
            self.queue.append(data)
            self.condition.notify()
        return len(text)

    def flush(self):
        # Compatibility with the original publication block: actual flush is
        # ordered in the writer, and completion is acknowledged by close().
        with self.condition:
            self._check()

    def _run(self):
        try:
            with self.opener() as stream:
                self.ready.set()
                while True:
                    with self.condition:
                        self.condition.wait_for(lambda: self.queue or self.closing)
                        if not self.queue:
                            break
                        data = self.queue.popleft()
                    # Pending credits include this in-flight write until flush
                    # completes. No filesystem call holds the producer lock.
                    started = time.perf_counter_ns()
                    count = stream.write(data)
                    written = time.perf_counter_ns()
                    if count != len(data):
                        raise SampleLogError('WRITER_SHORT_WRITE')
                    stream.flush()
                    flushed = time.perf_counter_ns()
                    with self.condition:
                        self.pending_records -= 1
                        self.pending_bytes -= len(data)
                        self.written_records += 1
                        self.written_bytes += len(data)
                        self.write_ns += written - started
                        self.flush_ns += flushed - written
                        self.maximum_write_ns = max(self.maximum_write_ns, written - started)
                        self.maximum_flush_ns = max(self.maximum_flush_ns, flushed - written)
            with self.condition:
                self.sealed = True
        except Exception as exc:
            self._fail(f'{type(exc).__name__}: {exc}')
        finally:
            self.ready.set()

    def close(self):
        with self.condition:
            self.closing = True
            self.condition.notify()
        self.thread.join(self.close_seconds)
        if self.thread.is_alive():
            self._fail('WRITER_CLOSE_TIMEOUT')
        with self.condition:
            self._check()
            if (not self.sealed or self.pending_records or self.pending_bytes or
                    self.accepted_records != self.written_records or self.accepted_bytes != self.written_bytes):
                self._fail('WRITER_INCOMPLETE_DRAIN')
                self._check()

    def __exit__(self, *_):
        self.close()

    def report(self):
        with self.condition:
            return {'method': 'bounded-fifo-external-writer/1', 'failure': self.failure,
                'sealed': self.sealed and not self.thread.is_alive(),
                'maximumPendingRecords': self.maximum_records, 'maximumPendingUtf8Bytes': self.maximum_bytes,
                'closeDeadlineSeconds': self.close_seconds,
                'acceptedRecords': self.accepted_records, 'acceptedBytes': self.accepted_bytes,
                'writtenRecords': self.written_records, 'writtenBytes': self.written_bytes,
                'pendingRecords': self.pending_records, 'pendingBytes': self.pending_bytes,
                'peakPendingRecords': self.peak_records, 'peakPendingBytes': self.peak_bytes,
                'writeMs': self.write_ns / 1e6, 'flushMs': self.flush_ns / 1e6,
                'maximumWriteMs': self.maximum_write_ns / 1e6, 'maximumFlushMs': self.maximum_flush_ns / 1e6}
