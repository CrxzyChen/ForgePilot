"""Original six-parent audit with V4 sealing and exact byte-count checks."""
from pathlib import Path

ORIGINAL_AUDITOR = Path(__file__).with_name('audit-r16-bounded-calibration.py').resolve()

def audit_writer(final, raw):
    w = final['writer']
    assert w['method'] == 'bounded-fifo-external-writer/1'
    assert w['sealed'] is True and w['failure'] is None
    assert (w['maximumPendingRecords'], w['maximumPendingUtf8Bytes'], w['closeDeadlineSeconds']) == (128, 1048576, 5)
    assert w['pendingRecords'] == w['pendingBytes'] == 0
    # Independently count the durable raw records; don't trust accepted/written
    # counters to agree merely because they came from the same writer.
    with Path(raw).open('rb') as stream:
        rows, size = 0, 0
        for line in stream:
            assert line.endswith(b'\n')
            rows += 1; size += len(line)
    assert rows == w['acceptedRecords'] == w['writtenRecords'] == final['completeSamples']
    assert size == w['acceptedBytes'] == w['writtenBytes']
    assert 0 < w['peakPendingRecords'] <= 128 and 0 < w['peakPendingBytes'] <= 1048576

source = ORIGINAL_AUDITOR.read_text(encoding='utf-8')
patches = [
    ("    assert final['identity'] == 'r16-owned-memory-timeline/3'",
     "    assert final['identity'] == 'r16-owned-memory-timeline/4'\n    audit_writer(final, directory / 'timeline/samples.jsonl')"),
    ("not child['failure']", "not child.get('failure')"),
]
for before, after in patches:
    assert source.count(before) == 1, before
    source = source.replace(before, after)
exec(compile(source, str(ORIGINAL_AUDITOR), 'exec'), globals())
