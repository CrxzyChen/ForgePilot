"""Exact nested wall-time partition; native call intervals are not GPU execution time."""
from pathlib import Path
import copy,hashlib,importlib.util,json,sys
helper=Path('scripts/engine-product/analyze-animation-submit-stages.py').resolve()
spec=importlib.util.spec_from_file_location('submit_stage_analysis',helper)
parent=importlib.util.module_from_spec(spec);spec.loader.exec_module(parent)
LABELS=['admission','state-save','source-copy','source-texture-upload','descriptor-upload',
        'draw-state-setup','draw-submit','output-invalidation','read-pixels','error-check','state-restore','commit']
def analyze(raw,seal):
    whole=parent.analyze(raw,seal);rows=seal['scalar']['rows'];samples=[]
    for sample in whole['samples']:
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==sample['owner'])
        end=next(i for i,r in enumerate(rows)if r[0]=='fence-submit'and r[2]==sample['fence'])
        inside=[(i,r)for i,r in enumerate(rows)if start<i<end]
        events=[(i,r)for i,r in inside if r[0]=='submit-certificate']
        assert len({r[2]for i,r in events})==1 and [r[3]for i,r in events]==list(range(13))
        begin=[(i,r)for i,r in inside if r[0]=='submit-pool'and r[3]==5]
        finish=[(i,r)for i,r in inside if r[0]=='submit-pool'and r[3]==6]
        assert len(begin)==len(finish)==1
        ordered=begin+events+finish
        assert all(a[0]<b[0]for a,b in zip(ordered,ordered[1:]))
        labels=['caller-prefix']+LABELS+['caller-suffix']
        durations={label:b[1][1]-a[1][1]for label,a,b in zip(labels,ordered,ordered[1:])}
        total=sum(durations.values())
        assert abs(total-sample['durations']['submit-pool/certificate-submit'])<.000001
        samples.append(dict(fence=sample['fence'],owner=sample['owner'],durations=durations,totalMs=total))
    return dict(status='EXACT_CERTIFICATE_SYNCHRONOUS_CALL_PARTITION',qualification='NOT_RUN',samples=samples,
        metrics={k:parent.stats(r['durations'][k]for r in samples)for k in samples[0]['durations']},
        total=parent.stats(r['totalMs']for r in samples),parentTotal=whole['total'],
        parentMetrics=whole['metrics'],normalRetirements=whole['normalRetirements'],
        scope='Existing synchronous call wall time includes binding, validation, driver waits and possible GC. No hardware GPU/CPU attribution, no subtraction of historical GC, no input performance comparison.')
if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();folder=path.parent
    read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
    raw=read(folder/'result.json');seal=read(path);report=analyze(raw,seal);controls=[]
    for name in ['missing-stage','duplicate-stage','wrong-stage','foreign-id','wrong-parent','wrong-census','overflow']:
        x=copy.deepcopy(raw);p=copy.deepcopy(seal);rows=p['scalar']['rows']
        owner=report['samples'][0]['owner']
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==owner)
        at=next(i for i,r in enumerate(rows)if i>start and r[0]=='submit-certificate'and r[3]==8)
        if name=='missing-stage':rows.pop(at)
        if name=='duplicate-stage':rows.insert(at,copy.deepcopy(rows[at]))
        if name=='wrong-stage':rows[at][3]=99
        if name=='foreign-id':rows[at][2]=-1
        if name=='wrong-parent':next(r for i,r in enumerate(rows)if i>start and r[0]=='submit-pool'and r[3]==5)[3]=6
        if name=='wrong-census':x['retirement']['checked']-=1
        if name=='overflow':p['scalar']['overflow']=1
        try:analyze(x,p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    report['negativeControls']=controls
    report['hashes']={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest()for p in [path,folder/'result.json',helper,Path(__file__),Path('docs/development/contracts/N08-CERTIFICATE-SUBMIT-STAGES.json')]}
    out=folder/'certificate-submit-stages-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(report,f,indent=2);f.write('\n')
    print(json.dumps({k:v for k,v in report.items()if k not in('samples','hashes','parentMetrics')}))
