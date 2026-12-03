"""Map explicit fence marks and task coverage without inventing driver identities."""
import copy
import hashlib
import json
import pathlib
import statistics
import sys


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf8'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def union(spans):
    total = 0
    end = float('-inf')
    for a, b in sorted(spans):
        assert b >= a
        total += max(0, b - max(a, end))
        end = max(end, b)
    return total / 1000


def analyze(raw, trace, seal):
    assert raw['status'] == 'PASS' and len(raw['triples']) == 3
    assert raw['allocated'] == raw['deleted'] == 238 and raw['ownedAfterClose'] == 0
    assert seal['status'] == 'SEALED' and not seal['dataLossOccurred'] and not seal['overflow']
    assert seal['bytes'] <= 67108864 and seal['marks'] == len(raw['marks']) <= 4096
    es = trace['traceEvents']
    marks = [e for e in es if e.get('cat') == 'blink.user_timing' and e.get('name', '').startswith('n08-early-fence:')]
    assert len(marks) == len(raw['marks'])
    by_name = {e['name']: e for e in marks}
    assert len(by_name) == len(marks)
    mapped = []
    offsets = []
    for i, row in enumerate(raw['marks']):
        assert row['name'] == 'n08-early-fence:' + str(i)
        e = by_name[row['name']]
        data = e['args']['data']
        assert json.loads(data['detail']) == row['detail']
        assert abs(data['startTime'] - row['time']) < 1e-5
        offsets.append(e['ts'] - row['time'] * 1000)
        mapped.append((e, row['detail']))
    assert max(offsets) - min(offsets) <= 2
    renderer = (marks[0]['pid'], marks[0]['tid'])
    assert all((e['pid'], e['tid']) == renderer for e in marks)
    assert any(e.get('name') == 'thread_name' and (e['pid'], e['tid']) == renderer
               and e['args']['name'] == 'CrRendererMain' for e in es)
    gpu_threads = {(e['pid'], e['tid']) for e in es if e.get('name') == 'thread_name' and e['args']['name'] == 'CrGpuMain'}
    assert len(gpu_threads) == 1
    gpu = next(iter(gpu_threads))
    groups = {}
    for e, detail in mapped:
        if detail['id']:
            groups.setdefault(detail['id'], []).append((e, detail))
    assert sorted(groups) == list(range(1, 26))
    tasks = [e for e in es if e.get('ph') == 'X' and e.get('name') == 'ThreadControllerImpl::RunTask' and (e['pid'], e['tid']) == renderer]
    cache = [e for e in tasks if e.get('args', {}).get('src_file', '').endswith('/webgl_sync.cc')]
    work = [e for e in es if e.get('ph') == 'X' and e.get('name') == 'CommandBufferStub::PerformWork' and (e['pid'], e['tid']) == gpu]
    assert tasks and cache and work
    rows = []
    for identity, entries in sorted(groups.items()):
        entries.sort(key=lambda pair: pair[0]['ts'])
        kinds = [d['kind'] for _, d in entries]
        assert kinds[:2] == ['create-start', 'create-end'] and kinds[-1] == 'delete'
        assert kinds.count('create-start') == kinds.count('create-end') == kinds.count('delete') == 1
        assert entries[1][1]['created'] is True
        assert len({d['phase'] for _, d in entries}) == 1
        polls = [(e, d) for e, d in entries if d['kind'] == 'poll']
        assert polls and len(polls) == len(entries) - 3
        assert all(d['value'] == 37147 for _, d in polls[:-1])
        assert polls[-1][1]['value'] in (37146, 37148)
        assert all(d['flags'] == d['timeout'] == 0 and d['callMs'] >= 0 for _, d in polls)
        lo, hi = entries[1][0]['ts'], polls[-1][0]['ts']
        assert entries[0][0]['ts'] <= lo <= hi <= entries[-1][0]['ts']
        def clipped(events):
            return [(max(lo, e['ts']), min(hi, e['ts'] + e['dur'])) for e in events
                    if e['ts'] < hi and e['ts'] + e['dur'] > lo]
        updates = [e for e in cache if lo <= e['ts'] <= hi]
        checkpoints = [lo] + [e['ts'] for e in updates] + [hi]
        rows.append(dict(id=identity, phase=entries[0][1]['phase'], elapsedMs=(hi-lo)/1000,
                         polls=len(polls), cacheTasks=len(updates),
                         maxCacheTaskGapMs=max(b-a for a, b in zip(checkpoints, checkpoints[1:]))/1000,
                         rendererTaskUnionMs=union(clipped(tasks)),
                         cacheTaskUnionMs=union(clipped(cache)),
                         gpuServiceWorkCalls=len(clipped(work)), gpuServiceWorkUnionMs=union(clipped(work))))
    early = [r for r in rows if not r['phase'].endswith(':final')]
    final = [r for r in rows if r['phase'].endswith(':final')]
    assert len(early) == 10 and len(final) == 15
    fields = ['elapsedMs', 'polls', 'cacheTasks', 'maxCacheTaskGapMs',
              'rendererTaskUnionMs', 'cacheTaskUnionMs', 'gpuServiceWorkCalls', 'gpuServiceWorkUnionMs']
    stats = {name: {field: dict(median=statistics.median(r[field] for r in rows),
                              minimum=min(r[field] for r in rows), maximum=max(r[field] for r in rows))
                    for field in fields} for name, rows in [('early', early), ('final', final)]}
    return dict(events=len(es), marks=len(marks), renderer=dict(pid=renderer[0], tid=renderer[1]),
                gpu=dict(pid=gpu[0], tid=gpu[1]), mappingSpreadUs=max(offsets)-min(offsets),
                fences=rows, stats=stats,
                attribution='App fences are exactly mapped to renderer marks. GPU service tasks have no shared app-fence ID or HasCompleted result; task activity cannot prove an exact driver completion timestamp.')


path = pathlib.Path(sys.argv[1]).resolve()
raw = read(path)
trace_path, seal_path = path.parent / 'trace.json', path.parent / 'trace-seal.json'
trace, seal = read(trace_path), read(seal_path)
result = analyze(raw, trace, seal)
negative = []
for name, mutate in [
    ('missing-raw-marker', lambda r, t, s: r['marks'].pop()),
    ('duplicate-raw-marker', lambda r, t, s: r['marks'].append(copy.deepcopy(r['marks'][0]))),
    ('clock-mismatch', lambda r, t, s: r['marks'][2].__setitem__('time', 0)),
    ('foreign-fence-id', lambda r, t, s: r['marks'][2]['detail'].__setitem__('id', 999)),
    ('trace-loss', lambda r, t, s: s.__setitem__('dataLossOccurred', True)),
    ('capacity-overflow', lambda r, t, s: s.__setitem__('overflow', True)),
    ('resource-leak', lambda r, t, s: r.__setitem__('ownedAfterClose', 1)),
]:
    a, b, c = copy.deepcopy(raw), copy.deepcopy(trace), copy.deepcopy(seal)
    mutate(a, b, c)
    try:
        analyze(a, b, c)
    except (AssertionError, KeyError):
        negative.append(name)
    else:
        raise AssertionError(name)
record = dict(identity='n08-early-fence-service-analysis/1', status='MARKS_AND_TASK_COVERAGE_VALIDATED',
              qualification='NOT_RUN', **result, negativeControls=negative,
              limitations=['Diagnostic early fences are additional to production and not input latency.',
                           'Nested task walls are unioned per thread; renderer and GPU service walls are not added.',
                           'Service polling plus browser cache updates bounds scheduling explanations but does not expose hardware GPU completion.',
                           'Thread CPU durations are not used; no wall-minus-CPU subtraction.'],
              hashes={str(p): sha(p) for p in [path, trace_path, seal_path, pathlib.Path(__file__).resolve()]})
out = path.parent / 'service-analysis.json'
with out.open('x', encoding='utf8') as f:
    json.dump(record, f, indent=2)
print(json.dumps(dict(result=str(out), stats=result['stats'], negativeControls=negative)))
