"""Join bounded native receipts to exact input Ticks, keeping clocks separate."""
import copy,hashlib,importlib.util,json,math,sys
from pathlib import Path
def module(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
worker=module('worker','analyze-worker-input-trace.py');host=worker.host

def analyze(raw,trace,native):
    assert native['version']=='n08-native-roundtrip/1'
    assert native['native']['bytes']<=65536
    owners=[p for p in raw['runningProcesses']['nativeIdentities'] if '--trace-compound-cost' in p['args']]
    assert len(owners)==1 and native['native']['pid']==owners[0]['pid']
    gc=native['gc'];assert gc['clock']=='worker-performance' and gc['overflow']==0 and len(gc['rows'])<=4096
    assert all(math.isfinite(t) and math.isfinite(d) and d>=0 for t,d in gc['rows'])
    records=[json.loads(line) for line in native['native']['text'].splitlines() if line.strip()]
    assert len(records)==128 and all(r['version']=='native-compound-cost-trace/1' for r in records)
    compound=[r for r in records if r['phase']=='compound'];frames=[r for r in records if r['phase']=='frame']
    assert len(compound)==len(frames)==64 and len(set(r['tick'] for r in compound))==64
    pairs={}
    for c in compound:
        f=host.unique([f for f in frames if f['tick']==c['tick'] and f['sequence']==c['sequence']])
        assert c['committed_ticks']>0 and not c['presentation_failed'] and not c['gameplay_failed'] and f['cost']['response_ok']
        assert all(math.isfinite(c[k]) and c[k]>=0 for k in ['handler_wall_ms','advance_pose_wall_ms','step_wall_ms','encode_wall_ms'])
        assert all(math.isfinite(f['cost'][k]) and f['cost'][k]>=0 for k in ['frame_prepare_wall_ms','pipe_flush_wall_ms','frame_release_wall_ms'])
        pairs[c['tick']]=dict(tick=c['tick'],sequence=c['sequence'],stepMs=c['step_wall_ms'],advanceAndPoseMs=c['advance_pose_wall_ms'],poseAndAdvanceResidualMs=c['advance_pose_wall_ms']-c['step_wall_ms'],poseEncodeMs=c['encode_wall_ms'],handlerMs=c['handler_wall_ms'],framePrepareMs=f['cost']['frame_prepare_wall_ms'],pipeFlushMs=f['cost']['pipe_flush_wall_ms'],releaseMs=f['cost']['frame_release_wall_ms'],bytes=f['cost']['stdout_bytes'])
    stripped=copy.deepcopy(trace)
    for e in stripped['rows']:
        if e.get('worker'):e['worker']['stages']=[s for s in e['worker']['stages'] if s[0] not in ['dispatch','chunk']]
    base=worker.analyze(raw,stripped);rows=[]
    for b in base:
        e=host.unique([e for e in trace['rows'] if e.get('worker') and e['worker']['id']==b['request'] and e['worker']['tick']==b['tick']]);stages=e['worker']['stages']
        assert all(a[1]<=z[1] for a,z in zip(stages,stages[1:]))
        dispatch=host.unique([s for s in stages if s[0]=='dispatch'])[1];chunks=[s[1] for s in stages if s[0]=='chunk'];assert chunks
        assert [s[0] for s in stages]==worker.NAMES[:4]+['dispatch']+['chunk']*len(chunks)+worker.NAMES[4:]
        times=dict((k,t) for k,t in stages if k!='chunk');assert times['serializeEnd']<=dispatch<=chunks[0]<=chunks[-1]<=times['utf8Begin']
        split=dict(serializeEndToDispatch=dispatch-times['serializeEnd'],dispatchToFirstChunk=chunks[0]-dispatch,firstToLastChunk=chunks[-1]-chunks[0],lastChunkToUtf8=times['utf8Begin']-chunks[-1])
        assert abs(sum(split.values())-b['phasesMs']['nativeRequestUntilCompleteFrame'])<1e-7
        intervals=[]
        for start,duration in gc['rows']:
            a=max(start,times['received']);z=min(start+duration,times['beforePost'])
            if z>a:intervals.append((a,z))
        merged=[]
        for a,z in sorted(intervals):
            if merged and a<=merged[-1][1]:merged[-1][1]=max(merged[-1][1],z)
            else:merged.append([a,z])
        rows.append(dict(**b,transportMs=split,chunkCount=len(chunks),gcOverlapMs=sum(z-a for a,z in merged),native=pairs.get(e['tick'])))
    matched=[r for r in rows if r['native']];assert matched
    return rows,list(pairs.values())

if __name__=='__main__':
    p=Path(sys.argv[1]).resolve();raw=json.loads(p.read_text(encoding='utf-8'));tp=p.parent/'host-input-trace.json';np=p.parent/'native-roundtrip.json';trace=json.loads(tp.read_text(encoding='utf-8'));native=json.loads(np.read_text(encoding='utf-8'))
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    rows,pairs=analyze(raw,trace,native);controls=[]
    def reject(name,fn):
        t=copy.deepcopy(trace);n=copy.deepcopy(native);fn(t,n)
        try:analyze(raw,t,n)
        except (AssertionError,IndexError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
    reject('wrong-native-pid',lambda t,n:n['native'].update(pid=-1))
    reject('gc-overflow',lambda t,n:n['gc'].update(overflow=1))
    reject('invalid-gc-duration',lambda t,n:n['gc']['rows'].append([0,-1]))
    reject('missing-native-frame',lambda t,n:n['native'].update(text='\n'.join(n['native']['text'].splitlines()[:-1])))
    def corrupt_pair(t,n):
        r=[json.loads(x) for x in n['native']['text'].splitlines()];next(x for x in r if x['phase']=='frame')['sequence']=-1;n['native']['text']='\n'.join(json.dumps(x) for x in r)
    reject('wrong-native-sequence',corrupt_pair)
    def missing_dispatch(t,n):
        w=next(e['worker'] for e in t['rows'] if e.get('worker'));w['stages']=[s for s in w['stages'] if s[0]!='dispatch']
    reject('missing-dispatch',missing_dispatch)
    matched=[r for r in rows if r['native']]
    metrics=['stepMs','advanceAndPoseMs','poseAndAdvanceResidualMs','poseEncodeMs','handlerMs','framePrepareMs','pipeFlushMs','releaseMs','bytes']
    r=dict(identity='n08-native-roundtrip-analysis/1',status='PASS',qualification='NOT_RUN',raw=str(p),inputs=120,nativeSamples=64,matchedInputs=len(matched),unmatchedInputs=120-len(matched),nativeTickRange=[min(x['tick'] for x in pairs),max(x['tick'] for x in pairs)],workerPhasesMs={k:host.stats([x['phasesMs'][k] for x in rows]) for k in worker.LABELS},transportMs={k:host.stats([x['transportMs'][k] for x in rows]) for k in rows[0]['transportMs']},workerGcOverlapMs=host.stats([x['gcOverlapMs'] for x in rows]),native64={k:host.stats([x[k] for x in pairs]) for k in metrics},matchedNative={k:host.stats([x['native'][k] for x in matched]) for k in metrics},rows=rows,nativeRows=pairs,negativeControls=controls,limits=['Native64/120worker/matched subset are distinct cohorts','Worker GC overlap is not additive CPU cost','Dispatch-to-firstchunk still includes OS scheduling, transport, native execution and Worker dispatch','Native wall durations are not CPU thread time','No crossclock absolute timestamp subtraction; signed native nested residual retained','No production optimization or fullqualification claimed'],hashes={str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in [p,tp,np,Path(__file__).resolve(),Path(worker.__file__),Path(host.__file__)]})
    out=p.parent/'native-roundtrip-analysis.json';out.write_text(json.dumps(r,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in r.items() if k not in ['rows','nativeRows','hashes']}))
