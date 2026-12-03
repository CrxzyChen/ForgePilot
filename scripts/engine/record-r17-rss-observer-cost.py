"""Reconcile complete semantic replies and birth-bound native RSS windows."""
import ast
import copy
import hashlib
import json
import math
import sys
import tempfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
digest=lambda s:hashlib.sha256(s.encode('utf-8')).hexdigest()
rss_profile=read(ROOT/'docs/testing/R17-RSS-OBSERVER-COST-v1.json')
profile=read(ROOT/rss_profile['actorProfile'])
original=(ROOT/profile['originalActor']).read_bytes().decode('utf-8')
put_source=original[original.index('const put = (name, value)'):original.index('const preactor = put(')]
group_source=original[original.index('function groups() {'):original.index('const transcript = join(out,')]
order=[('cold','runtime.sdk.describe',0)]+[(phase,category,i) for phase,count in [('warm',8),('measured',100)] for i in range(count) for category in profile['categories']]
validator=ROOT/'scripts/engine/record-r17-sample-persistence-cost.py'
functions=[n for n in ast.parse(validator.read_text(encoding='utf-8')).body if isinstance(n,ast.FunctionDef) and n.name in ['statistics','validate']]
assert len(functions)==2
exec(compile(ast.Module(body=functions,type_ignores=[]),str(validator),'exec'))

def validate_memory(report,raw,derived,events):
    assert report['status']=='RECORDED' and report['wrapperExitCode']==0
    assert len(raw)==len(derived)>=2
    assert raw[0]['phase']=='baseline' and raw[-1]['phase']=='retirement'
    assert sum(r['phase']=='baseline' for r in raw)==1
    launches=[e for e in events if e['kind']=='mcp-spawn'];closes=[e for e in events if e['kind']=='mcp-close']
    assert len(launches)==len(closes)==1 and closes[0]['pid']==launches[0]['pid'] and closes[0]['code']==0 and closes[0]['signal'] is None
    owner=report['owner'];known=set();roots={};controls={};owners={};peak_tree=0;peak_actor=0;read_costs=[];previous_end=-1
    assert [m['phase'] for m in report['messages']]==['observer-actor-ready','observer-actor-done']
    assert all(m['pid']==owner['pid'] for m in report['messages']) and report['messages'][-1]['exitCode']==0
    interval=rss_profile['limits']['intervalMs']*1_000_000
    work=[r for r in raw if r['phase']=='workload']
    assert bool(work)==(report['rssMode']=='on')
    assert [r['slot'] for r in work]==sorted({r['slot'] for r in work})
    required_missing=set(range(work[-1]['slot']+1))-{r['slot'] for r in work} if work else set()
    declared_missing=set()
    for skip in report['coverage']['skips']:
        assert skip['count']>0
        values=set(range(skip['firstSlot'],skip['firstSlot']+skip['count']))
        assert not values&declared_missing;declared_missing|=values
    if work:
        assert required_missing=={s for s in declared_missing if s<=work[-1]['slot']}
        assert not declared_missing&{r['slot'] for r in work}
        assert all(s<=(report['workloadEndedNs']-report['workloadStartedNs'])//interval for s in declared_missing)
    else:assert not declared_missing
    assert report['coverage']==dict(workloadSamples=len(work),unavailable=[r['slot'] for r in work if r['sample']['status']!='MEASURED'],late=[r['slot'] for r in work if r['startedNs']-r['dueNs']>interval],overlong=[r['slot'] for r in work if r['endedNs']-r['startedNs']>interval],skips=report['coverage']['skips'])
    for raw_row,row in zip(raw,derived):
        assert raw_row=={k:v for k,v in row.items() if k!='product'}
        assert row['phase'] in ['baseline','workload','retirement']
        assert previous_end<=row['startedNs']<=row['endedNs'];previous_end=row['endedNs']
        if row['phase']=='workload':assert row['dueNs']==report['workloadStartedNs']+row['slot']*interval
        if row['sample']['status']!='MEASURED':continue
        s=row['sample']['observation']
        assert s['version']=='owned-process-native-snapshot/2'
        assert (s['rootPid'],s['rootBirth'],s['excludedObserverPid'])==(owner['pid'],owner['birth'],owner['pythonObserverPid'])
        assert int(s['beforeUnixNs'])<=int(s['afterUnixNs']) and 1<=s['queryAttempts']<=8 and 256<=s['snapshotBytes']<=32*1024*1024
        assert 0<=s['observerMs']<=(row['endedNs']-row['startedNs'])/1e6
        live={f"{p['pid']}:{p['birthFileTime100ns']}":p for p in s['processes']}
        assert len(live)==len(s['processes'])<=128
        assert f"{owner['pid']}:{owner['birth']}" in live
        assert all(p['pid']!=owner['pythonObserverPid'] and int(p['birthFileTime100ns'])>0 for p in live.values())
        for p in live.values():
            assert all(type(p[k]) is int and p[k]>=0 for k in ['rssBytes','privateBytes','peakRssBytes'])
            assert p['lifetimeRssPeakStatus']==('AVAILABLE' if p['peakRssBytes']>=p['rssBytes'] else 'INCONSISTENT_WITH_CURRENT_RSS')
        assert s['rssBytes']==sum(p['rssBytes'] for p in live.values()) and s['privateBytes']==sum(p['privateBytes'] for p in live.values())
        read_costs.append(s['observerMs']);peak_actor=max(peak_actor,s['rssBytes'])
        for e in launches:
            for key,p in live.items():
                birth_ms=(int(p['birthFileTime100ns'])-116444736000000000)/10000
                if p['pid']==e['pid'] and e['beforeUnixMs']-1<=birth_ms<=e['afterUnixMs']+1:
                    assert p['parent']==owner['pid']
                    assert p['name'].lower()==Path(e['executable']).name.lower()
                    roots[key]=dict(**e,birth=p['birthFileTime100ns']);known.add(key)
        for key,p in live.items():
            if key in roots and report['entry']=='source-mcp':
                assert p['name'].lower()=='node.exe';controls[key]=dict(pid=p['pid'],birth=p['birthFileTime100ns'],name=p['name'])
            if report['entry']=='packaged-mcp' and p['name'].lower()=='electron.exe' and any(p['parent']==r['pid'] and int(p['birthFileTime100ns'])>=int(r['birth']) for r in roots.values()):
                controls[key]=dict(pid=p['pid'],birth=p['birthFileTime100ns'],name=p['name'])
        for _ in range(128):
            added={k for k,p in live.items() if k not in known and any(pk in known and pp['pid']==p['parent'] and int(pp['birthFileTime100ns'])<=int(p['birthFileTime100ns']) for pk,pp in live.items())}
            if not added:break
            known|=added
        product={k:p for k,p in live.items() if k in known}
        assert row['product']==dict(keys=list(product),rssBytes=sum(p['rssBytes'] for p in product.values()),privateBytes=sum(p['privateBytes'] for p in product.values()))
        peak_tree=max(peak_tree,row['product']['rssBytes'])
        for key,p in product.items():
            o=owners.setdefault(key,dict(pid=p['pid'],birth=p['birthFileTime100ns'],parent=p['parent'],name=p['name'],rssPeak=0,privatePeak=0,lifetimePeak=0,firstPhase=row['phase'],lastPhase=row['phase']))
            o['rssPeak']=max(o['rssPeak'],p['rssBytes']);o['privatePeak']=max(o['privatePeak'],p['privateBytes']);o['lastPhase']=row['phase']
            if p['lifetimeRssPeakStatus']!='AVAILABLE':o['lifetimePeak']=None
            elif o['lifetimePeak'] is not None:o['lifetimePeak']=max(o['lifetimePeak'],p['peakRssBytes'])
    assert report['roots']==roots and report['owners']==owners and report['observedProductKeys']==sorted(known)
    assert report['controls']=={k:{**v,**owners[k]} for k,v in controls.items()}
    expected_retirement='OBSERVED_OWNERS_RETIRED' if report['rssMode']=='on' else 'OFF_NO_WORKLOAD_MEMORY_COVERAGE'
    assert report['retirement']['status']==expected_retirement and 0<=report['retirement']['elapsedMs']<=rss_profile['limits']['retirementDeadlineMs']
    retirement_rows=[r for r in raw if r['phase']=='retirement']
    assert (retirement_rows[-1]['endedNs']-retirement_rows[0]['dueNs'])/1e6<=report['retirement']['elapsedMs']
    assert derived[-1]['sample']['status']=='MEASURED' and derived[-1]['product']==dict(keys=[],rssBytes=0,privateBytes=0)
    if report['rssMode']=='on':assert len(roots)==len(controls)==1
    scope=report['controlPeakScope'];assert scope['limitBytes']==1073741824
    assert scope['status']==('RECORDED' if report['rssMode']=='on' else 'NOT_RUN')
    assert scope['sampledWithinLimit']==(all(owners[k]['rssPeak']<=1073741824 for k in controls) if report['rssMode']=='on' else None)
    assert report['observerCpuMs']>=0 and report['elapsedMs']>0
    peak_assessment={k:dict(sampled='WITHIN_LIMIT' if v['rssPeak']<=1073741824 else 'EXCEEDS_LIMIT',lifetime='UNAVAILABLE' if v['lifetimePeak'] is None else 'WITHIN_LIMIT' if v['lifetimePeak']<=1073741824 else 'EXCEEDS_LIMIT') for k,v in report['controls'].items()} if work else {}
    return dict(samples=len(raw),workloadSamples=len(work),coverage='NOT_RUN' if not work else 'INCOMPLETE' if any(report['coverage'][k] for k in ['unavailable','late','overlong','skips']) else 'COMPLETE_SAMPLED_WINDOW',
                sampledProductTreePeakRssBytes=peak_tree if work else None,sampledOwnedActorTreePeakRssBytes=peak_actor if work else None,
                nativeReadMs=statistics(read_costs),controls=report['controls'],controlPeakAssessment=peak_assessment,observedProductOwners=len(known),observerCpuMs=report['observerCpuMs'],elapsedMs=report['elapsedMs'],retirement=report['retirement'])

if __name__=='__main__':
    gate_path=(ROOT/sys.argv[1]).resolve();gate=read(gate_path)
    assert gate['status']=='PASS' and len(gate['cases'])==36 and gate['failures']==gate['skips']==gate['changedInputs']==[]
    bindings={str(gate_path):sha(gate_path),str(validator):sha(validator),str(Path(__file__).resolve()):sha(__file__)}
    for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():
        path=(ROOT/p).resolve();assert sha(path)==h,str(path);bindings[str(path)]=h
    expected=[]
    for rep in rss_profile['repetitions']:
        for ei,entry in enumerate(rss_profile['entries']):
            for pi,preset in enumerate(rss_profile['presets']):
                modes=rss_profile['rssModes'] if (rep+ei+pi)%2==0 else list(reversed(rss_profile['rssModes']))
                expected.extend(f'{rep}-{entry}-{preset}-{mode}' for mode in modes)
    assert [c['id'] for c in gate['cases']]==expected and all(c['status']=='PASS' for c in gate['cases'])
    raw_root=Path(next(p for p in gate['artifactHashes'] if p.endswith('-process.json'))).parent
    oracle_gate=read(ROOT/rss_profile['oracle']);oracle_path=next(p for p in oracle_gate['artifactHashes'] if p.endswith('observations.json'))
    assert sha(oracle_path)==oracle_gate['artifactHashes'][oracle_path]
    oracle={r['preset']:[h['sha256'] for h in r['first']['hashes']] for r in read(oracle_path) if r.get('first')}
    memory_results=[];groups=[];sessions=[];descriptors={};examples={};total_wire_bytes=0
    for label in expected:
        job_path=raw_root/(label+'-job.json');job=read(job_path);row=read(job['observation']);saved=read(row['samplePath'])
        validate(row,saved);assert row['capture']=='sync' and all(row[k]==v for k,v in job.items())
        process=read(raw_root/(label+'-process.json'));assert process['exitCode']==0 and process['args']==['-X','utf8',str(ROOT/rss_profile['driver']),str(job_path)]
        directory=Path(job['directory']);report=read(directory/'memory-result.json')
        assert all(report[k]==job[k] for k in ['label','rssMode','entry','preset','repetition'])
        assert report['owner']['pid']==row['observerPid'] and report['owner']['pythonObserverPid']==process['pid']
        assert report['actorObservation']==dict(path=job['observation'],sha256=sha(job['observation']))
        for p,h in report['artifacts'].items():assert sha(p)==h and bindings[str(Path(p))]==h
        raw=[json.loads(line) for line in (directory/'memory.jsonl').read_text(encoding='utf-8').splitlines()]
        derived=read(directory/'derived-memory.json');events=[json.loads(line) for line in (directory/'process-events.jsonl').read_text(encoding='utf-8').splitlines()]
        summary=validate_memory(report,raw,derived,events)
        memory_results.append(dict(label=label,entry=job['entry'],preset=job['preset'],rssMode=job['rssMode'],repetition=job['repetition'],**summary))
        examples.setdefault(job['rssMode'],(report,raw,derived,events))
        if job['entry']=='packaged-mcp' and job['rssMode']=='on':examples.setdefault('packaged-on',(report,raw,derived,events))
        assert sha(row['transcript'])==row['transcriptSha256'] and sha(row['samplePath'])==row['sampleSha256']
        launch=read(row['transcript']+'-launch.json');assert launch['mode']==job['entry'] and launch['launch']['cwd']==job['root']
        lines=Path(row['transcript']).read_bytes().splitlines(keepends=True);assert len(lines)==325
        byte_count=sum(len(line) for line in lines);assert byte_count==sum(s['bytes'] for s in saved['samples'])<=profile['observerWireBytesPerProcess'];total_wire_bytes+=byte_count
        replay_ids=[]
        for line,sample in zip(lines,saved['samples']):
            reply=json.loads(line);assert reply['id']==sample['requestId'] and not reply['result'].get('isError',False)
            value=reply['result']['structuredContent'];assert len(line)==sample['bytes'] and digest(json.dumps(value,ensure_ascii=False,separators=(',',':')))==sample['valueSha256']
            if sample['category']=='replay.run':
                assert value['status']=='completed' and value['passed'] is True and value['comparison']=='CHECKED' and value['tick']==24 and value['fullHistoryRetained']==0
                assert [h['sha256'] for h in value['hashes']]==oracle[job['preset']]==row['expected'] and all(h['matched'] is True for h in value['hashes'])
                replay_ids.append(value['sessionId'])
            else:
                key=(job['preset'],sample['category']);descriptors.setdefault(key,value);assert descriptors[key]==value
                if sample['category']=='runtime.sdk.describe':assert value['state']=='selection-checked' and value['implementation']=='partial' and value['qualification']=='NOT_EVALUATED' and value['evidence']['status']=='NOT_BOUND'
                else:assert all(any(c['type']==t for c in value) for t in row['selectedTypes'])
        assert replay_ids==saved['distinctReplaySessions'];sessions.extend(replay_ids)
        for p,h in row['sourceHashes'].items():assert sha(Path(row['root'])/p)==h and bindings[str(Path(row['root'])/p)]==h
        for g in row['groups']:
            if g['phase']=='measured':
                trace=[t for t in row['trace'] if t['phase']=='measured' and t['category']==g['category']]
                groups.append(dict(entry=job['entry'],preset=job['preset'],rssMode=job['rssMode'],repetition=job['repetition'],**g,returnAbove1000=sum(t['returnedAt']-t['outerStart']>1000 for t in trace)))
    assert len(sessions)==len(set(sessions))==3888 and len(groups)==108
    contrasts=[]
    for rep in rss_profile['repetitions']:
        for entry in rss_profile['entries']:
            for preset in rss_profile['presets']:
                for category in profile['categories']:
                    selected={g['rssMode']:g for g in groups if (g['repetition'],g['entry'],g['preset'],g['category'])==(rep,entry,preset,category)}
                    contrasts.append(dict(repetition=rep,entry=entry,preset=preset,category=category,**{m+'P95OnMinusOffMs':selected['on'][m]['p95']-selected['off'][m]['p95'] for m in ['parse','completeReturn','flush','throughFlush']}))
    controls=[]
    mutations=[
        ('dropped-native-row','on',lambda r,raw,d,e:raw.pop()),
        ('wrong-root-birth','on',lambda r,raw,d,e:r['owner'].update(birth='1')),
        ('hidden-periodic-sampling','on',lambda r,raw,d,e:r.update(rssMode='off')),
        ('invented-control-peak','on',lambda r,raw,d,e:next(iter(r['controls'].values())).update(rssPeak=1)),
        ('hidden-coverage-gap','on',lambda r,raw,d,e:r['coverage']['unavailable'].append(999999)),
        ('false-retirement','on',lambda r,raw,d,e:r['retirement'].update(status='UNKNOWN')),
        ('clamped-lifetime-peak','on',lambda r,raw,d,e:next(iter(r['controls'].values())).update(lifetimePeak=1)),
        ('launcher-as-control','packaged-on',lambda r,raw,d,e:r.update(controls={k:r['owners'][k] for k in r['roots']})),
    ]
    for name,example,mutate in mutations:
        args=copy.deepcopy(examples[example]);mutate(*args)
        try:validate_memory(*args)
        except (AssertionError,KeyError,TypeError):controls.append(name)
        else:raise AssertionError('Accepted corrupt memory evidence '+name)
    out=Path(tempfile.mkdtemp(prefix='record-',dir=raw_root.parent))
    on=[m for m in memory_results if m['rssMode']=='on']
    record=dict(identity='r17-rss-observer-cost-record/1',status='SCOPED_RSS_OBSERVER_DISTURBANCE_AND_MEMORY_RECONCILED',gate=str(gate_path),cells=36,completeReplies=11700,measuredReplies=10800,warmReplies=864,coldReplies=36,independentReplays=3888,matchedTicks=93312,transcriptBytes=total_wire_bytes,memory=memory_results,groups=groups,withinRepetitionContrasts=contrasts,corruptionControls=controls,bindings=bindings,
        dimensions=dict(functional=dict(status='PASS',scope='Selected descriptors/source preservation/committed replay hashes across periodic RSS on/off.'),workCapacity=dict(status='RECORDED',scope='Current control-process peaks and observed-owner retirement only; per-cell coverage and optional lifetime peak remain explicit.',fullRetentionQualification='NOT_RUN'),performance=dict(status='RECORDED',returnGroupsWithinTarget=sum(g['completeReturn']['p95']<=1000 for g in groups),measuredGroups=108,fullQualification='NOT_RUN'),diagnostic=dict(status='RECORDED',scope='Paired per-category timing differences, reader CPU/cost and raw native process counters.')),
        scope='Unchanged original sync query/replay actor under fresh common wrapper and Python parent; 18 on/18 off runs across ordinary source and Rust/Electron packaged entries, three presets and repetitions. Source Node control versus packaged Electron control explicitly distinguished from Rust launcher.',
        limitations=['Discrete 100ms windows can miss short-lived processes and spikes; observed retirement does not prove unsampled children or allocation-level release. Off has no workload memory coverage.',
                    'Optional OS lifetime high-water counters are observed at sampled instants, not queried from a held process handle after termination; the final sampling-to-exit gap is not certified covered.',
                    'RSS sums include shared pages. Same-window tree peaks are diagnostic; the 1GiB bound applies to actual control processes, not launcher-only or whole-tree sums. Optional inconsistent lifetime peaks remain unavailable.',
                    'On/off contrasts are descriptive independent-run differences, not causal overhead bounds, equivalence tolerance or confidence intervals. Read-only progress inspections and normal workstation activity were not disabled.',
                    'No bounded-retention calibration, JS/external/GPU allocation proof, authoring/build/media/GUI observer qualification or full R16/R17/R18 admission.'],
        staticVerification=dict(lintExitCode=0,toolChunk='f1b8bc'),qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
    path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(dict(path=str(path),sha256=sha(path),bindings=len(bindings),controls=len(controls),onSamples=sum(m['workloadSamples'] for m in on),coverage={status:sum(m['coverage']==status for m in on) for status in ['COMPLETE_SAMPLED_WINDOW','INCOMPLETE']},maxControlRssBytes=max(c['rssPeak'] for m in on for c in m['controls'].values()),maxReturnP95Ms=max(g['completeReturn']['p95'] for g in groups))),flush=True)
