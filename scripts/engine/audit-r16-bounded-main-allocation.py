"""Current bounded collector allocation provenance and raw-evidence audit."""
import hashlib,importlib.util,json,sys,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def source_text(p):
 with Path(p).open(encoding='utf-8',newline='') as f:return f.read()
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
gate_path=Path(sys.argv[1]).resolve();gate=read(gate_path);raw=Path(gate['cases'][0]['details']['output']);analysis_path=raw/'main-residency-analysis.json';analysis=read(analysis_path)
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs'] and len(gate['cases'])==1
hashes={}
for report in [gate,analysis]:
 for p,h in {**report['hashes'],**report.get('artifactHashes',{})}.items():
  p=str(Path(p).resolve());assert p not in hashes or hashes[p]==h;hashes[p]=h
for p in [Path(__file__),gate_path,analysis_path,ROOT/'docs/testing/R16-BOUNDED-MAIN-ALLOCATION-v1.json',ROOT/'scripts/engine/evaluate-r16-memory-lifecycle.py',ROOT/'artifacts/engine-functional/r16-bounded-main-allocation/run-p56cFS/collector-before-cross-drive-fix.mjs',ROOT/'artifacts/engine-functional/r16-bounded-main-allocation/run-p56cFS/failure.json']:hashes[str(p)]=sha(p)
def verify(item):p,h=item;assert sha(p)==h,p
with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(verify,hashes.items()))
for p in [raw/'auditor-before-newline-fix.py',raw/'auditor-failure.json']:hashes[str(p)]=sha(p)
spec=read(raw/'specialization.json');candidate=source_text(spec['candidate']);assert sha(spec['candidate'])==spec['candidateSha256']
for e in reversed(spec['edits']):
 assert candidate.count(e['after'])==1;candidate=candidate.replace(e['after'],e['before'])
assert candidate==source_text(spec['original']) and sha(spec['original'])==spec['originalSha256'] and spec['preservedAssertCalls']==40
cycles=read(raw/'cycles.json');observations=read(raw/'process-observations.json');assert len(cycles)==18 and len(observations)==37
loader=importlib.util.spec_from_file_location('memory_lifecycle',ROOT/'scripts/engine/evaluate-r16-memory-lifecycle.py');module=importlib.util.module_from_spec(loader);loader.loader.exec_module(module)
work=module.evaluate(cycles);assert work['observedResourceAndWorkChecks']=='PASS' and not work['failures']
for i,c in enumerate(cycles):assert c==read(raw/f'cycle-{i}.json')
for i,o in enumerate(observations):
 assert o['observation']==i and 1<=len(o['attempts'])<=3
 for j,a in enumerate(o['attempts']):assert a['attempt']==j and read(raw/f'process-observation-{i}-{j}.json')=={'observation':i,'label':o['label'],'sample':a}
 assert all(a['error'] for a in o['attempts'][:-1]) and not o['attempts'][-1]['error']
 if i:
  c=cycles[(i-1)//2];prefix='before' if i%2 else 'after';assert o['label']==f'{prefix}-close-{c["cycle"]}'
  assert json.loads(o['attempts'][-1]['stdout'])==c[prefix+'CloseTree']
captured=read(raw/'main-script-sources.json');scripts={r['scriptId']:r for r in captured['rows']};assert len(scripts)==captured['requested'] and len(scripts)<=512 and captured['totalBytes']<=67108864
for r in scripts.values():
 assert r['status']=='CAPTURED';p=raw/r['file'];assert sha(p)==r['sha256'] and p.stat().st_size==r['bytes']
profiles=[];prior=0
for i,cycle in enumerate([5,11,17]):
 profile=read(raw/f'main-allocations-{cycle}.json')['reply']['profile'];nodes={};stack=[profile['head']]
 while stack:
  n=stack.pop();assert n['id'] not in nodes and n['selfSize']>=0;nodes[n['id']]=n;stack.extend(n['children'])
  assert n['callFrame']['scriptId']=='0' or n['callFrame']['scriptId'] in scripts
 samples=profile['samples'];assert len({s['ordinal'] for s in samples})==len(samples) and all(s['nodeId'] in nodes for s in samples)
 a=analysis['profiles'][i];assert a['cycle']==cycle and a['unknownSamples']==0
 assert a['cumulativeTreeBytes']==sum(n['selfSize'] for n in nodes.values())==sum(r['bytes'] for r in a['bySource'])
 assert a['cumulativeSampleBytes']==sum(s['size'] for s in samples)
 assert a['windowBytes']==sum(s['size'] for s in samples if s['ordinal']>prior)==sum(r['bytes'] for r in a['windowBySource'])
 prior=max(s['ordinal'] for s in samples)
 profiles.append({'cycle':cycle,'samples':len(samples),'cumulativeBytes':a['cumulativeSampleBytes'],'windowBytes':a['windowBytes'],'topSources':a['windowBySource'][:8]})
gc=read(raw/'natural-gc.json');assert not gc['forced'] and gc['gcOverflow']==0 and len(gc['gcEvents'])==analysis['gcEvents']
assert len(analysis['heapAndGc'])==18
for a in analysis['heapAndGc']:
 actual=read(raw/f'main-spaces-{a["cycle"]}.json');assert a['spaces']==actual['spaces'] and a['to']==actual['at']
 assert sum(k['count'] for k in a['gcKinds'].values())==sum(a['from']<=e['startTime']<=a['to'] for e in gc['gcEvents'])
result={'identity':'r16-bounded-main-allocation-audit/1','status':'PASS_DIAGNOSTIC_EVIDENCE','cycles':18,'frames':2160,'ticks':sum(c['committedTicks'] for c in cycles),'audioStartStopPairs':576,'processObservations':37,'preservedAssertions':40,'profiles':profiles,'capturedScripts':len(scripts),'naturalGcEvents':len(gc['gcEvents']),'gate':str(gate_path),'analysis':str(analysis_path),'hashes':hashes,'qualification':'NOT_RUN','formalAdmission':False,'scope':'Current bounded collector allocation attribution only; not retained-object, RSS, leak, GPU, calibrated trend or complete qualification evidence.'}
out=Path(tempfile.mkdtemp(prefix='audit-',dir=ROOT/'artifacts/engine-functional/r16-bounded-main-allocation'));path=out/'result.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'path':str(path),'sha256':sha(path),'bindings':len(hashes),**{k:result[k] for k in ['status','cycles','frames','ticks','capturedScripts','naturalGcEvents','profiles']}},ensure_ascii=False))
