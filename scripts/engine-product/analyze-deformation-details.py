"""Conserve the complete deformation phase using exact nested event identities."""
from pathlib import Path
import json,hashlib,sys,math,statistics,collections,copy
path=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(path)
assert raw['preparationWork']==read(path.parent/'preparation-work.json')
def stats(values):
    values=sorted(values)
    return dict(samples=len(values),mean=statistics.mean(values),p95=values[math.ceil(.95*len(values))-1],maximum=values[-1])
def analyze(raw):
    assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert raw['retirement']==dict(checked=13,alive=[])and len(raw['negativeControls'])==12
    assert raw['measurement']['drawCallbacks']==4200 and raw['preparationStart']['frames']>=600
    trace=raw['preparationWork']
    assert trace['status']=='CAPTURED'and trace['frames']==256 and trace['overflow']==0
    rows=trace['rows']
    assert len(rows)<=16384 and all(math.isfinite(x[1])for x in rows)
    assert all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    events=collections.defaultdict(list)
    for i,row in enumerate(rows):events[row[2]].append((i,row))
    owners=[]
    for identity,items in events.items():
        for kind in ['raf','task']:
            first=[x for x in items if x[1][0]==kind+'-start'];last=[x for x in items if x[1][0]==kind+'-end']
            if not first and not last:continue
            assert len(first)==len(last)==1 and first[0][0]<last[0][0]
            owners.append((first[0][0],last[0][0],identity,kind))
    samples=[]
    for fi,fence in enumerate(rows):
        if fence[0]!='fence-submit'or fence[3]!=0:continue
        own=[o for o in owners if o[0]<fi<o[1]];assert len(own)==1
        left,right,owner,kind=own[0]
        def one(name):
            matches=[(i,x)for i,x in enumerate(rows)if left<i<fi and x[0]==name]
            assert len(matches)==1,(owner,name,len(matches))
            return matches[0]
        names=['pool-setup','arena-start','arena-admitted','arena-storage-ready','dispatch-start','dispatch-admitted',
               'dispatch-activity-checked','dispatch-state-saved','dispatch-state-prepared','dispatch-groups-done',
               'dispatch-restored','arena-dispatched','arena-restored','pool-deformation']
        selected=[one(n)for n in names]
        assert [i for i,x in selected]==sorted(i for i,x in selected)
        e={x[0]:x for i,x in selected}
        assert len({e[n][2]for n in names if n.startswith('arena-')})==1
        assert len({e[n][2]for n in names if n.startswith('dispatch-')})==1
        assert e['pool-setup'][2]==e['pool-deformation'][2]
        assert e['arena-start'][3]==e['dispatch-start'][3]==128
        dispatch=e['dispatch-start'][2]
        groups=[(i,x)for i,x in enumerate(rows)if selected[8][0]<i<selected[9][0]and x[0]=='instance-start']
        assert len(groups)==4
        group_names=['instance-start','instance-packed','instance-texture-uploaded','instance-weights-uploaded',
                     'instance-uniforms-set','instance-output-bound','instance-drawn','instance-end']
        group_parts=['packing','textureUpload','weightUpload','uniforms','outputBinding','drawSubmit','callbacksAndUnbind']
        combined={k:0 for k in group_parts};group_rows=[];last_index=selected[8][0];group_total=0
        for gi,start in groups:
            assert start[3]==dispatch and gi>last_index
            item=events[start[2]]
            assert [x[0]for i,x in item]==group_names
            assert all(selected[8][0]<i<selected[9][0]for i,x in item)
            assert item[-1][1][3]==32
            durations={k:b[1]-a[1]for k,(_,a),(_,b)in zip(group_parts,item,item[1:])}
            assert all(v>=0 for v in durations.values())
            for k,v in durations.items():combined[k]+=v
            group_total+=item[-1][1][1]-start[1]
            last_index=item[-1][0];group_rows.append(dict(identity=start[2],count=32,parts=durations))
        parts={k:0 for k in ['beforeArena','arenaAdmission','arenaStorage','dispatchWrapper','paletteAdmission',
                             'activityQuery','stateSave','statePrepare','groupLoop','stateRestore',
                             'returnToArena','arenaBookkeeping','afterArena']}
        edges=[('beforeArena',0,1),('arenaAdmission',1,2),('arenaStorage',2,3),('dispatchWrapper',3,4),
               ('paletteAdmission',4,5),('activityQuery',5,6),('stateSave',6,7),('statePrepare',7,8),
               ('groupLoop',8,9),('stateRestore',9,10),('returnToArena',10,11),('arenaBookkeeping',11,12),('afterArena',12,13)]
        for k,a,b in edges:parts[k]=selected[b][1][1]-selected[a][1][1]
        parts['groupLoop']-=group_total
        assert parts['groupLoop']>=-1e-6
        parts.update(combined)
        total=e['pool-deformation'][1]-e['pool-setup'][1]
        assert abs(sum(parts.values())-total)<1e-6
        samples.append(dict(owner=owner,kind=kind,dispatch=dispatch,arena=e['arena-start'][2],
                            recycled=e['arena-start'][4],fence=fence[2],groups=group_rows,parts=parts,totalMs=total))
    assert samples and len(samples)==sum(x[0]=='fence-submit'and x[3]==0 for x in rows)
    return dict(samples=samples,total=stats([s['totalMs']for s in samples]),
                parts={k:stats([s['parts'][k]for s in samples])for k in samples[0]['parts']},
                recycledArenas=sum(s['recycled']==1 for s in samples),instancedGroups=4*len(samples))
summary=analyze(raw);negative=[]
first=summary['samples'][0]
def first_event(r,name):
    return next(x for x in r['preparationWork']['rows']if x[0]==name)
def drop(r):
    rows=r['preparationWork']['rows'];rows.remove(next(x for x in rows if x[0]=='instance-texture-uploaded'))
for name,edit in [
    ('overflow',lambda r:r['preparationWork'].__setitem__('overflow',1)),
    ('missing-upload',drop),
    ('foreign-dispatch-link',lambda r:first_event(r,'instance-start').__setitem__(3,-1)),
    ('foreign-arena',lambda r:first_event(r,'arena-dispatched').__setitem__(2,-1)),
    ('foreign-dispatch',lambda r:first_event(r,'dispatch-restored').__setitem__(2,-1)),
    ('altered-group-size',lambda r:first_event(r,'instance-end').__setitem__(3,31)),
    ('nonfinite-time',lambda r:r['preparationWork']['rows'][0].__setitem__(1,float('nan'))),
    ('incomplete-window',lambda r:r['measurement'].__setitem__('drawCallbacks',4199)),
    ('unretired-process',lambda r:r['retirement']['alive'].append(1)),
]:
    bad=copy.deepcopy(raw);edit(bad)
    try:analyze(bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
result=dict(identity='n08-deformation-submit-details-analysis/1',status='CURRENT_DEFORMATION_SUBPHASES_CONSERVED',
            qualification='NOT_RUN',summary=summary,negativeControls=negative,originalNegativeControls=raw['negativeControls'],
            limitations=['Phase walltime includes browser/driver work, GC and preemption; not pure CPU or GPU execution.',
                         'Four-group fresh instanced output cohort only, not fallback/non-instanced paths.',
                         'No additional GL calls or polls; new marks have observation cost. No before/after performance claim.',
                         'Independent window cannot erase prior overload failures. No new input latency or full-frame qualification.'],
            hashes={str(p):sha(p)for p in [path,path.parent/'preparation-work.json',Path(__file__).resolve()]})
out=path.parent/'deformation-details-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2)
print(json.dumps(dict(path=str(out),samples=len(summary['samples']),total=summary['total'],parts=summary['parts'],
                      recycledArenas=summary['recycledArenas'],negativeControls=len(negative))))
