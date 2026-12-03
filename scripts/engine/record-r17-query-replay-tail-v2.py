"""Independent complete-wire, source, native-session and nearest-rank tail audit."""
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile


def read(p): return json.loads(Path(p).read_text(encoding='utf-8'))


hashes = {}
def bind(p, expected=None):
    key = str(Path(p).resolve())
    if key not in hashes:
        h = hashlib.sha256()
        with open(key, 'rb') as f:
            while block := f.read(1024*1024): h.update(block)
        hashes[key] = h.hexdigest()
    if expected is not None: assert hashes[key] == expected, p
    return hashes[key]


def grouping(samples, phase, category):
    rows = [s for s in samples if (s['phase'], s['category']) == (phase, category)]
    count = 8 if phase == 'warm' else 100
    assert len(rows) == count
    assert [s['index'] for s in rows] == list(range(count))
    assert all(s['wireStatus'] == 'PASS' for s in rows)
    values = sorted(s['ms'] for s in rows)
    assert all(math.isfinite(v) and v >= 0 for v in values)
    return dict(n=count, p50=values[math.ceil(count*.5)-1], p95=values[math.ceil(count*.95)-1],
                max=values[-1], exceedances=sum(v > 1000 for v in values))


def validate_replay(value, expected):
    assert (value['status'], value['passed'], value['comparison'], value['tick']) == ('completed', True, 'CHECKED', 24)
    assert value['fullHistoryRetained'] == 0
    assert len(value['hashes']) == 24
    assert [r['tick'] for r in value['hashes']] == list(range(1,25))
    assert [r['sha256'] for r in value['hashes']] == expected
    assert all(r['matched'] is True and r['expected'] == r['sha256'] for r in value['hashes'])
    assert value['sessionId']


matrix_path = Path(sys.argv[1]); matrix = read(matrix_path); bind(matrix_path)
assert matrix['status'] == 'RECORDED' and len(matrix['cells']) == 18
for p,h in matrix['bindings'].items(): bind(p,h)
profile_path = 'docs/testing/R17-QUERY-REPLAY-TAIL-v2.json'; profile = read(profile_path)
assert profile['warmOperations'] == 8 and profile['measuredOperations'] == 100 and profile['hotP95TargetMs'] == 1000
expected_order = [(rep, mode, preset) for rep in [1,2,3] for mode in profile['entries'] for preset in profile['presets']]
assert [(c['repetition'],c['mode'],c['preset']) for c in matrix['cells']] == expected_order
groups, cold, session_ids, descriptors, observers, product_launches, hardware_ids = [], [], set(), {}, [], [], set()
wire_count = 0
example_samples = example_replay = example_expected = None
source_identities = []
for cell in matrix['cells']:
    assert cell['status'] == 'PASS' and cell['exitCode'] == 0
    bind(cell['gate'], cell['gateSha256']); gate = read(cell['gate'])
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['cases'][0]['id'] == f"{cell['mode']}/{cell['preset']}/repetition-{cell['repetition']}"
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    for p,h in {**gate['hashes'], **gate['artifactHashes']}.items(): bind(p,h)
    root = Path(cell['raw'])
    pre = read(root/'preactor.json'); raw = read(root/'samples.json'); samples = raw['samples']
    assert pre['actorsStarted'] == 0 and pre['observerPid'] == cell['observerPid']
    assert (pre['mode'],pre['preset'],pre['repetition']) == (cell['mode'],cell['preset'],cell['repetition'])
    observers.append(dict(pid=cell['observerPid'], startUnix=cell['startUnix'], endUnix=cell['endUnix'], root=pre['root']))
    hardware_ids.add(pre['hardware']['id'])
    source_identities.append({p:h for p,h in pre['hashes'].items() if not str(Path(p).resolve()).startswith(str(Path(pre['root']).resolve()))})
    for p,h in pre['hashes'].items(): bind(p,h)
    for p,h in pre['before'].items(): bind(Path(pre['root'])/p,h)
    launch = read(root/'wire.jsonl-launch.json')
    assert launch['mode'] == cell['mode'] and launch['timeoutMs'] == profile['observerRequestTimeoutMs']
    assert Path(launch['launch']['cwd']).resolve() == Path(pre['root']).resolve()
    product_launches.append(dict(mode=cell['mode'], preset=cell['preset'], repetition=cell['repetition'], pid=launch['pid']))
    lines = (root/'wire.jsonl').read_text(encoding='utf-8').splitlines(keepends=True)
    assert len(samples) == len(lines) == 325
    order = [('cold','runtime.sdk.describe',0)] + [(phase,category,i) for phase,count in [('warm',8),('measured',100)] for i in range(count) for category in profile['categories']]
    assert [(s['phase'],s['category'],s['index']) for s in samples] == order
    assert [s['requestId'] for s in samples] == list(range(1,326))
    cell_sessions = set()
    for sample,line in zip(samples,lines):
        reply = json.loads(line); assert reply['id'] == sample['requestId'] and not reply.get('error')
        assert not reply['result'].get('isError') and sample['wireStatus'] == 'PASS'
        assert len(line.encode('utf-8')) == sample['bytes']
        assert math.isclose(sample['ms'],sample['receivedAt']-sample['startedAt'],abs_tol=1e-6)
        assert sample['launchMs'] >= sample['ms'] >= 0
        value = reply['result']['structuredContent']
        marker = '"structuredContent":'; position = line.index(marker)+len(marker)
        decoded,end = json.JSONDecoder().raw_decode(line[position:])
        assert decoded == value
        assert hashlib.sha256(line[position:position+end].encode('utf-8')).hexdigest() == sample['valueSha256']
        wire_count += 1
        if sample['category'] == 'replay.run':
            validate_replay(value,pre['expected'])
            assert value['sessionId'] not in session_ids
            session_ids.add(value['sessionId']); cell_sessions.add(value['sessionId'])
            report_path = Path(pre['root']) / '.aigame/local/native-replays' / (value['reportId'].removeprefix('native-replay:')+'.json')
            bind(report_path, value['reportId'].removeprefix('native-replay:'))
            stored = read(report_path)
            assert all(value[k] == v for k,v in stored.items())
            if example_replay is None: example_replay,example_expected=copy.deepcopy(value),pre['expected']
        else:
            key = (cell['preset'],sample['category'])
            assert descriptors.setdefault(key,value) == value
            if sample['category'] == 'runtime.sdk.describe':
                assert (value['sdkVersion'],value['state'],value['qualification']) == ('game-sdk/2','selection-checked','NOT_EVALUATED')
            else:
                assert set(pre['selectedTypes']) <= {t['type'] for t in value}
        if sample['phase'] == 'cold': cold.append(dict(mode=cell['mode'],preset=cell['preset'],repetition=cell['repetition'],requestMs=sample['ms'],launchMs=sample['launchMs']))
    assert cell_sessions == set(raw['distinctReplaySessions']) and len(cell_sessions) == 108
    for phase in ['warm','measured']:
        for category in profile['categories']:
            measured = grouping(samples,phase,category)
            reported = next(g for g in raw['groups'] if (g['phase'],g['category']) == (phase,category))
            for k,v in measured.items(): assert reported[k] == v,k
            assert reported['timingStatus'] == ('WITHIN_TARGET' if measured['p95'] <= 1000 else 'EXCEEDS_TARGET')
            groups.append(dict(mode=cell['mode'],preset=cell['preset'],repetition=cell['repetition'],phase=phase,category=category,**measured))
    if example_samples is None: example_samples=copy.deepcopy(samples)

assert wire_count == 5850 and len(session_ids) == 1944 and len(cold) == 18
assert len(groups) == 108 and len(hardware_ids) == 1
assert len({o['root'] for o in observers}) == 18
assert len({(o['pid'],o['startUnix']) for o in observers}) == 18
assert all(identity == source_identities[0] for identity in source_identities)
measured_groups = [g for g in groups if g['phase']=='measured']
assert len(measured_groups) == 54
for group in measured_groups:
    reported=next(g for g in matrix['measuredTimingGroups'] if (g['mode'],g['preset'],g['repetition'],g['category']) == (group['mode'],group['preset'],group['repetition'],group['category']))
    for k in ['n','p50','p95','max','exceedances']: assert group[k] == reported[k],k
negative=[]
def reject(name,fn):
    try: fn()
    except AssertionError: negative.append(name)
    else: raise AssertionError('Corrupt evidence accepted: '+name)
for name in ['missing-tail-sample','duplicate-index','hidden-request-failure','nonfinite-time']:
    samples=copy.deepcopy(example_samples)
    chosen=[s for s in samples if s['phase']=='measured' and s['category']=='replay.run']
    if name=='missing-tail-sample': samples.remove(chosen[-1])
    elif name=='duplicate-index': chosen[-1]['index']=0
    elif name=='hidden-request-failure': chosen[-1]['wireStatus']='FAIL'
    else: chosen[-1]['ms']=float('nan')
    reject(name,lambda:grouping(samples,'measured','replay.run'))
for name in ['missing-tick','wrong-hash','uncompared-success','fabricated-pass']:
    value=copy.deepcopy(example_replay)
    if name=='missing-tick':value['hashes'].pop()
    elif name=='wrong-hash':value['hashes'][0]['sha256']='0'*64
    elif name=='uncompared-success':value['comparison']='NOT_RUN'
    else:value['hashes'][0]['matched']=False
    reject(name,lambda:validate_replay(value,example_expected))
# Independent deterministic check of the exact nearest-rank definition; keep high outliers.
values=list(range(1,96))+[1500,1501,1502,1503,1504]
control=[dict(phase='measured',category='replay.run',index=i,ms=v,wireStatus='PASS') for i,v in enumerate(values)]
assert grouping(control,'measured','replay.run') == dict(n=100,p50=50,p95=95,max=1504,exceedances=5)
bind(__file__)
parent=Path('artifacts/engine-functional/r17-query-replay-tail-record-v2');parent.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='record-',dir=parent))
exceeding=[g for g in measured_groups if g['p95']>1000]
record=dict(identity='r17-query-replay-tail-record/2',status='RECORDED',matrix=str(matrix_path),matrixSha256=bind(matrix_path),
            cells=18,completeReplies=5850,measuredRequests=5400,warmRequests=432,coldRequests=18,
            independentReplaySessions=1944,checkedTicks=46656,measuredReplayTicks=43200,warmReplayTicks=3456,
            sourceIdentityStableAcrossCells=True,referenceMachineIds=sorted(hardware_ids),observers=observers,productLaunches=product_launches,
            groups=groups,cold=cold,negativeControls=negative,nearestRankOutlierControl='PASS',
            selectedTailTargets='PASS' if not exceeding else 'FAIL',exceedingGroups=exceeding,
            sampling='COMPLETE_3_BY_100_PER_SELECTED_CATEGORY_PRESET_ENTRY',
            dimensions=dict(functional='PASS_SELECTED_COMPLETE_REPLIES_AND_EXACT_REPLAY',workCapacity='SELECTED_SOURCE_AND_DISTINCT_SESSION_ASSERTIONS_ONLY',
                            performance='SELECTED_TAIL_TARGETS_RECORDED_FULL_QUALIFICATION_INCOMPLETE',diagnostic='Internal stages, observer perturbation and memory calibration remain NOT_RUN'),
            limitations=['Only MCP SDK/component query and independent 24-Tick replay categories',
                         'Human entry, cold-build full sampling, proposal/apply/restore current-epoch applicability and complete round requirements remain separate',
                         'No inferred observer equivalence, process-tree memory, GPU, physical audio/input, installation or runtime-source rebuild qualification'],
            bindings=hashes,qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),cells=18,groups=54,target=record['selectedTailTargets'],negativeControls=len(negative))))
