"""Validate all original pixel/publication controls before the frozen decision."""
from pathlib import Path
import json,subprocess,hashlib,sys
root=Path.cwd();out=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
method=read(out/'method.json');captures=read(out/'captures.json')
assert [r['variant']for r in captures]==['baseline','candidate','candidate','baseline']
hashes={str(out/'method.json'):sha(out/'method.json'),str(out/'captures.json'):sha(out/'captures.json')}
for p,h in method['sourceHashes'].items():assert sha(p)==h,p;hashes[p]=h
rows=[]
for capture in captures:
    path=Path(capture['raw']);assert sha(path)==capture['rawSha256']
    for command,name in [
        (['python','scripts/engine-product/analyze-input-latency.py',str(path)],'pixels'),
        (['node','scripts/engine-product/analyze-input-publication-gate.mjs',str(path)],'publication')]:
        log=out/f"analysis-{capture['index']}-{name}.log"
        with log.open('w',encoding='utf-8')as stream:
            p=subprocess.run(command,stdout=stream,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
        assert p.returncode==0,str(log)
        hashes[str(log)]=sha(log)
    pixel=read(path.parent/'input-latency-analysis.json')
    publication=read(path.parent/'input-publication-gate-analysis.json')
    assert len(pixel['negativeControls'])==5 and len(publication['negativeControls'])==8
    raw=read(path)
    assert raw['webglContext']['preserveDrawingBuffer']and not raw['webglContext']['desynchronized']
    assert raw['retirement']==dict(checked=13,alive=[])
    assert raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert pixel['upperBoundMs']['p95']==capture['input']['p95UpperBoundMs']
    rows.append(dict(**capture,pixel=str(path.parent/'input-latency-analysis.json'),
                     publication=str(path.parent/'input-publication-gate-analysis.json'),retired=13))
    for p in [path,path.parent/'input-latency-analysis.json',path.parent/'input-publication-gate-analysis.json',Path(capture['log'])]:
        hashes[str(p)]=sha(p)
baseline=sum(captures[i]['input']['p95UpperBoundMs']for i in [0,3])/2
candidate=sum(captures[i]['input']['p95UpperBoundMs']for i in [1,2])/2
promote=candidate<=baseline and all(captures[i]['input']['p95UpperBoundMs']<=baseline+5 for i in [1,2])
result=dict(identity='n08-clock-studio-comparison/1',status='FOUR_ORDINARY_WINDOWS_VERIFIED',
    productionChanged=False,qualification='NOT_RUN',decision='PROMOTION_SUPPORTED'if promote else'DO_NOT_PROMOTE',
    meanP95Ms=dict(baseline=baseline,candidate=candidate),windows=rows,
    budgets=[r['input']['budget']for r in captures],retiredProcesses=52,
    limitation='120-input mixed fixture at DPI1 per run; composed PNG upper bound includes observation, not physical input-to-photon latency. Any budget failure remains a qualification failure. No full-frame or device qualification.',
    hashes={**hashes,str(Path(__file__).resolve()):sha(__file__)})
(out/'comparison.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in result.items()if k not in ['hashes','windows']}))
