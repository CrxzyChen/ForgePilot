"""Refine the dominant parent interval while retaining exact owner coverage."""
from pathlib import Path
import copy,hashlib,importlib.util,json,sys
helper=Path('scripts/engine-product/analyze-animation-submit-stages.py').resolve()
spec=importlib.util.spec_from_file_location('submit_stage_analysis',helper);parent=importlib.util.module_from_spec(spec);spec.loader.exec_module(parent)
def analyze(raw,seal):
    whole=parent.analyze(raw,seal);rows=seal['scalar']['rows'];samples=[]
    for sample in whole['samples']:
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==sample['owner'])
        end=next(i for i,r in enumerate(rows)if r[0]=='fence-submit'and r[2]==sample['fence'])
        inside=[(i,r)for i,r in enumerate(rows)if start<i<end]
        demand=[(i,r)for i,r in inside if r[0]=='submit-demand']
        assert len({r[2]for i,r in demand})==1 and [r[3]for i,r in demand]==[0,1,2,3,4]
        begin=[(i,r)for i,r in inside if r[0]=='submit-renderer'and r[3]==5]
        finish=[(i,r)for i,r in inside if r[0]=='submit-renderer'and r[3]==6]
        assert len(begin)==len(finish)==1
        ordered=begin+demand+finish
        assert all(a[0]<b[0]for a,b in zip(ordered,ordered[1:]))
        labels=['request-keys','packet-and-requests','palette','bounds','visibility','cadence']
        durations={label:b[1][1]-a[1][1]for label,a,b in zip(labels,ordered,ordered[1:])}
        assert abs(sum(durations.values())-sample['durations']['submit-renderer/requests-demand'])<.000001
        samples.append(dict(fence=sample['fence'],owner=sample['owner'],durations=durations,totalMs=sum(durations.values())))
    return dict(status='EXACT_REQUEST_DEMAND_SYNCHRONOUS_SUBPARTITION',qualification='NOT_RUN',samples=samples,
        metrics={k:parent.stats(r['durations'][k]for r in samples)for k in samples[0]['durations']},
        total=parent.stats(r['totalMs']for r in samples),parentTotal=whole['total'],normalRetirements=whole['normalRetirements'],
        scope='Packetandrequestvalidation includes lazyactor materialization if triggered. Palette includes completecurrentvalidation andmatrixproducts; bounds includes cacheadmission andtransforms;visibility includesresource bindings andfrustumtests. No pureCPUorGCclaim.')
if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();folder=path.parent
    read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
    raw=read(folder/'result.json');seal=read(path);report=analyze(raw,seal);controls=[]
    for name in ['missing-demand','duplicate-demand','wrong-demand-stage','foreign-demand-id','wrong-parent-boundary','wrong-census']:
        x=copy.deepcopy(raw);p=copy.deepcopy(seal);rows=p['scalar']['rows']
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==report['samples'][0]['owner'])
        at=next(i for i,r in enumerate(rows)if i>start and r[0]=='submit-demand'and r[3]==2)
        if name=='missing-demand':rows.pop(at)
        if name=='duplicate-demand':rows.insert(at,copy.deepcopy(rows[at]))
        if name=='wrong-demand-stage':rows[at][3]=9
        if name=='foreign-demand-id':rows[at][2]=-1
        if name=='wrong-parent-boundary':next(r for i,r in enumerate(rows)if i>start and r[0]=='submit-renderer'and r[3]==5)[3]=6
        if name=='wrong-census':x['retirement']['checked']-=1
        try:analyze(x,p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    report['negativeControls']=controls
    report['hashes']={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest()for p in [path,folder/'result.json',helper,Path(__file__),Path('docs/development/contracts/N08-ANIMATION-DEMAND-STAGES.json')]}
    out=folder/'animation-demand-stages-analysis.json';out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items()if k not in('samples','hashes')}))
