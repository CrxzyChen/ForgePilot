"""Analyze a sealed prefix of an explicitly FAILED window; never replace its gate."""
from pathlib import Path
import collections,copy,hashlib,importlib.util,json,math,sys
source=Path('scripts/engine-product/analyze-demand-matrix-reuse.py').resolve()
spec=importlib.util.spec_from_file_location('demand_reuse',source);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
parent_source=Path('scripts/engine-product/analyze-animation-submit-stages.py').resolve()
text=parent_source.read_text(encoding='utf-8')
start=text.index("    assert seal['status']")
end=text.index("\nif __name__=='__main__':",start)
body=text[start:end]
assert body.count('normalRetirements=len(census)')==1
body=body.replace('normalRetirements=len(census)','normalRetirements=None')
assert 'raw['not in body and 'census'not in body
generated='def scalar_only(seal):\n'+body
scope=dict(collections=collections,math=math,GROUPS=module.parent.parent.GROUPS,stats=module.parent.parent.stats)
exec(compile(generated,'<original-scalar-validation-without-successful-window-admission>','exec'),scope)
def failed_prefix(raw,seal):
    assert raw['status']=='FAIL'and raw['cleanupExit']==dict(code=0,signal=None)
    assert raw['progress']==dict(status='COLLECTING',frames=599,nativeTick=756,runtimeStatus='paused')
    assert any(r['code']=='HOST_SCHEDULE_OVERLOAD_DEBT'and r['tick']==756 for r in raw['failedRuntime']['diagnostics'])
    assert raw['partialDraws']['status']=='COLLECTING'and len(raw['partialDraws']['frames'])==599
    assert seal['scalar']['marks'][-1]['at']<raw['partialDraws']['frames'][-1]['drawStartMs']
    return scope['scalar_only'](seal)
# Only this new diagnostic instance uses failed-prefix admission. Original
# analyzers and full-window gate files are unchanged and still reject this run.
module.parent.parent.analyze=failed_prefix
path=Path(sys.argv[1]).resolve();folder=path.parent
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
raw=read(folder/'result.json');seal=read(path)
retirement=read(folder/'failed-capture-retirement.json')
assert retirement['checked']==13 and not retirement['alive']
assert retirement['rawSha256']==hashlib.sha256((folder/'result.json').read_bytes()).hexdigest()
report=module.analyze(raw,seal);controls=[]
for name in ['missing-counter','duplicate-counter','foreign-owner','impossible-hits','wrong-part-count','negative-work','wrong-parent','false-full-pass','wrong-failure','unsealed-prefix']:
    x=copy.deepcopy(raw);p=copy.deepcopy(seal);rows=p['scalar']['rows']
    first=report['samples'][0]['owner']
    at_start=next(i for i,r in enumerate(rows)if r[0]in('task-start','raf-start')and r[2]==first)
    at=next(i for i,r in enumerate(rows)if i>at_start and r[0]=='demand-product-reuse')
    if name=='missing-counter':rows.pop(at)
    if name=='duplicate-counter':rows.insert(at,copy.deepcopy(rows[at]))
    if name=='foreign-owner':rows[at][2]=-1
    if name=='impossible-hits':rows[at][4]=rows[at][3]+1
    if name=='wrong-part-count':next(r for i,r in enumerate(rows)if i>at_start and r[0]=='demand-corner-work')[3]=129
    if name=='negative-work':rows[at][3]=-1
    if name=='wrong-parent':next(r for i,r in enumerate(rows)if i>at_start and r[0]=='submit-demand'and r[3]==2)[3]=8
    if name=='false-full-pass':x['status']='PASS'
    if name=='wrong-failure':x['failedRuntime']['diagnostics']=[]
    if name=='unsealed-prefix':p['scalar']['marks'][-1]['at']=x['partialDraws']['frames'][-1]['drawEndMs']+1
    try:module.analyze(x,p)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
report.update(status='SEALED_PREFIX_ATTRIBUTION_FULL_WINDOW_FAILED',fullWindowStatus='FAIL',
    failure=dict(code='HOST_SCHEDULE_OVERLOAD_DEBT',tick=756,drawCallbacks=599),
    normalRetirements=None,cleanupRetirements=13,negativeControls=controls,
    derivation=dict(source=str(parent_source),sourceSha256=hashlib.sha256(parent_source.read_bytes()).hexdigest(),
        scalarBody=generated,change='Reuse original scalar-owner/stage validation only. Replace full-success admission with explicit failed-window admission; no fabricated PASS/4200/retirement fields.'),
    hashes={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest()for p in [source,parent_source,Path(__file__),path,folder/'result.json',folder/'failed-capture-retirement.json',Path('docs/development/contracts/N08-DEMAND-MATRIX-REUSE.json')]})
with (folder/'demand-matrix-reuse-partial-analysis.json').open('x',encoding='utf-8')as f:json.dump(report,f,indent=2);f.write('\n')
print(json.dumps({k:v for k,v in report.items()if k not in('samples','hashes','derivation')}))
