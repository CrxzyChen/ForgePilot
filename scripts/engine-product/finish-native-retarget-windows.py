"""Recover the completed three windows after a UTF-8/GBK summary read error."""
from pathlib import Path
import hashlib,json,re
root=Path.cwd();base=root/'artifacts/engine-product/N08';out=base/'native-retarget-windows-53gq892e';sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
method=read(out/'method.json');hashes=dict(method['hashes']);source=root/'scripts/engine-product/run-native-retarget-windows.py'
assert sha(source)==hashes[str(source)]
outer=base/'native-retarget-windows.log';text=outer.read_text(encoding='utf-8-sig');assert 'UnicodeDecodeError' in text and "'gbk' codec" in text
stages=[json.loads(line) for line in text.splitlines() if line.startswith('{')];assert len(stages)==15 and all(s['exit']==0 for s in stages)
captures=[];runs=[]
for i in range(3):
    log=out/f'capture-{i}.log';text=log.read_text(encoding='utf-8');receipt=next(json.loads(line) for line in text.splitlines() if line.startswith('{'))
    assert receipt['status']=='PASS';raw=Path(receipt['raw']);r=read(raw);a=read(raw.parent/'native-tick-phases-analysis.json')
    assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
    assert r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized']
    reports={}
    for name,count in [('native-tick-phases-analysis',5),('host-input-analysis',7),('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        p=raw.parent/(name+'.json');v=read(p);assert len(v['negativeControls'])==count;reports[name]=str(p);hashes[str(p)]=sha(p)
    captures.append(dict(mode=['baseline','candidate','baseline'][i],raw=str(raw),gate=re.search(r'cases; (.+)',text)[1],input=r['inputSummary'],poseMeanMs=a['controllerPhasesMs']['pose']['mean'],matchedDetailedInputs=a['matchedDetailedInputs'],reports=reports))
    for name in [f'capture-{i}',*[f'analysis-{i}-{x}' for x in ['phases','host','input','publication']]]:
        p=out/(name+'.log');assert any(s['stage']==name and s['exit']==0 for s in stages);runs.append(dict(stage=name,exit=0,log=str(p),sha256=sha(p)))
for p in [outer,Path(__file__).resolve(),out/'method.json']:hashes[str(p)]=sha(p)
repair=dict(identity='n08-native-retarget-summary-encoding-recovery/1',failureLog=str(outer),failureHash=sha(outer),source=str(source),sourceHash=sha(source),reason='All3captures and12analyzers completed with exit0. Original runner failed only on final raw JSON read using Windows default GBK. Reconstruct completed receipts with explicit UTF-8, preserve exact frozen comparison formula; no recapture or reanalysis.',stages=stages)
(out/'summary-recovery.json').write_text(json.dumps(repair,indent=2),encoding='utf-8');hashes[str(out/'summary-recovery.json')]=sha(out/'summary-recovery.json')
code=source.read_text(encoding='utf-8');tail=code[code.index('before=(captures[0]'):]
def write(name,r):(out/name).write_text(json.dumps(r,indent=2),encoding='utf-8')
exec(compile(tail,str(source),'exec'))
