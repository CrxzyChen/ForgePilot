"""Three predeclared complete windows; no retries or reduced acceptance checks."""
from pathlib import Path
import datetime,hashlib,json,re,subprocess,sys,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08';out=Path(tempfile.mkdtemp(prefix='native-retarget-windows-',dir=base))
baseline,candidate=map(lambda p:Path(p).resolve(),sys.argv[1:3]);sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract=root/'docs/development/contracts/N08-NATIVE-RETARGET-CANDIDATE.json';frozen=json.loads(contract.read_text())
for row in frozen['sources']:assert sha(row['path'])==row['sha256'],row['path']
hashes={str(p):sha(p) for p in [baseline,candidate,contract,Path(__file__).resolve()]};runs=[];captures=[]
def write(name,r):(out/name).write_text(json.dumps(r,indent=2),encoding='utf-8')
def run(name,cmd):
    log=out/(name+'.log')
    with log.open('w',encoding='utf-8') as f:r=subprocess.run(cmd,cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=600,creationflags=subprocess.CREATE_NO_WINDOW)
    runs.append(dict(command=cmd,log=str(log),sha256=sha(log),exit=r.returncode));print(json.dumps(dict(stage=name,exit=r.returncode,out=str(out))),flush=True)
    if r.returncode!=0:write('failure.json',dict(runs=runs,captures=captures,hashes=hashes));raise RuntimeError(name+' failed; no retry')
    return log.read_text(encoding='utf-8')
write('method.json',dict(identity='n08-native-retarget-windows/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),order=['baseline','candidate','baseline'],criterion=frozen['performanceCriterion'],hashes=hashes))
for i,p in enumerate([baseline,candidate,baseline]):
    text=run(f'capture-{i}',['node','scripts/engine-product/capture-native-tick-phases.mjs',str(p)])
    receipts=[json.loads(line) for line in text.splitlines() if line.startswith('{')];receipt=next(r for r in receipts if 'raw' in r)
    assert receipt['status']=='PASS';captures.append(dict(mode=['baseline','candidate','baseline'][i],raw=receipt['raw'],prepared=str(p),gate=re.search(r'cases; (.+)',text)[1]))
for i,c in enumerate(captures):
    raw=c['raw']
    for name,cmd in [('phases',['python','scripts/engine-product/analyze-native-tick-phases.py',raw]),('host',['python','scripts/engine-product/analyze-host-input-trace.py',raw]),('input',['python','artifacts/engine-product/N08/receiver-native-scopes-analysis-wk6yggm6/input.py',raw]),('publication',['node','scripts/engine-product/analyze-input-publication-gate.mjs',raw])]:run(f'analysis-{i}-{name}',cmd)
    folder=Path(raw).parent;r=json.loads(Path(raw).read_text());a=json.loads((folder/'native-tick-phases-analysis.json').read_text())
    assert r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None) and len(r['inputs'])==120 and not r.get('forcedCleanup')
    assert r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized']
    c.update(input=r['inputSummary'],poseMeanMs=a['controllerPhasesMs']['pose']['mean'],matchedDetailedInputs=a['matchedDetailedInputs'])
before=(captures[0]['poseMeanMs']+captures[2]['poseMeanMs'])/2;after=captures[1]['poseMeanMs'];inputbefore=(captures[0]['input']['p95UpperBoundMs']+captures[2]['input']['p95UpperBoundMs'])/2;inputafter=captures[1]['input']['p95UpperBoundMs']
decision='CANDIDATE_MEETS_FROZEN_ORDINARY_CRITERIA' if after<=before*.9 and inputafter<=inputbefore+5 and all(c['input']['p95UpperBoundMs']<=100 for c in captures) else 'DO_NOT_PROMOTE'
result=dict(identity='n08-native-retarget-window-comparison/1',status='PASS_MEASURED_COMPARISON',qualification='NOT_RUN',productionChanged=False,decision=decision,captures=captures,
    comparison=dict(baselineMeanPoseMs=before,candidateMeanPoseMs=after,savedPoseMs=before-after,savedPoseFraction=(before-after)/before,baselineMeanInputP95Ms=inputbefore,candidateInputP95Ms=inputafter),runs=runs,hashes=hashes)
write('result.json',result);print(json.dumps(dict(result=str(out/'result.json'),decision=decision,comparison=result['comparison'])),flush=True)
