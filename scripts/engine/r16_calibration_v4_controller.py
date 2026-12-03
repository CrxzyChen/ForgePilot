"""Exact V3 controller specialization for the bounded V4 sample writer."""
import inspect
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def controller_source(owner):
    source = inspect.getsource(owner.run_window)
    edits = [
        ("'identity':'r16-owned-memory-timeline/3'", "'identity':'r16-owned-memory-timeline/4'"),
        ("    assert child.poll() is None,f'OWNED_WORKLOAD_EXIT:{child.poll()}'",
         "    assert child.poll() is None,f'OWNED_WORKLOAD_EXIT:{child.poll()}'\n    if monitor is not None:assert monitor.poll() is None,f'OBSERVER_EXIT_BEFORE_WORKLOAD:{monitor.poll()}'"),
        ("    assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])",
         "    assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])\n    validate_writer(timeline,target/'samples.jsonl')"),
    ]
    for before, after in edits:
        assert source.count(before) == 1, before
        source = source.replace(before, after)
    return source, edits

def validate_writer(final, raw):
    assert final['identity'] == 'r16-owned-memory-timeline/4'
    writer = final['writer']
    assert writer['method'] == 'bounded-fifo-external-writer/1'
    assert writer['failure'] is None and writer['sealed'] is True
    assert writer['maximumPendingRecords'] == 128 and writer['maximumPendingUtf8Bytes'] == 1048576
    assert writer['closeDeadlineSeconds'] == 5
    assert writer['pendingRecords'] == writer['pendingBytes'] == 0
    assert writer['acceptedRecords'] == writer['writtenRecords'] == final['completeSamples']
    assert writer['acceptedBytes'] == writer['writtenBytes'] == Path(raw).stat().st_size
    assert 0 < writer['peakPendingRecords'] <= 128 and 0 < writer['peakPendingBytes'] <= 1048576

def install(owner, path):
    source, _ = controller_source(owner)
    path = Path(path)
    assert path.read_text(encoding='utf-8') == source
    owner.OBSERVER = ROOT / 'scripts/engine/observe-r16-owned-memory-timeline-v4.py'
    namespace = dict(vars(owner), validate_writer=validate_writer)
    exec(compile(source, str(path), 'exec'), namespace)
    owner.run_window = namespace['run_window']
