"""Predeclared three full windows; no retries, workload or budget relaxation."""
import datetime,hashlib,json,re,subprocess,sys,tempfile
from pathlib import Path
root=Path.cwd();base=root/'artifacts/engine-product/N08';out=Path(tempfile.mkdtemp(prefix='cancel-numeric-windows-',dir=base))
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
baseline,candidate=map(lambda p:Path(p).resolve(),sys.argv[1:3]);contract=root/'docs/development/contracts/N08-CANCEL-NUMERIC-CACHE.json';frozen=read(contract)
for row in frozen['sources']:assert sha(row['path'])==row['sha256'],row['path']
hashes={str(p):sha(p)for p in [baseline,candidate,contract,Path(__file__).resolve()]};runs=[];captures=[]
def write(name,data):(out/name).write_text(json.dumps(data,indent=2)+'\n',encoding='utf-8')
def run(name,cmd):
    path=out/(name+'.log')
    with path.open('w',encoding='utf-8')as f:r=subprocess.run(cmd,cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=600,creationflags=subprocess.CREATE_NO_WINDOW)
    runs.append(dict(command=cmd,exit=r.returncode,log=str(path),sha256=sha(path)));print(json.dumps(dict(stage=name,exit=r.returncode,out=str(out))),flush=True)
    if r.returncode:write('failure.json',dict(runs=runs,captures=captures,hashes=hashes));raise RuntimeError(name+' failed; no retry')
    return path.read_text(encoding='utf-8')
write('method.json',dict(identity='n08-cancel-numeric-windows/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),order=['baseline','candidate','baseline'],guard='Every full120P95<=100ms; candidateP95<=mean surrounding baselineP95+5ms; candidate all20 targets no full1152matrix rebuild, and at least one immediately follows canceled instance. No production promotion from timing alone.',hashes=hashes))
for index,p in enumerate([baseline,candidate,baseline]):
    text=run('capture-'+str(index),['node','scripts/engine-product/capture-target-resource-parts.mjs',str(p)])
    receipt=next(json.loads(line)for line in text.splitlines()if line.startswith('{')and '"raw"'in line);assert receipt['status']=='PASS'
    captures.append(dict(mode=['baseline','candidate','baseline'][index],prepared=str(p),raw=receipt['raw'],gate=re.search(r'cases; (.+)',text)[1]+'/result.json'))
for index,c in enumerate(captures):
    raw=c['raw'];folder=Path(raw).parent
    for name,cmd in [
      ('instances',['python','scripts/engine-product/analyze-post-cutover-instances.py',raw]),
      ('queue',['python','scripts/engine-product/analyze-current-presentation-queue.py',raw]),
      ('pixel',['python','artifacts/engine-product/N08/receiver-native-scopes-analysis-wk6yggm6/input.py',raw]),
      ('publication',['node','scripts/engine-product/analyze-input-publication-gate.mjs',raw]),
      ('parts',['python','scripts/engine-product/analyze-target-resource-parts.py',str(folder)])]:run(f'analysis-{index}-{name}',cmd)
    r=read(raw);a=read(folder/'target-resource-analysis.json');instances=read(folder/'presentation-instances-analysis.json')
    assert r['retirement']==dict(checked=13,alive=[])and r['exit']==dict(code=0,signal=None)and len(r['inputs'])==120
    canceled={f['id']for f in instances['canceledFrames']};replaced=[row for row in a['rows']if row['instance']-1 in canceled]
    c.update(input=r['inputSummary'],targetMeanMs=a['elapsed']['meanMs'],matrixMeanMs=a['summary']['subcosts']['model_matrix']['meanMs'],matrixPrepared=[row['work']['model_matrices_prepared']for row in a['rows']],replacedTargets=[dict(index=row['index'],instance=row['instance'],prepared=row['work']['model_matrices_prepared'])for row in replaced],analysis=str(folder/'target-resource-analysis.json'))
before=(captures[0]['input']['p95UpperBoundMs']+captures[2]['input']['p95UpperBoundMs'])/2;after=captures[1]['input']['p95UpperBoundMs']
checks=dict(allWindowBudgets=all(c['input']['p95UpperBoundMs']<=100 for c in captures),latencyGuard=after<=before+5,nonzeroReplacedTarget=bool(captures[1]['replacedTargets']),noFullStableMatrixRebuild=all(n<=128 for n in captures[1]['matrixPrepared']))
decision='CANDIDATE_MEETS_WINDOW_GUARDS'if all(checks.values())else'DO_NOT_PROMOTE'
result=dict(identity='n08-cancel-numeric-window-comparison/1',status='MEASURED_COMPLETE_COMPARISON',productionChanged=False,qualification='NOT_RUN',decision=decision,checks=checks,baselineMeanP95Ms=before,candidateP95Ms=after,captures=captures,runs=runs,hashes=hashes)
write('result.json',result);print(json.dumps(dict(result=str(out/'result.json'),decision=decision,checks=checks,baselineMeanP95Ms=before,candidateP95Ms=after)),flush=True)
