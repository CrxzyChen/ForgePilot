"""Bind each cache-permitted poll to its enclosing existing application callback."""
import copy, hashlib, json, math, pathlib, sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
p=pathlib.Path(sys.argv[1]).resolve();raw=read(p);a_path=p.parent/'fence-callback-analysis.json';analysis=read(a_path)
assert analysis['status']=='NATIVE_CACHE_TASKS_AND_POLL_INTERVALS_VALIDATED'
for f,h in analysis['hashes'].items():assert sha(f)==h
def calculate(r,a):
    rows=r['presentationInputTrace']['rows'];active=None;callbacks=[]
    for i,row in enumerate(rows):
        k=row[0]
        if k in [5,7]:
            assert active is None
            kind='raf'
            if k==7:
                starts=[x for x in rows[:i] if x[0]==19]
                if not starts:
                    assert not callbacks
                    active=dict(start=i,kind='boundary',event=k);continue
                start=starts[-1]
                queued=[x for x in rows[:i] if x[0]==18 and x[2]==start[2]];assert len(queued)==1
                assert queued[0][3] in [0,4];kind='task'+str(queued[0][3])
            active=dict(start=i,kind=kind,event=k)
        elif k in [6,8]:
            if active is None:continue  # Trace can start inside an existing callback.
            assert active['event']==k-1
            callbacks.append(dict(**active,end=i));active=None
    groups={k:[] for k in ['raf','task0','task4','unmatched','boundary']}
    for segment in a['segments']:
        matches=[i for i,x in enumerate(rows) if x[0]==2 and x[2]==segment['fence'] and abs(x[1]*1000+a['clock']['offsetUs']-segment['observedPollAt'])<.01]
        assert len(matches)==1
        at=matches[0];row=rows[at];assert row[3]==segment['status']
        owners=[c for c in callbacks if c['start']<at<c['end']];assert len(owners)<=1
        kind=owners[0]['kind'] if owners else 'unmatched'
        groups[kind].append(dict(**segment,rowIndex=at))
    return {k:dict(polls=len(v),ready=sum(x['status'] in [37146,37148] for x in v),permissionToPollTotalMs=sum(x['permissionToPollMs'] for x in v),rows=v) for k,v in groups.items()}
groups=calculate(raw,analysis);negative=[]
for name,mutate in [('foreign-fence',lambda r,a:a['segments'][0].__setitem__('fence',-1)),('wrong-poll-time',lambda r,a:a['segments'][0].__setitem__('observedPollAt',0)),('wrong-poll-status',lambda r,a:a['segments'][0].__setitem__('status',-1)),('wrong-requested-delay',lambda r,a:next(x for x in r['presentationInputTrace']['rows'] if x[0]==18).__setitem__(3,99))]:
    r,a=copy.deepcopy(raw),copy.deepcopy(analysis);mutate(r,a)
    try:calculate(r,a)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
record=dict(identity='n08-fence-poll-callbacks/1',status='ENCLOSING_CALLBACKS_VALIDATED',qualification='NOT_RUN',groups=groups,negativeControls=negative,
    limitations=['Native cache permission does not mean GPU readiness. The low first-task success rate is a hypothesis for an experiment, not proof that delaying callbacks helps.',
        'Only42complete fence lifetimes in the first8input trace; rates are not full-run performance qualification.'],
    hashes={str(f):sha(f) for f in [p,a_path,pathlib.Path(__file__).resolve()]})
out=p.parent/'fence-poll-callbacks.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:{f:v for f,v in row.items() if f!='rows'} for k,row in groups.items()}))
