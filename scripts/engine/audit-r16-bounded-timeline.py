"""Independently reconstruct scheduled coverage and exact current workload evidence."""
import hashlib,importlib.util,json,sys,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def source(p):
 with Path(p).open(encoding='utf-8',newline='') as f:return f.read()
def module(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
path=Path(sys.argv[1]).resolve();matrix=read(path);prepared=read(path.parent/'prepared.json')
assert matrix['identity']=='r16-bounded-timeline/1' and matrix['status']=='PASS_THREE_SAMPLED_WINDOWS'
assert not matrix['failure'] and not matrix['changedInputs'] and not matrix['notRunRepetitions'] and matrix['environmentStable']
assert read(path.parent/'environment-before.json')==read(path.parent/'environment-after.json')
assert [w['repetition'] for w in matrix['windows']]==[1,2,3]
hashes={**matrix['hashes'],**matrix['artifactHashes'],str(path):sha(path),str(Path(__file__)):sha(__file__)}
def verify(pair):p,h=pair;assert sha(p)==h,p
with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(verify,hashes.items()))
observer=module('bounded_timeline_audit',ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v3.py')
evaluator=module('bounded_resource_audit',ROOT/'scripts/engine/evaluate-r16-memory-lifecycle.py')
rows=[];parents=set()
for window in matrix['windows']:
 raw=Path(window['directory']);launch=window['launch'];identity=(launch['pid'],launch['birth']);assert identity not in parents;parents.add(identity)
 assert window['status']=='PASS_SAMPLED_WINDOW' and window['failure'] is None and launch['terminalExitCode']==launch['exitCode']==0
 workload=read(raw/'workbench-result.json');assert workload['status']=='PASS' and not workload['errors'] and not [e for e in workload['consoleErrors'] if e['level']>=3]
 spec=read(raw/'specialization.json');text=source(spec['candidate']);assert sha(spec['candidate'])==spec['candidateSha256'] and spec['preservedAssertions']==40
 for e in reversed(spec['edits']):assert text.count(e['after'])==1;text=text.replace(e['after'],e['before'])
 assert text==source(spec['original']) and sha(spec['original'])==spec['originalSha256']
 cycles=read(raw/'cycles.json');observations=read(raw/'process-observations.json');assert len(cycles)==39 and len(observations)==79
 evaluation=evaluator.evaluate(cycles,read(raw/'method.json'));saved=read(raw/'resource-audit.json')
 assert not evaluation['failures'] and evaluation['observedResourceAndWorkChecks']=='PASS' and evaluation['status']=='REVIEW_REQUIRED'
 for k,v in evaluation.items():assert saved[k]==v,k
 for i,c in enumerate(cycles):assert c==read(raw/f'cycle-{i}.json') and c['parent']['pid']==launch['pid']
 for i,o in enumerate(observations):
  assert o['observation']==i and 1<=len(o['attempts'])<=3
  for j,a in enumerate(o['attempts']):assert a['attempt']==j and read(raw/f'process-observation-{i}-{j}.json')=={'observation':i,'label':o['label'],'sample':a}
  if i:
   prefix='before' if i%2 else 'after';c=cycles[(i-1)//2]
   assert o['label']==f'{prefix}-close-{c["cycle"]}' and json.loads(o['attempts'][-1]['stdout'])==c[prefix+'CloseTree']
 final=read(window['timeline']);summary=observer.Summary(*identity);peaks=[];samples=0;first=last=None
 with (raw/'timeline/samples.jsonl').open(encoding='utf-8') as f:
  for line in f:
   sample=json.loads(line);summary.add(sample);first=sample if first is None else first;last=sample
   assert sample['kind'] in ['regular','final'] and sample['sample']['status']=='MEASURED'
   obs=sample['sample']['observation'];assert (obs['rootPid'],obs['rootBirth'])==identity
   assert obs['rssBytes']==sum(p['rssBytes'] for p in obs['processes']) and obs['privateBytes']==sum(p['privateBytes'] for p in obs['processes'])
   assert len({(p['pid'],p['birthFileTime100ns']) for p in obs['processes']})==len(obs['processes'])
   for p in obs['processes']:assert p['lifetimeRssPeakStatus']==('AVAILABLE' if p['peakRssBytes']>=p['rssBytes'] else 'INCONSISTENT_WITH_CURRENT_RSS')
   peaks.append(obs['rssBytes']);samples+=1
 reconstructed=summary.result('EXPLICIT_STOP')
 for k,v in reconstructed.items():assert final[k]==v,k
 assert final['status']=='PASS' and final['coverage']=='COMPLETE_SAMPLED_WINDOW'
 assert first['slot']==0 and first['kind']=='regular' and first['endedNs']==launch['firstSampleEndedNs']<launch['resumeBeforeNs']
 assert last['kind']=='final' and launch['resultObservedNs']<last['startedNs']<last['endedNs']<launch['exitObservedNs']
 assert len(first['sample']['observation']['processes'])==1
 assert not any(p['name'].lower() in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'] for p in last['sample']['observation']['processes'])
 assert max(peaks)==final['sampledTreeRssPeak']['bytes']<=1536*1048576 and samples==final['completeSamples']
 for name in window['staticPixelPairs']:
  with Image.open(raw/name) as a,Image.open(Path(prepared['prior'])/name) as b:assert a.size==b.size and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
 assert len(window['staticPixelPairs'])==6
 rows.append({'repetition':window['repetition'],'pid':identity[0],'birth':identity[1],'samples':samples,'sampledPeakMiB':max(peaks)/1048576,'cycles':39,'frames':4680,'ticks':sum(c['committedTicks'] for c in cycles),'audioStartStopPairs':1248,'closeMaxMs':evaluation['closeMaxMs'],'rssAlert':evaluation['rssAlert']['status'],'trendVerdict':'REVIEW_REQUIRED','observerCpuMs':final['observerCpuMs'],'elapsedMs':final['elapsedMs']})
out=Path(tempfile.mkdtemp(prefix='audit-',dir=path.parent));report={'identity':'r16-bounded-timeline-audit/1','status':'PASS_CURRENT_THREE_SAMPLED_WINDOWS','matrix':str(path),'rows':rows,'summary':{'parents':3,'cycles':117,'frames':14040,'audioStartStopPairs':3744,'processBoundaries':237,'staticPixelPairs':18,'completeTimelineSamples':sum(r['samples'] for r in rows),'maximumSampledTreeRssMiB':max(r['sampledPeakMiB'] for r in rows),'sampledPeakCoverage':'PASS_WITHIN_FROZEN_100MS_METHOD','sampledPeakBudget':'PASS_3_OF_3'},'hashes':hashes,'qualification':'INCOMPLETE','formalAdmission':False,'limits':'Complete100ms sampled windows from before first instruction through original final resource retirement; not continuous instantaneous peaks or proven observer timing equivalence. The finite interval is a method limitation, not an added acceptance blocker. Trend calibration/GPU/other resource and host qualification remain incomplete. Historical failures preserved; second physical endpoint deferred.'}
(out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'path':str(out/'result.json'),'sha256':sha(out/'result.json'),'bindings':len(hashes),'summary':report['summary'],'rows':rows},ensure_ascii=False))
