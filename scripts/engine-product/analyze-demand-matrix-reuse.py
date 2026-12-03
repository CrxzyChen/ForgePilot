"""Bind actual demand work counters to complete sampled submissions."""
from pathlib import Path
import copy,hashlib,importlib.util,json,sys
helper=Path('scripts/engine-product/analyze-animation-demand-stages.py').resolve()
spec=importlib.util.spec_from_file_location('demand_stage_analysis',helper)
parent=importlib.util.module_from_spec(spec);spec.loader.exec_module(parent)
KINDS=['demand-frustum-work','demand-product-reuse','demand-product-distinct','demand-bounds-work','demand-corner-work']
def analyze(raw,seal):
    whole=parent.analyze(raw,seal);rows=seal['scalar']['rows'];samples=[]
    for sample in whole['samples']:
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==sample['owner'])
        end=next(i for i,r in enumerate(rows)if r[0]=='fence-submit'and r[2]==sample['fence'])
        inside=[r for i,r in enumerate(rows)if start<i<end]
        renderer=next(r[2]for r in inside if r[0]=='submit-renderer'and r[3]==5)
        events=[r for r in inside if r[0]in KINDS]
        assert [r[0]for r in events]==KINDS and all(r[2]==renderer for r in events)
        assert all(isinstance(v,(int,float))and v>=0 and int(v)==v for r in events for v in r[3:5])
        work={r[0]:r[3:5]for r in events}
        prepared,reused=work[KINDS[0]];products,hits=work[KINDS[1]]
        repeated,distinct=work[KINDS[2]]
        bp,br=work[KINDS[3]];parts,corners=work[KINDS[4]]
        assert products==prepared and hits<=products and prepared+reused==parts*2
        assert repeated==hits and distinct<=hits
        assert parts==128 and bp+br==128 and corners<=parts*16*8
        samples.append(dict(fence=sample['fence'],owner=sample['owner'],durations=sample['durations'],work=work))
    totals={kind:[sum(r['work'][kind][i]for r in samples)for i in [0,1]]for kind in KINDS}
    return dict(status='CURRENT_DEMAND_STAGES_AND_EXACT_PRODUCT_REUSE_MEASURED',qualification='NOT_RUN',
        samples=samples,totals=totals,metrics=whole['metrics'],total=whole['total'],parentTotal=whole['parentTotal'],
        potentialReuseFraction=totals[KINDS[1]][1]/totals[KINDS[1]][0]if totals[KINDS[1]][0]else 0,
        normalRetirements=whole['normalRetirements'],
        scope='Private diagnostic two-slot map resets each frame. Counts exact Float32 model lanes for existing private projection tokens only on real frustum cache misses; it does not skip products or clipping. Timing includes diagnostic counter overhead and synchronous work, not an optimization comparison.')
if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();folder=path.parent;read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
    raw=read(folder/'result.json');seal=read(path);report=analyze(raw,seal);controls=[]
    for name in ['missing-counter','duplicate-counter','foreign-owner','impossible-hits','wrong-part-count','negative-work','wrong-parent']:
        x=copy.deepcopy(raw);p=copy.deepcopy(seal);rows=p['scalar']['rows']
        start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==report['samples'][0]['owner'])
        at=next(i for i,r in enumerate(rows)if i>start and r[0]=='demand-product-reuse')
        if name=='missing-counter':rows.pop(at)
        if name=='duplicate-counter':rows.insert(at,copy.deepcopy(rows[at]))
        if name=='foreign-owner':rows[at][2]=-1
        if name=='impossible-hits':rows[at][4]=rows[at][3]+1
        if name=='wrong-part-count':next(r for i,r in enumerate(rows)if i>start and r[0]=='demand-corner-work')[3]=129
        if name=='negative-work':rows[at][3]=-1
        if name=='wrong-parent':next(r for i,r in enumerate(rows)if i>start and r[0]=='submit-demand'and r[3]==2)[3]=8
        try:analyze(x,p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    report['negativeControls']=controls
    report['hashes']={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest()for p in [path,folder/'result.json',helper,Path(__file__),Path('docs/development/contracts/N08-DEMAND-MATRIX-REUSE.json')]}
    with (folder/'demand-matrix-reuse-analysis.json').open('x',encoding='utf-8')as f:json.dump(report,f,indent=2);f.write('\n')
    print(json.dumps({k:v for k,v in report.items()if k not in('samples','hashes')}))
