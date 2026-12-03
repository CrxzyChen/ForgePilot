"""Reconstruct wheel/work association and reject detached counter corruption."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def associate(raw, detail, policy):
    assert raw['status'] == 'PASS' and not raw['failures'] and not raw['skips']
    assert len(raw['cases']) == policy['originalAssertionsPerWindow']
    assert all(c['status'] == 'PASS' for c in raw['cases'])
    assert raw['monitorSelection']['verifiedWindowDpi'] == 144 and raw['clientPhysical'] == [1920, 1080]
    events = raw['trace']
    assert not any(event['stage'] == 'trace-truncated' for event in events)
    assert [event['sequence'] for event in events] == sorted({event['sequence'] for event in events})
    wheel = [p for p in raw['posted'] if p['message'] == 0x20a]
    assert len(wheel) == 1 and wheel[0]['tick'] == detail['postedTick']
    by_sequence = {event['sequence']:event for event in events}
    before, after = [by_sequence[detail[k]] for k in ('beforeSequence', 'afterSequence')]
    assert before['stage'] == after['stage'] == 'present-submitted'
    assert before['sequence'] < after['sequence']
    assert before['tick'] < wheel[0]['tick'] <= after['tick']
    left, right = [event['details']['uiResources'] for event in (before, after)]
    assert left and right and all(left[k] == right[k] for k in ('document', 'sourceSha256', 'viewport', 'dpi'))
    assert left['dpi'] == 1.5 and left['viewport'] == [1280, 720]
    assert left['work'] == detail['before'] and right['work'] == detail['after']
    assert all(type(v) is int and v >= 0 for work in (left['work'], right['work']) for v in work.values())
    visited = right['work']['layoutNodes'] - left['work']['layoutNodes']
    selections = right['work']['rangeSelections'] - left['work']['rangeSelections']
    assert visited == detail['visitedNodes'] and selections == detail['rangeSelections']
    assert 0 <= visited <= policy['visitedNodeMax']
    expected_changed = raw['wheel']['clampedTarget'] > 0
    assert selections == (1 if expected_changed else 0)
    assert expected_changed or visited == 0
    retained = raw['wheel']['retainedRows']
    assert 0 < len(retained) <= policy['fractionalRowMax'] and len(retained) == detail['retainedRows']
    assert detail['normalizedDelta'] == raw['wheel']['normalizedLogicalDelta']
    assert detail['exactFrozenOffset'] == raw['wheel']['exactFrozenOffset']
    assert raw['audioCheck']['starts'] == raw['audioCheck']['terminalStops'] == 32
    assert raw['audioCheck']['hotRestarts'] == 0
    return dict(visited=visited, retainedRows=len(retained), retainedTotal=len(retained)+4,
                exactFrozenOffset=detail['exactFrozenOffset'], postedWheel=1, originalAssertions=len(raw['cases']))


def main():
    parent = Path(sys.argv[1]).resolve()
    assert parent.is_relative_to(ROOT / 'artifacts/engine-functional/r16-native-ui-scroll-work')
    policy = read('docs/testing/R16-NATIVE-UI-SCROLL-WORK.json')
    report = read(parent / 'result.json')
    assert report['status'] == 'PASS' and not report['failures'] and not report['skips'] and not report['changedInputs']
    assert report['qualification'] == 'NOT_RUN' and not report['formalAdmission']
    assert [case['id'] for case in report['cases']] == ['original-wheel-' + str(x) + '-with-native-work' for x in policy['offsets']]
    for field in ('hashes', 'artifactHashes'):
        for path, expected in report[field].items():
            assert sha(path) == expected, path
    rows, cases = [], []
    for case, offset in zip(report['cases'], policy['offsets']):
        assert case['status'] == 'PASS'
        folder = parent / ('wheel-' + str(offset))
        raw = read(folder / 'result.json')
        original = read(Path(policy['originalRaw']) / ('wheel-' + str(offset)) / 'result.json')
        assert [c['id'] for c in raw['cases']] == [c['id'] for c in original['cases']]
        wire = []
        for line in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines():
            try:
                event = json.loads(line)
            except ValueError:
                assert 'native-window-input-trace/1' not in line
                continue
            if event.get('kind') == 'native-window-input-trace/1':
                wire.append(event)
        assert wire == raw['trace']
        rows.append(dict(offset=offset, **associate(raw, case['details'], policy)))
        cases.append(dict(id=case['id'] + '-raw-wire-and-markers', status='PASS'))
    source_case = report['cases'][1]
    raw = read(parent / 'wheel-12/result.json')
    detail = source_case['details']
    controls = []
    for name, mutate in [
        ('required-original-assertion-missing', lambda r,d:r['cases'].pop()),
        ('failed-original-assertion-under-pass-label', lambda r,d:r['cases'][0].update(status='FAIL')),
        ('failed-original-receipt-under-pass-case', lambda r,d:r.update(status='FAIL')),
        ('required-skip', lambda r,d:r['skips'].append('device')),
        ('wrong-physical-DPI', lambda r,d:r['monitorSelection'].update(verifiedWindowDpi=96)),
        ('missing-actual-posted-wheel', lambda r,d:r.update(posted=[])),
        ('wrong-wheel-tick', lambda r,d:d.update(postedTick=d['postedTick']+1)),
        ('reversed-native-marker-order', lambda r,d:d.update(afterSequence=d['beforeSequence'])),
        ('forged-visited-node-count', lambda r,d:d.update(visitedNodes=d['visitedNodes']-1)),
        ('forged-range-selection-count', lambda r,d:d.update(rangeSelections=0)),
        ('forged-retained-row-count', lambda r,d:d.update(retainedRows=20)),
        ('f32-normalization-relabeled-exact', lambda r,d:d.update(exactFrozenOffset=not d['exactFrozenOffset'])),
        ('missing-native-work-counter', lambda r,d:next(e for e in r['trace'] if e['sequence']==d['afterSequence'])['details'].pop('uiResources')),
        ('changed-viewport-identity', lambda r,d:next(e for e in r['trace'] if e['sequence']==d['afterSequence'])['details']['uiResources'].update(viewport=[1000,720])),
    ]:
        value, decision = copy.deepcopy(raw), copy.deepcopy(detail)
        mutate(value, decision)
        try:
            associate(value, decision, policy)
        except (AssertionError, KeyError, TypeError, ValueError):
            controls.append(dict(id=name, status='PASS'))
        else:
            raise AssertionError('Accepted detached corruption: ' + name)
    out = Path(tempfile.mkdtemp(prefix='audit-', dir=parent.parent))
    result = dict(identity='r16-native-ui-scroll-work-audit/1', status='PASS', cases=cases,
        rejectionControls=controls, failures=[], skips=[], changedInputs=[], rows=rows,
        maximumVisitedNodes=max(row['visited'] for row in rows),
        maximumRetainedRows=max(row['retainedRows'] for row in rows),
        maximumRetainedTotal=max(row['retainedTotal'] for row in rows),
        originalAssertions=sum(row['originalAssertions'] for row in rows), audioCursorPairs=7*32,
        hashes={**report['hashes'], **report['artifactHashes'], str(parent/'result.json'):sha(parent/'result.json'),
                str(Path(__file__)):sha(__file__)}, qualification='NOT_RUN', formalAdmission=False,
        scope='Actual144DPI original seven wheel journeys and14 detached corruption controls; source-equivalent observer only. f32 offset deviations, full numeric/default parity, otherDPI, hardware/memory/GPU gaps remain separate.')
    path = out / 'result.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status='PASS', path=str(path), cases=7, controls=len(controls),
                         originalAssertions=result['originalAssertions'], maxVisited=result['maximumVisitedNodes'],
                         maxRows=result['maximumRetainedRows'], maxTotal=result['maximumRetainedTotal'])))


if __name__ == '__main__':
    main()
