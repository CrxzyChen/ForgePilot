"""Separate measured activity-query wall time from range arithmetic, without causal claims."""
from pathlib import Path
import copy,hashlib,importlib.util,json,sys
helper=Path('scripts/engine-product/analyze-certificate-submit-stages.py').resolve()
spec=importlib.util.spec_from_file_location('certificate_stage_analysis',helper)
parent=importlib.util.module_from_spec(spec);spec.loader.exec_module(parent)
def analyze(raw,seal):
    whole=parent.analyze(raw,seal);rows=seal['scalar']['rows'];samples=[]
    for sample in whole['samples']:
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==sample['owner'])
        end=next(i for i,r in enumerate(rows)if r[0]=='fence-submit'and r[2]==sample['fence'])
        inside=[(i,r)for i,r in enumerate(rows)if start<i<end]
        events=[(i,r)for i,r in inside if r[0]=='submit-certificate-admission']
        begin=[(i,r)for i,r in inside if r[0]=='submit-certificate'and r[3]==0]
        finish=[(i,r)for i,r in inside if r[0]=='submit-certificate'and r[3]==1]
        assert len(begin)==len(finish)==1
        assert {r[2]for i,r in events}=={begin[0][1][2]}and [r[3]for i,r in events]==[0,1,2]
        ordered=begin+events+finish
        assert all(a[0]<b[0]for a,b in zip(ordered,ordered[1:]))
        durations={label:b[1][1]-a[1][1]for label,a,b in zip(['lifetime','activity-query','range-admission','nonempty-check'],ordered,ordered[1:])}
        assert abs(sum(durations.values())-sample['durations']['admission'])<.000001
        samples.append(dict(fence=sample['fence'],owner=sample['owner'],durations=durations))
    return dict(status='EXACT_CERTIFICATE_ADMISSION_NATIVE_QUERY_PARTITION',qualification='NOT_RUN',samples=samples,
        metrics={k:parent.parent.stats(r['durations'][k]for r in samples)for k in samples[0]['durations']},
        certificateMetrics=whole['metrics'],certificateTotal=whole['total'],parentTotal=whole['parentTotal'],parentMetrics=whole['parentMetrics'],
        normalRetirements=whole['normalRetirements'],scope='Activity query includes synchronous browser/native/driver wall time, not pure GPU. Range admission is synchronous JS wall time and may include GC. No cross-capture subtraction.')
if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();folder=path.parent
    read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
    raw=read(folder/'result.json');seal=read(path);report=analyze(raw,seal);controls=[]
    for name in ['missing-query','duplicate-query','wrong-order','foreign-id','wrong-parent','overflow']:
        x=copy.deepcopy(raw);p=copy.deepcopy(seal);rows=p['scalar']['rows']
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==report['samples'][0]['owner'])
        at=next(i for i,r in enumerate(rows)if i>start and r[0]=='submit-certificate-admission'and r[3]==1)
        if name=='missing-query':rows.pop(at)
        if name=='duplicate-query':rows.insert(at,copy.deepcopy(rows[at]))
        if name=='wrong-order':rows[at][3]=9
        if name=='foreign-id':rows[at][2]=-1
        if name=='wrong-parent':next(r for i,r in enumerate(rows)if i>start and r[0]=='submit-certificate'and r[3]==0)[3]=9
        if name=='overflow':p['scalar']['overflow']=1
        try:analyze(x,p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    report['negativeControls']=controls
    report['hashes']={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest()for p in [path,folder/'result.json',helper,Path(__file__),Path('docs/development/contracts/N08-CERTIFICATE-ADMISSION-STAGES.json')]}
    with (folder/'certificate-admission-stages-analysis.json').open('x',encoding='utf-8')as f:json.dump(report,f,indent=2);f.write('\n')
    print(json.dumps({k:v for k,v in report.items()if k not in('samples','hashes','parentMetrics','certificateMetrics')}))
