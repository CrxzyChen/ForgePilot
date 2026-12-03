"""Verify raw allocation trees and close the previously unresolved style candidate."""
import hashlib,json,statistics,sys,tempfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
bindings={}
def bind(path,expected=None):
    path=ROOT/path
    with path.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or h==expected,str(path)
    bindings[str(path)]=h
    return path
def read(path):return json.loads(bind(path).read_text(encoding='utf8'))
gate=read(sys.argv[1])
assert gate['status']=='PASS' and len(gate['cases'])==6 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
for p,h in (gate['hashes']|gate['artifactHashes']).items():bind(p,h)
spec=read('docs/testing/R16-LIVE-TEXT-STYLE-COST.json')
prior=read(spec['priorContract'])
original=bind(prior['source'],prior['sha256']).read_text(encoding='utf8')
assert original==bind('studio/electron/renderer/native-ui-surface-v2.ts').read_text(encoding='utf8')
root=Path(gate['cases'][0]['details']['receipt']).parent.parent
baseline_probe=bind(root/'baseline/specialized-probe.ts').read_text(encoding='utf8')
candidate_probe=bind(root/'candidate/specialized-probe.ts').read_text(encoding='utf8')
assert baseline_probe.count('costOwner=owner(Original);')==1
assert baseline_probe.replace('costOwner=owner(Original);','costOwner=owner(Candidate);')==candidate_probe
expected=original
for before,after in [
    ('  readonly #root: HTMLElement;','  readonly #root: HTMLElement;\n  #textStyle?: CSSStyleDeclaration;'),
    ('    this.#root = root;','    this.#root = root;\n    this.#textStyle = getComputedStyle(root);'),
    ('context.fillStyle = getComputedStyle(this.#root)','context.fillStyle = this.#textStyle!'),
    ('  dispose() {','  dispose() {\n    this.#textStyle = undefined;'),
]:
    assert expected.count(before)==1
    expected=expected.replace(before,after)
for mode in ['baseline','candidate']:assert bind(root/mode/'candidate.ts').read_text(encoding='utf8')==expected
totals={'baseline':[],'candidate':[]};unknown=[];seen=set();pixels=0;paints=0
for case in gate['cases']:
    assert case['status']=='PASS'
    d=case['details'];r=read(d['receipt']);folder=Path(d['receipt']).parent
    assert read(folder/'process.json')['exit']==0 and r['status']=='PASS' and len(r['rows'])==3
    assert r['pid'] not in seen;seen.add(r['pid'])
    assert r['pixels']['totalComparisons']==1824
    for row in r['pixels']['rows']:
        assert row['comparisons']==608
        assert row['warmed']=={'original':{'calls':600,'unique':600},'candidate':{'calls':1,'unique':1}}
    pixels+=r['pixels']['totalComparisons']
    total=0
    for dpi,row in zip([1,1.5,2],r['rows']):
        assert row['dpi']==dpi and row['warm']['built']==120 and row['paints']==6000
        assert row['work']['built']==6120 and row['work']['created']==2 and row['work']['reused']==6118
        for key in ['nodes','spareNodes']:assert row['retired'][key]==0
        for key in ['entries','bytes','metricContexts','metricPairs','measurementPixels','leases']:assert row['retired']['glyphs'][key]==0
        assert row['work']['glyphs']['rasterizations']==row['warm']['glyphs']['rasterizations']
        raw=read(folder/('profile-'+str(dpi)+'.json'))['profile'];ids=set();size=0
        def visit(node):
            global size
            assert node['id'] not in ids and node['selfSize']>=0
            ids.add(node['id']);size+=node['selfSize']
            for child in node['children']:visit(child)
        visit(raw['head'])
        assert size==row['estimatedBytes'] and len(ids)==row['nodes'] and len(raw['samples'])==row['samples']
        missing=[s for s in raw['samples'] if s['nodeId'] not in ids]
        unknown.append({'mode':d['mode'],'repetition':d['repetition'],'dpi':dpi,'unknownNodeSamples':len(missing),'unknownNodeEstimatedBytes':sum(s['size'] for s in missing)})
        total+=size;paints+=6000
    elapsed=sum(row['elapsedMs'] for row in r['rows'])
    assert total==d['estimatedBytes'] and elapsed==d['elapsedMs']
    totals[d['mode']].append({'repetition':d['repetition'],'estimatedBytes':total,'elapsedMs':elapsed})
assert paints==108000 and pixels==10944
medians={mode:{key:statistics.median(v[key] for v in rows) for key in ['estimatedBytes','elapsedMs']} for mode,rows in totals.items()}
reduction=100*(1-medians['candidate']['estimatedBytes']/medians['baseline']['estimatedBytes'])
assert reduction<10,'Candidate requires additional adoption review; do not automatically reject or adopt.'
bind(__file__)
result={'identity':'r16-live-text-style-cost-evidence/1','status':'PASS','decision':'NOT_ADOPTED_NO_MATERIAL_V8_ALLOCATION_REDUCTION','gate':sys.argv[1],'measuredPaints':paints,'pixelComparisons':pixels,'independentParents':6,'totals':totals,'medians':medians,'estimatedAllocationReductionPercent':reduction,'rawUnknownSamples':unknown,'productChange':False,'qualification':'NOT_RUN','limits':'Cumulative sampled V8 allocation and instrumented elapsed only. Unknown sample nodes retained; tree totals are not exhaustive source attribution. Does not measure all native style storage or resident memory. No further identical longrun is justified for this hypothesis.','hashes':bindings}
out=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-live-text-style-cost'))/'result.json'
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'PASS','path':str(out),'medians':medians,'reductionPercent':reduction,'unknownNodeSamples':sum(r['unknownNodeSamples'] for r in unknown)}))
