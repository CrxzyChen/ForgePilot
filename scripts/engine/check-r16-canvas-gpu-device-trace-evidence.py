"""Audit real device query events without relabeling them whole-frame timings."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-CANVAS-GPU-DEVICE-TRACE-EVIDENCE.json'


def decode(trace, expected):
    assert isinstance(trace['traceEvents'], list)
    rows = [e for e in trace['traceEvents'] if 'disabled-by-default-gpu.device' in e.get('cat', '').split(',')]
    assert len(rows) == expected and expected > 0
    active, intervals, points = {}, [], []
    for index, event in enumerate(rows):
        assert type(event['pid']) is int and event['pid'] > 0
        assert type(event['tid']) is int and event['tid'] > 0
        assert type(event['ts']) is int and event['ts'] > 0
        assert event['name'] and type(event['name']) is str
        phase = event['ph']
        assert phase in ('X', 'b', 'e', 'n')
        if phase != 'e':
            assert event['args']['channel'] == 'TraceCHROMIUM'
            assert event['args']['gl_category'] == 'gpu_toplevel'
        key = (event['pid'], event['tid'], event['name'], json.dumps(event.get('id2'), sort_keys=True))
        if phase == 'b':
            assert event.get('id2') and key not in active
            active[key] = (index, event)
        elif phase == 'e':
            assert event.get('id2') and key in active
            before_index, before = active.pop(key)
            assert before_index < index and event['ts'] >= before['ts']
            intervals.append(dict(pid=event['pid'], tid=event['tid'], name=event['name'],
                beginIndex=before_index, endIndex=index, startUs=before['ts'], endUs=event['ts'],
                exportedDurationUs=event['ts'] - before['ts'], encoding='ASYNC_PAIR'))
        elif phase == 'X':
            assert type(event['dur']) is int and event['dur'] >= 0
            intervals.append(dict(pid=event['pid'], tid=event['tid'], name=event['name'],
                beginIndex=index, endIndex=index, startUs=event['ts'], endUs=event['ts'] + event['dur'],
                exportedDurationUs=event['dur'], encoding='COMPLETE'))
        else:
            points.append(dict(index=index, pid=event['pid'], tid=event['tid'], name=event['name'], atUs=event['ts'],
                durationUs=None, scope='Exported point; no zero-duration GPU main-pass measurement inferred.'))
    assert not active
    assert len(intervals) * 2 - sum(r['encoding']=='COMPLETE' for r in intervals) + len(points) == len(rows)
    return dict(deviceEvents=len(rows), completeIntervals=intervals, points=points,
        completeGpuFramesQualified=0, gpuMainPassP95Ms=None,
        durationScope='Raw exported native GL query intervals. Chromium TraceDevice subtracts1us from a positive end; no corrected duration, frame identity, main-pass scope or total-GPU bound inferred.')


def main():
    def read(path): return json.loads((ROOT / path).read_text(encoding='utf8'))
    policy = read(CONFIG); hashes, cache = {}, {}
    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        if path not in cache:
            with path.open('rb') as stream: cache[path]=hashlib.file_digest(stream,'sha256').hexdigest()
        assert expected is None or cache[path]==expected,str(path)
        hashes[str(path)]=cache[path]
    for path, expected in policy['inputs'].items(): bind(path, expected)
    bind(CONFIG)
    report=read(policy['parent'])
    assert report['status']=='PASS_SCOPED_CAPABILITY_COLLECTION'
    assert [c['status'] for c in report['cases']]==['PASS','PASS']
    assert not report['failures'] and not report['skips'] and not report['changedInputs']
    assert not report['formalAdmission'] and report['completeGpuFramesQualified']==0
    for field in ('hashes','artifactHashes'):
        for path, expected in report[field].items():bind(path,expected)
    raw_root=(ROOT/policy['raw']).resolve();raw=read(raw_root/'result.json')
    assert raw['status']=='PASS' and not raw['errors'] and len(raw['actions'])==20
    assert raw['retiredAudio']==dict(starts=32,stops=32,decodes=4,contexts=[],liveCursors=0)
    assert raw['p95UpperBoundMs']<=100 and raw['dpi']==1.5
    trace=read(raw_root/'gpu-device-trace.json');observation=decode(trace,policy['deviceEvents'])
    inventory=read(raw_root/'timestamp-inventory.json');assert inventory['deviceEvents']==observation['deviceEvents']
    assert inventory['totalEvents']==len(trace['traceEvents'])
    gpu_pids={e['pid'] for e in trace['traceEvents'] if e.get('ph')=='M' and e.get('name')=='process_name' and e.get('args',{}).get('name')=='GPU Process'}
    assert len(gpu_pids)==1 and {r['pid'] for r in observation['completeIntervals']+observation['points']}==gpu_pids
    pid=next(iter(gpu_pids));live=next(p for p in raw['liveTree']['processes'] if p['pid']==pid)
    after=next(p for p in raw['closedTree']['processes'] if p['pid']==pid)
    assert live['status']==after['status']=='MEASURED' and live['birthFileTime100ns']==after['birthFileTime100ns']
    assert live['parent']==after['parent']==raw['liveTree']['rootPid']==raw['closedTree']['rootPid']
    assert raw['liveTree']['rootBirth']==raw['closedTree']['rootBirth']
    control_source=next(e for e in trace['traceEvents'] if e.get('cat')=='disabled-by-default-gpu.device' and e.get('ph')=='b')
    index=trace['traceEvents'].index(control_source)
    controls=[]
    for name, mutate in [
        ('missing-device-event',lambda t:t['traceEvents'].pop(index)),
        ('service-category-is-not-device-query',lambda t:t['traceEvents'][index].update(cat='disabled-by-default-gpu.service')),
        ('unknown-event-phase',lambda t:t['traceEvents'][index].update(ph='?')),
        ('bool-is-not-timestamp',lambda t:t['traceEvents'][index].update(ts=True)),
        ('negative-timestamp',lambda t:t['traceEvents'][index].update(ts=-1)),
        ('string-is-not-timestamp',lambda t:t['traceEvents'][index].update(ts='1')),
        ('wrong-query-channel',lambda t:t['traceEvents'][index]['args'].update(channel='CPU_ONLY')),
        ('wrong-query-scope',lambda t:t['traceEvents'][index]['args'].update(gl_category='wall_clock')),
        ('missing-track-identity',lambda t:t['traceEvents'][index].pop('id2')),
        ('mismatched-query-track',lambda t:t['traceEvents'][index].update(id2={'local':'forged'})),
        ('end-without-begin',lambda t:t['traceEvents'][index].update(ph='e')),
    ]:
        changed=copy.deepcopy(trace);mutate(changed)
        try:decode(changed,policy['deviceEvents'])
        except AssertionError:controls.append(dict(id=name,status='PASS'))
        else:raise AssertionError(name)
    base=ROOT/'artifacts/engine-functional/r16-canvas-gpu-device-trace';out=Path(tempfile.mkdtemp(prefix='audit-',dir=base))
    interval_path=out/'device-intervals.json';interval_path.write_text(json.dumps(observation,indent=2)+'\n',encoding='utf8')
    result=dict(identity=policy['identity'],status='PASS_SCOPED_DEVICE_QUERY_EVIDENCE',
        cases=[dict(id='exact-current-build-and-original-input-audio-retirement',status='PASS'),
            dict(id='complete-real-device-query-pairs-and-point-inventory',status='PASS'),
            dict(id='sampled-PID-birth-and-GPU-process-role-binding',status='PASS'),
            dict(id='eleven-corrupted-device-query-evidence-rejections',status='PASS')],
        failures=[],skips=[],changedInputs=[],hashes=hashes,
        artifactHashes={str(interval_path):hashlib.sha256(interval_path.read_bytes()).hexdigest()},
        controls=controls,deviceEvents=observation['deviceEvents'],completeDeviceIntervals=len(observation['completeIntervals']),
        devicePoints=len(observation['points']),GPUProcess=dict(pid=pid,birth=live['birthFileTime100ns'],
            sampledParentBirth=raw['liveTree']['rootBirth'],continuousBirthQualification=False),
        originalInputActions=20,inputP95Ms=raw['p95UpperBoundMs'],actualAudioPairs=32,
        mainPassOrFrameAssociation='NOT_ESTABLISHED',completeGpuFramesQualified=0,gpuMainPassP95Ms=None,
        qualification='NOT_RUN',formalAdmission=False,priorOverflowFailurePreserved=True,
        sourceReview=policy['sourceReview'],upstreamBinaryBuildAttestation=False,scope=policy['scope'])
    path=out/'result.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=result['status'],path=str(path),deviceEvents=result['deviceEvents'],
        completeIntervals=result['completeDeviceIntervals'],points=result['devicePoints'],controls=len(controls))),flush=True)


if __name__=='__main__':main()
