"""Close the exact product switch change against original lifecycle workload and budget."""
import hashlib,json,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='adoption-',dir=ROOT/'artifacts/engine-functional/r16-gpu-info-retry'))
bindings={}
def bind(p,h=None):
    p=ROOT/p
    with p.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or value==h,str(p)
    bindings[str(p)]=value
    return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
spec=read('docs/testing/R16-GPU-INFO-ADOPTION.json')
old=bind(spec['baselineMain'],spec['baselineMainSha256']).read_text(encoding='utf8')
current=bind('studio/electron/main.ts').read_text(encoding='utf8')
assert old.count(spec['anchor'])==1 and current.count(spec['addition'])==1
assert old.replace(spec['anchor'],spec['addition']+spec['anchor'],1)==current
audit=read(spec['audit']);assert audit['status']=='PASS'
for p,h in audit['hashes'].items():
    if Path(p).resolve()==(ROOT/'studio/electron/main.ts').resolve():bind(spec['baselineMain'],h)
    else:bind(p,h)
gate=read(sys.argv[1]);assert not gate['changedInputs'] and not gate['skips']
assert len(gate['cases'])==2 and gate['cases'][0]['status']=='PASS'
for p,h in (gate['hashes']|gate['artifactHashes']).items():bind(p,h)
original=read(spec['originalLongBaseline']);assert original['status']=='FAIL'
driver='scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts'
assert original['hashes'][driver]==gate['hashes'][driver]
scope_audit=read(sys.argv[2]);assert scope_audit['status']=='PASS'
assert len(scope_audit['cases'])==5 and all(c['status']=='PASS' for c in scope_audit['cases'])
for p,h in scope_audit['hashes'].items():bind(p,h)
raw=Path(gate['cases'][0]['details']['receipt']).parent
compiled=bind(raw/'app/dist/electron/main/main.js').read_text(encoding='utf8')
assert 'disable-gpu-process-for-dx12-info-collection' in compiled
cycles=read(raw/'cycles.json');assert len(cycles)==30
result=read(raw/'workbench-result.json');assert result['status']=='PASS' and not result['errors']
warm=cycles[0]['afterCloseTree'];identity=lambda p:(p['pid'],p['birthFileTime100ns'])
warm_by={identity(p):p for p in warm['processes']}
growth=[];roles={};total_ticks=0
for i,c in enumerate(cycles):
    assert c['cycle']==i and len(c['frames'])==c['completedFrames']==120
    assert len({f['captureSha256'] for f in c['frames']})==120
    assert c['lastTick']-c['firstTick']==c['committedTicks']>=120
    total_ticks+=c['committedTicks']
    assert c['audioReady']['liveCursors']==32 and c['audioClosed']['liveCursors']==0
    assert c['audioClosed']['starts']==c['audioClosed']['stops']==32*(i+1)
    t=c['afterCloseTree'];assert t['status']=='MEASURED' and t['rootBirth']==warm['rootBirth']
    assert t['rssBytes']==sum(p['rssBytes'] for p in t['processes'])
    growth.append((t['rssBytes']-warm['rssBytes'])/1048576)
for label,index in [('peak',growth.index(max(growth))),('final',29)]:
    c=cycles[index];now_by={identity(p):p for p in c['afterCloseTree']['processes']};rows=[]
    for key in sorted(warm_by.keys()|now_by.keys()):
        before=warm_by.get(key);after=now_by.get(key)
        metric=next((m for m in c['afterClose'] if m['pid']==key[0] and abs((int(key[1])-116444736000000000)/10000-m['creationTime'])<0.01),None)
        rows.append({'pid':key[0],'birth':key[1],'role':metric['type'] if metric else 'UNCONFIRMED_NO_MATCHING_APP_METRIC','beforeRssBytes':before['rssBytes'] if before else 0,'afterRssBytes':after['rssBytes'] if after else 0,'rssGrowthMiB':((after['rssBytes'] if after else 0)-(before['rssBytes'] if before else 0))/1048576})
    assert sum(r['rssGrowthMiB'] for r in rows)==growth[index]
    roles[label]={'cycle':index,'rows':rows,'mainAfterClose':c['afterCloseMain'],'rendererHeap':c['rendererHeap']}
memory_pass=all(x<=32 for x in growth);close_pass=all(c['closeMs']<=2000 for c in cycles)
assert (gate['cases'][1]['status']=='PASS')==(memory_pass and close_pass)
bind(__file__)
r={'identity':'r16-gpu-info-adoption/1','status':'PASS','productChange':'Only Windows pre-ready optional-info switch; all other main source unchanged','currentLifecycle':sys.argv[1],'originalLifecycleAudit':sys.argv[2],'candidateAudit':spec['audit'],'originalGateStatus':gate['status'],'cycles':30,'frames':3600,'committedTicks':total_ticks,'audioPairs':960,'memoryPass':memory_pass,'closePass':close_pass,'peakGrowthMiB':max(growth),'finalGrowthMiB':growth[-1],'overBudgetCycles':sum(x>32 for x in growth),'maximumCloseMs':max(c['closeMs'] for c in cycles),'growthMiB':growth,'roleAttribution':roles,'qualification':'NOT_RUN','limits':'Audit PASS verifies exact source delta and original current workload/verdict. Optional GPU information change does not establish continuous child-process absence, improved statistics, memory qualification or full R16 qualification. Prior failures and retry unknown interval retained.','hashes':bindings}
(OUT/'result.json').write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:r[k] for k in ['status','originalGateStatus','peakGrowthMiB','finalGrowthMiB','overBudgetCycles','committedTicks']}|{'path':str(OUT/'result.json')}))
