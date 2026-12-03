"""Validate passive private-port boundaries without weakening ordinary input checks."""
import copy, hashlib, json, math, pathlib, statistics, sys
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))

def sha(p):
    with open(p, 'rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()

def stats(values):
    a = sorted(values)
    return dict(samples=len(a), p50=statistics.median(a), p95=a[math.ceil(len(a)*.95)-1], maximum=a[-1], total=sum(a)) if a else dict(samples=0)

names = ['expand', 'order', 'apply', 'own', 'bookkeeping', 'layout', 'publish', 'ack']

def validate(raw):
    assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
    trace = raw['presentationInputTrace']; data = trace['receiverPhases']; rows = data['rows']
    assert trace['version'] == 'n08-presentation-fence-timeline/2' and trace['overflow'] == 0 and len(trace['rows']) <= 16384
    assert data['version'] == 'n08-publication-receiver-phases/1' and data['capacity'] == 4096
    assert not data['incomplete'] and data['errors'] == data['overflow'] == 0 and 0 < len(rows) <= 4096
    for i, row in enumerate(rows):
        times = row['times']
        assert len(times) == 9 and all(math.isfinite(t) and t > 0 for t in times)
        assert all(a <= b for a,b in zip(times,times[1:]))
        assert isinstance(row['serial'], int) and row['serial'] > 0
        assert isinstance(row['tick'], int) and raw['warmup']['tick'] <= row['tick'] <= raw['finalRuntime']['tick']
        if i:
            prior = rows[i-1]
            assert prior['serial']+1 == row['serial'] and prior['tick'] <= row['tick'] and prior['times'][-1] <= times[0]
        assert abs(sum(times[i+1]-times[i] for i in range(8))-(times[-1]-times[0])) < 1e-7
    inputs = [r for r in trace['rows'] if r[0] == 9]
    assert [r[4] for r in inputs] == list(range(1,121))
    paired = []
    for r in inputs:
        matches = [row for row in rows if row['tick'] == r[3] and row['times'][6] <= r[1] <= row['times'][7]]
        assert len(matches) == 1, ('input store boundary', r[4], len(matches))
        paired.append(dict(inputSequence=r[4], tick=r[3], serial=matches[0]['serial']))
    changed = [row for i,row in enumerate(rows) if i and row['tick'] > rows[i-1]['tick']]
    same = [row for i,row in enumerate(rows) if i and row['tick'] == rows[i-1]['tick']]
    def summarize(group):
        return dict(totalMs=stats(r['times'][-1]-r['times'][0] for r in group), phases={name:stats(r['times'][i+1]-r['times'][i] for r in group) for i,name in enumerate(names)})
    return dict(rows=len(rows), serialRange=[rows[0]['serial'],rows[-1]['serial']], firstBoundary=rows[0], all=summarize(rows), changedTick=summarize(changed), sameTick=summarize(same), pairedInputs=paired)

path = pathlib.Path(sys.argv[1]).resolve(); raw = read(path); result = validate(raw); negative=[]
data = lambda r:r['presentationInputTrace']['receiverPhases']
for name, mutate in [
    ('overflow',lambda r:data(r).__setitem__('overflow',1)),
    ('error',lambda r:data(r).__setitem__('errors',1)),
    ('incomplete',lambda r:data(r).__setitem__('incomplete',True)),
    ('missing-boundary',lambda r:data(r)['rows'][0]['times'].pop()),
    ('reversed-boundary',lambda r:data(r)['rows'][0]['times'].__setitem__(1,0)),
    ('nonfinite-boundary',lambda r:data(r)['rows'][0]['times'].__setitem__(1,float('nan'))),
    ('serial-gap',lambda r:data(r)['rows'][1].__setitem__('serial',999999)),
    ('wrong-tick',lambda r:data(r)['rows'][0].__setitem__('tick',-1)),
    ('missing-input',lambda r:r['presentationInputTrace']['rows'].remove(next(x for x in r['presentationInputTrace']['rows'] if x[0]==9))),
    ('wrong-input-time',lambda r:next(x for x in r['presentationInputTrace']['rows'] if x[0]==9).__setitem__(1,0)),
]:
    bad=copy.deepcopy(raw); mutate(bad)
    try: validate(bad)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
hashes={}
for p in [path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-PUBLICATION-RECEIVER-PHASES.json').resolve()]: hashes[str(p)]=sha(p)
for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
    p=path.parent/(name+'.json');a=read(p);hashes[str(p)]=sha(p)
    for file,h in a['hashes'].items(): assert sha(file)==h;hashes[file]=h
record=dict(identity='n08-publication-receiver-analysis/1',status='ALL_RECEIVER_ROWS_AND_INPUT_STORE_BOUNDARIES_VALIDATED',qualification='NOT_RUN',negativeControls=negative,**result,
            limitations=['Same-renderer quantized wall time only; zero duration is below clock resolution, not no work. Trace calls themselves add overhead.',
                         'Synchronous subscription listeners are included in publish; deferred React work is not. Adjacent phase totals add; percentile summaries do not.',
                         'Envelope checks precede measurement. Initial serial/tick is an explicit boundary. Every120 committed-input store event pairs to exactly one receiver publish interval.',
                         'One diagnostic input P95 below100ms does not establish repeatable ordinary performance or fullframe acceptance. Prior failures remain.'],hashes=hashes)
out=path.parent/'publication-receiver-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2)
print(json.dumps({k:record[k] for k in ['status','rows','serialRange','all','changedTick','sameTick','negativeControls']}))
