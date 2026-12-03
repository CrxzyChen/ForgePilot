"""One frozen ABBA; keep all ordinary input failures without timing retries."""
from pathlib import Path
import subprocess,json,tempfile,hashlib,sys
root=Path.cwd();base=root/'artifacts/engine-product/N08'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
out=Path(tempfile.mkdtemp(prefix='dispatch-palette-abba-',dir=base))
def run(args,name):
    log=out/f'{name}.log'
    with log.open('w',encoding='utf-8')as f:
        p=subprocess.run(args,stdout=f,stderr=subprocess.STDOUT,cwd=root,timeout=600,creationflags=subprocess.CREATE_NO_WINDOW)
    assert p.returncode==0,(args,str(log),p.returncode)
    return log
prepared=[]
for i,parent in enumerate(sys.argv[1:]):
    for stage,helper in enumerate(['prepare-input-composed-marker.mjs','prepare-input-capture-page.mjs']):
        log=run(['node','scripts/engine-product/'+helper,parent],f'prepare-{i}-{stage}')
        parent=next(json.loads(s)['prepared']for s in log.read_text(encoding='utf-8').splitlines()if s.startswith('{"prepared"'))
    prepared.append(parent)
assert len(prepared)==2
contract=root/'docs/development/contracts/N08-DISPATCH-PALETTE-ORDINARY.json'
spec=read(contract)
sources=[contract,Path(__file__),root/'scripts/engine-product/dispatch-palette-ordinary.mjs',*map(Path,prepared)]
method=dict(identity='n08-dispatch-palette-abba/1',order=['control','candidate','candidate','control'],prepared=prepared,
            sourceHashes={str(p.resolve()):sha(p)for p in sources},criterion=spec['ordinaryGate'],productionChanged=False,qualification='NOT_RUN')
(out/'method.json').write_text(json.dumps(method,indent=2),encoding='utf-8')
print(json.dumps(dict(out=str(out),stage='FROZEN')),flush=True)
rows=[]
for index,choice in enumerate([0,1,1,0]):
    log=run(['node','scripts/engine-product/dispatch-palette-ordinary.mjs','capture',prepared[choice]],f'capture-{index}')
    item=next(json.loads(s)for s in log.read_text(encoding='utf-8').splitlines()if s.startswith('{"raw"'))
    assert item['status']=='PASS'
    raw=read(item['raw'])
    rows.append(dict(index=index,variant=method['order'][index],raw=item['raw'],rawSha256=sha(item['raw']),
                     log=str(log),logSha256=sha(log),input=raw['inputSummary']))
    (out/'captures.json').write_text(json.dumps(rows,indent=2),encoding='utf-8')
    print(json.dumps(rows[-1]),flush=True)
for p,h in method['sourceHashes'].items():assert sha(p)==h,p
baseline=sum(r['input']['p95UpperBoundMs']for r in rows if r['variant']=='control')/2
candidate=sum(r['input']['p95UpperBoundMs']for r in rows if r['variant']=='candidate')/2
passes=all(r['input']['p95UpperBoundMs']<=min(100,baseline+5)for r in rows if r['variant']=='candidate')and candidate<=baseline
result=dict(status='CAPTURED_REQUIRES_ORACLES',decision='ELIGIBLE_FOR_LIFECYCLE_AND_PROMOTION'if passes else'REJECT_ORDINARY_INPUT_GATE',
            baselineMeanP95Ms=baseline,candidateMeanP95Ms=candidate,rows=rows,method=str(out/'method.json'),
            productionChanged=False,qualification='NOT_RUN')
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(dict(out=str(out),decision=result['decision'],baselineMeanP95Ms=baseline,candidateMeanP95Ms=candidate)),flush=True)
