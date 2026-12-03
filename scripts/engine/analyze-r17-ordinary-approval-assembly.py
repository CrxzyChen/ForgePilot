"""Retain every measured slow action in the verified current eighteen cells.

Run after collection and assembly. Full-mode attribution uses complete global
IPC joins; common-mode samples remain unattributed rather than inventing calls.
"""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def ref(path):
    path = Path(path).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    return dict(path=str(path), sha256=digest)


def bound(value):
    assert ref(value['path']) == value, value['path']


def main():
    verification_path = Path(sys.argv[1]).resolve()
    report = read(verification_path)
    assert report['status'] == 'SCOPED_CURRENT_ORDINARY_APPROVAL_18_CELLS_VERIFIED'
    assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
    assert report['coverage']['cells'] == 18 and report['coverage']['requiredSkips'] == 0
    bound(report['profile'])
    threshold = read(report['profile']['path'])['referenceTargetMs']
    assert threshold == 1000
    group_keys = ('repetition', 'preset', 'captureMode', 'phase', 'slot', 'kind')
    expected = {
        tuple(d[k] for k in group_keys): d['metrics']['secondAnimationFrameMs']['aboveReference']
        for d in report['distributions'] if d['phase'] == 'measured'
    }
    observed = dict.fromkeys(expected, 0)
    slow, cells = [], []
    for matrix_ref in report['rawMatrices']:
        bound(matrix_ref)
        matrix = read(matrix_ref['path'])
        assert matrix['changedInputs'] == []
        assert matrix['status'] == 'COLLECTED_PREVIEW_CLEANUP_REPLAY_REQUIRES_REVIEW'
        for cell in matrix['cells']:
            result_ref = dict(path=cell['result'], sha256=cell['sha256'])
            bound(result_ref)
            result = read(cell['result'])
            assert cell['status'] == 'PASS' and result['applicationExit']['code'] == 0
            assert result['forcedCleanup'] is False
            selected = [a for a in result['actions'] if a['phase'] == 'measured'
                        and a['timing']['secondAnimationFrameMs'] - a['timing']['startedMs'] > threshold]
            journal_ref, starts, ends = None, {}, {}
            if selected and cell['captureMode'] == 'full':
                journal = Path(cell['result']).parent / 'ipc.jsonl'
                journal_ref = ref(journal)
                assert journal_ref['sha256'] == next(h for p, h in matrix['artifacts'].items()
                                                     if Path(p).resolve() == journal.resolve())
                with journal.open(encoding='utf8') as stream:
                    for line in stream:
                        entry = json.loads(line)
                        target = starts if entry['kind'] == 'start' else ends if entry['kind'] == 'end' else None
                        if target is not None:
                            assert entry['id'] not in target
                            target[entry['id']] = entry
                assert starts.keys() == ends.keys()
            for action in selected:
                t = action['timing']
                key = tuple(cell[k] for k in group_keys[:3]) + ('measured', action['slot'], action['spec']['kind'])
                observed[key] += 1
                calls = []
                if cell['captureMode'] == 'full':
                    local_starts = {e['id'] for e in action['ipc'] if e['kind'] == 'start'}
                    for end in (e for e in action['ipc'] if e['kind'] == 'end'):
                        assert end == ends[end['id']]
                        start = starts[end['id']]
                        calls.append(dict(id=end['id'], channel=end['channel'],
                            method=start['args'][0] if end['channel'] == 'studio:changeset:review-action' else None,
                            startedInThisActionJournal=end['id'] in local_starts,
                            handlerMs=end['endedMs'] - end['startedMs'],
                            observerPayloadMs=end['observerEndedMs'] - end['observerStartedMs'],
                            rawStart=start, rawEnd=end))
                slow.append(dict(zip(group_keys, key)) | dict(ordinal=action['ordinal'],
                    elapsedMs=t['secondAnimationFrameMs'] - t['startedMs'],
                    rendererSettledMs=t['settledMs'] - t['startedMs'],
                    settledToFirstAnimationFrameMs=t['firstAnimationFrameMs'] - t['settledMs'],
                    firstToSecondAnimationFrameMs=t['secondAnimationFrameMs'] - t['firstAnimationFrameMs'],
                    rawTiming=t, calls=calls, sourceResult=result_ref, globalJournal=journal_ref,
                    attribution='GLOBAL_IPC_JOIN' if journal_ref else 'COMMON_MODE_NOT_INSTRUMENTED'))
            cells.append({k: cell[k] for k in group_keys[:3]} | dict(result=result_ref, slowActions=len(selected)))
    assert observed == expected
    assert len(cells) == 18 and len(slow) == sum(expected.values())
    summaries = []
    for mode in ('common', 'full'):
        for kind in sorted({d['kind'] for d in report['distributions']}):
            groups = [d for d in report['distributions'] if d['phase'] == 'measured'
                      and d['captureMode'] == mode and d['kind'] == kind]
            assert len(groups) == 72
            metrics = [d['metrics']['secondAnimationFrameMs'] for d in groups]
            summaries.append(dict(captureMode=mode, kind=kind, groups=len(groups),
                minPerGroupP95=min(m['p95'] for m in metrics), maxPerGroupP95=max(m['p95'] for m in metrics),
                maxSample=max(m['max'] for m in metrics), slowActions=sum(m['aboveReference'] for m in metrics)))
    out = Path(tempfile.mkdtemp(prefix='tail-analysis-', dir=verification_path.parent.parent))
    target = out / 'record.json'
    result = dict(status='SCOPED_CURRENT_18_CELL_TAILS_RECONCILED', analysisScript=ref(__file__),
        verification=ref(verification_path), coverage=report['coverage'], cells=cells,
        referenceTargetMs=threshold, aboveReferenceP95=report['aboveReferenceP95'], summaries=summaries,
        measuredActionsAboveReference=sorted(slow, key=lambda a: a['elapsedMs'], reverse=True),
        qualification='NOT_RUN', formalAdmission=False,
        limits=['Every measured action above the original reference is retained; no outlier removal or overhead subtraction.',
                'Per-group P95 ranges are descriptive, not pooled acceptance statistics.',
                'IPC requests spanning earlier actions must not be summed as additional independent delay.',
                'Common mode has no selected-handler transcript. Animation callbacks do not prove physical input or compositor latency.',
                'Internal causes and resolution of historical intermittent stalls are not established by these records.'])
    target.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
    print(json.dumps(dict(record=ref(target), status=result['status'], cells=len(cells),
                         slowActions=len(slow), aboveReferenceP95=len(result['aboveReferenceP95']), summaries=summaries)))


if __name__ == '__main__':
    main()
