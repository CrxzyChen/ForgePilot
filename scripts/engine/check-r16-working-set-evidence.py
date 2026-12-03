"""Audit raw resident-page descriptors and derive explicit region-type summaries."""
import hashlib,json,struct,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];gate_path=Path(sys.argv[1])
base=ROOT/'artifacts/engine-functional/r16-working-set-regions';out=Path(tempfile.mkdtemp(prefix='evidence-',dir=base));bindings={};cases=[]
def bind(p,h=None):
    p=ROOT/p
    with p.open('rb') as f:d=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or h==d,str(p)
    bindings[str(p)]=d;return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
g=read(gate_path);folder=Path(g['cases'][0]['details']['output']);observations=read(folder/'working-set-observations.json');summary=[]
def source_workload():
    assert g['status']=='PASS' and g['failures']==g['skips']==g['changedInputs']==[]
    for p,h in {**g['hashes'],**g['artifactHashes']}.items():bind(p,h)
    specialization=read(folder/'specialization.json');original=bind(specialization['original'],specialization['originalSha256']).read_text(encoding='utf8')
    for edit in specialization['edits']:
        assert original.count(edit['before'])==1;original=original.replace(edit['before'],edit['after'],1)
    assert original==bind(specialization['candidate'],specialization['candidateSha256']).read_text(encoding='utf8') and not specialization['productChange']
    rows=read(folder/'cycles.json');result=read(folder/'workbench-result.json');assert len(rows)==len(observations)==result['cycles'] and len(rows) in [6,30]
    assert result['status']=='PASS' and result['errors']==result['consoleErrors']==[]
    warm=rows[0]['afterCloseTree'];ticks=0
    for i,r in enumerate(rows):
        assert r['cycle']==i and r['completedFrames']==len(r['frames'])==120 and len({f['captureSha256'] for f in r['frames']})==120
        assert r['committedTicks']==r['lastTick']-r['firstTick']>=120;ticks+=r['committedTicks']
        assert r['audioClosed']['starts']==r['audioClosed']['stops']==(i+1)*32 and r['audioClosed']['contexts']==[] and r['audioClosed']['liveCursors']==0
        tree=r['afterCloseTree'];assert tree['status']=='MEASURED' and (tree['rootPid'],tree['rootBirth'])==(warm['rootPid'],warm['rootBirth'])
        assert tree['rssBytes']==sum(p['rssBytes'] for p in tree['processes'])
    return {'cycles':len(rows),'frames':len(rows)*120,'ticks':ticks,'audioPairs':len(rows)*32,'qualification':'NOT_RUN'}
def page_partition():
    total=0;uncertain=0;max_ms=0
    for i,observation in enumerate(observations):
        assert observation['cycle']==i;data=read(observation['observed']['result']);assert data['status']=='MEASURED' and data['pageBytes']==4096
        tree=read(Path(observation['observed']['result']).parent/'tree.json');assert tree['status']=='MEASURED' and data['rootBirth']==tree['rootBirth'] and data['rootPid']==tree['rootPid']
        owners={p['pid']:p for p in tree['processes']};assert {p['pid'] for p in data['processes']}==set(owners) and data['excludedObserverPid'] not in owners
        metrics={p['pid']:p for p in observation['metrics']};processes=[]
        for p in data['processes']:
            assert p['status']=='MEASURED' and p['birth']==owners[p['pid']]['birthFileTime100ns']
            raw=bind(p['rawPages'],p['rawSha256']).read_bytes();values=sorted((v[0] for v in struct.iter_unpack('<Q',raw)),key=lambda v:v>>12)
            assert len(values)==p['pageCount'] and len({v>>12 for v in values})==len(values) and p['residentBytes']==len(values)*4096
            assert int(p['beforeUnixNs'])<=int(p['before']['atUnixNs'])<=int(p['queryAttempts'][-1]['beforeUnixNs'])<=int(p['queryAttempts'][-1]['afterUnixNs'])<=int(p['after']['atUnixNs'])<=int(p['afterUnixNs'])
            assert p['queryAttempts'][-1]['error']==0 and p['queryAttempts'][-1]['count']==len(values)
            offset=0;totals={};images={};regions=[]
            for r in p['regions']:
                blocks=values[offset:offset+r['pages']];offset+=r['pages'];assert len(blocks)==r['pages']
                assert all(int(r['base'],16)<=v&~4095<int(r['base'],16)+r['size'] for v in blocks)
                assert r['sharablePages']==sum((v>>8)&1 for v in blocks)
                assert r['shareCounts']==[sum(((v>>5)&7)==n for v in blocks) for n in range(8)]
                assert r['workingSetProtectionCounts']==[sum((v&31)==n for v in blocks) for n in range(32)]
                kind={0x20000:'MEM_PRIVATE',0x40000:'MEM_MAPPED',0x1000000:'MEM_IMAGE'}.get(r['kind'],'UNKNOWN') if r['state']==0x1000 else 'NONCOMMITTED_OR_CHANGED'
                bucket=totals.setdefault(kind,{'bytes':0,'sharableBytes':0,'shareCountGreaterThanOneBytes':0});bucket['bytes']+=r['pages']*4096;bucket['sharableBytes']+=r['sharablePages']*4096;bucket['shareCountGreaterThanOneBytes']+=sum(r['shareCounts'][2:])*4096
                if kind in ['UNKNOWN','NONCOMMITTED_OR_CHANGED']:uncertain+=r['pages']
                name=r.get('mappedFile')
                if name:images[name]=images.get(name,0)+r['pages']*4096
                regions.append({'base':r['base'],'allocationBase':r.get('allocationBase'),'kind':kind,'residentBytes':r['pages']*4096,'sharableBytes':r['sharablePages']*4096,'mappedFile':name})
            assert offset==len(values) and sum(v['bytes'] for v in totals.values())==p['residentBytes'];total+=len(values)
            role=metrics.get(p['pid'],{});label=role.get('type',p['name'])
            if role:assert abs(int(p['birth'])/10000-11644473600000-role['creationTime'])<2
            elapsed=(int(p['afterUnixNs'])-int(p['beforeUnixNs']))/1e6;max_ms=max(max_ms,elapsed)
            processes.append({'pid':p['pid'],'birth':p['birth'],'role':label,'service':role.get('serviceName'),'residentBytes':p['residentBytes'],'totals':totals,'mappedFiles':images,'largestRegions':sorted(regions,key=lambda r:r['residentBytes'],reverse=True)[:20],'queryMs':elapsed,'separateCounters':{'before':p['before'],'after':p['after']}})
        summary.append({'cycle':i+1,'dpi':observation['geometry']['dpi'],'processes':processes,'observerMs':observation['afterMs']-observation['beforeMs']})
    return {'boundaries':len(summary),'rawPages':total,'unknownOrNoncommittedPages':uncertain,'maxProcessMetadataQueryMs':max_ms,'limits':'Each descriptor counted once; region mapping is sequential, no atomicity or unique physical-RAM claim.'}
def capability():
    good=read(base/'capability-0ez8u_r8/result.json');assert good['status']=='PASS' and len(good['cases'])==4
    for p,h in good['hashes'].items():bind(p,h)
    bad_path=base/'capability-9bn1gssm/result.json';bad=read(bad_path);assert bad['status']=='FAIL' and 'len(observed' in bad['cases'][0]['error']
    for p,h in bad['hashes'].items():
        bind(bad_path.parent/'original-capability.py' if p.replace('\\','/').endswith('scripts/engine/check-r16-working-set-capability.py') else p,h)
    return {'cases':4,'originalToolFailurePreserved':str(bad_path),'correction':'An actual owned conhost child is retained. Root fixture ranges are checked on its birth-verified root, not inferred from a one-process assumption.'}
for name,fn in [('exact-source-and-original-workload',source_workload),('raw-pages-region-types-sharing-and-identities',page_partition),('neutral-capability-and-preserved-failure',capability)]:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
comparisons=[]
if len(summary)==len(observations):
    for a,b in zip(range(3),range(len(summary)-3,len(summary))):
        assert summary[a]['dpi']==summary[b]['dpi']
        first={p['pid']:p for p in summary[a]['processes']}
        for last in summary[b]['processes']:
            if last['pid'] not in first:continue
            prior=first[last['pid']];assert prior['birth']==last['birth']
            comparisons.append({'role':last['role'],'service':last['service'],'pid':last['pid'],'fromCycle':a+1,'toCycle':b+1,'dpi':summary[a]['dpi'],'residentDeltaMiB':(last['residentBytes']-prior['residentBytes'])/1048576,'typeDeltaMiB':{k:(last['totals'].get(k,{}).get('bytes',0)-prior['totals'].get(k,{}).get('bytes',0))/1048576 for k in prior['totals'].keys()|last['totals'].keys()},'mappedFileDeltaMiB':{k:(last['mappedFiles'].get(k,0)-prior['mappedFiles'].get(k,0))/1048576 for k in prior['mappedFiles'].keys()|last['mappedFiles'].keys()}})
analysis=folder/'working-set-analysis.json';analysis.write_text(json.dumps({'status':'ANALYZED','qualification':'NOT_RUN','samples':summary,'sameDprComparisons':comparisons,'limits':'Metadata-only sequential snapshots, no unique physical-memory sum or leak conclusion.'},indent=2)+'\n',encoding='utf8');bind(analysis);bind(Path(__file__))
result={'identity':'r16-working-set-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'analysis':str(analysis),'hashes':bindings,'qualification':'NOT_RUN','limits':'Integrity and attribution only; original memory qualification stays unchanged.'}
(out/'result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(result['status'],out/'result.json');sys.exit(0 if result['status']=='PASS' else 1)
