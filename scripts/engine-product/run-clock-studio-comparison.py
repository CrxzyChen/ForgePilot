"""Freeze and execute the predeclared ordinary-window ABBA without timing retries."""
from pathlib import Path
import subprocess,json,tempfile,hashlib,sys
root=Path.cwd();base=root/'artifacts/engine-product/N08'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
out=Path(tempfile.mkdtemp(prefix='clock-studio-abba-',dir=base))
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
contract=root/'docs/development/contracts/N08-CLOCK-CANDIDATE-RUNTIME.json'
sources=[contract,Path(__file__),root/'scripts/engine-product/clock-candidate-studio.mjs',
         root/'artifacts/engine-product/N08/input-diagnostics-off-adapter-9HwI6k/capture.mjs',*map(Path,prepared)]
method=dict(identity='n08-clock-studio-abba/1',order=['baseline','candidate','candidate','baseline'],prepared=prepared,
    sourceHashes={str(p.resolve()):sha(p)for p in sources},productionChanged=False,qualification='NOT_RUN',
    criterion=read(contract)['ordinaryGate'])
(out/'method.json').write_text(json.dumps(method,indent=2),encoding='utf-8')
print(json.dumps(dict(out=str(out),stage='FROZEN')),flush=True)
rows=[]
for index,choice in enumerate([0,1,1,0]):
    log=run(['node','scripts/engine-product/clock-candidate-studio.mjs','capture',prepared[choice]],f'capture-{index}')
    text=log.read_text(encoding='utf-8')
    item=next(json.loads(s)for s in text.splitlines()if s.startswith('{"raw"'))
    assert item['status']=='PASS'
    raw=read(item['raw'])
    rows.append(dict(index=index,variant=method['order'][index],raw=item['raw'],rawSha256=sha(item['raw']),
                     log=str(log),logSha256=sha(log),input=raw['inputSummary']))
    (out/'captures.json').write_text(json.dumps(rows,indent=2),encoding='utf-8')
    print(json.dumps(rows[-1]),flush=True)
for p,h in method['sourceHashes'].items():assert sha(p)==h,p
print(json.dumps(dict(out=str(out),stage='CAPTURED_REQUIRES_ANALYSIS')),flush=True)
