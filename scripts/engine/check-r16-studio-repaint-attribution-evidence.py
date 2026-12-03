"""Validate an ordinary Studio trace without equating callback/CPU/GPU layers."""
import collections
import hashlib
import json
from pathlib import Path
import sys
import tempfile

def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate_path=Path(sys.argv[1]);gate=read(gate_path)
case=next(c for c in gate['cases'] if c['id']=='ordinary-public-steady-workload-and-raw-Chromium-timing-layers')
root=Path(case['details']['receipt']).parent
base=Path('artifacts/engine-functional/r16-studio-repaint-attribution-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base));result=read(root/'result.json');cases=[]
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})

def closure():
    assert gate['status']=='PASS' and not gate['changedInputs'] and not gate['skips']
    assert len(gate['cases']) in [1,2] and all(c['status']=='PASS' for c in gate['cases'])
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    probe=Path('scripts/engine/r16-studio-repaint-attribution-probe.mjs').read_text()
    for forbidden in ['threads.Worker=','native-start-held','parentPort.postMessage=function','HeapProfiler.collectGarbage','max-semi-space-size','force-gpu-mem-available-mb']:
        assert forbidden not in probe,forbidden
    assert probe.index("command('Tracing.start'")>probe.index("report.warm=await sample(")
    assert result['status']=='PASS' and not result['errors']
    assert sha(root/'app/target/debug/game-runtime.exe')==sha('target/release/game-runtime.exe')
    return {'currentBuild':True,'diagnosticStartupInjection':False,'runtime':'Release game-runtime; identified debug Player/image inspector, UI and kernel helpers','qualification':'NOT_RUN'}
check('current-source-build-binary-closure-and-no-startup-injection',closure)

def workload():
    summary={};identity=None
    for name,count,ticks in [('warm',120,120),('measured',600,600)]:
        b=result[name];assert b==read(root/(name+'.json'))
        assert len(b['rows'])>=count and b['lastTick']-b['firstTick']>=ticks
        rows=b['rows'];texts=[]
        for i,r in enumerate(rows):
            assert r['nodes']==24 and r['viewport']==[1280,720] and r['dpi']==1 and not r['errors']
            a=r['audio'];assert a['liveCursors']==a['starts']==32 and a['stops']==0 and a['decodes']==4 and len(a['contexts'])==1
            assert r['text'].startswith('当前 Tick ')
            text_tick=int(r['text'].split()[-1]);assert text_tick%60==0
            if not texts or texts[-1]!=text_tick:texts.append(text_tick)
            own=(r['runtime']['sessionId'],r['runtime']['generation']);identity=identity or own;assert own==identity
            if i:assert r['raf']>rows[i-1]['raf'] and r['runtime']['tick']>=rows[i-1]['runtime']['tick']
        assert all(b-a==60 for a,b in zip(texts,texts[1:])),texts
        summary[name]={'callbacks':len(rows),'committedTicks':b['lastTick']-b['firstTick'],'observedTextTicks':texts,'callbackSpanMs':rows[-1]['raf']-rows[0]['raf']}
    return {'blocks':summary,'session':identity,'scope':'Actual authoritative progress, DOM observations and audio-source continuity; rAF callbacks are not completed composed frames.'}
check('frozen-steady-source-cadence-and-32-live-voices',workload)

def processes():
    obs=read(root/'process-observations.json');assert [o['label']for o in obs]==['initial','warm','end','closed']
    identity=None
    for o in obs:
        assert o['attempts'] and not o['attempts'][-1]['error']
        t=json.loads(o['attempts'][-1]['stdout']);assert t['status']=='MEASURED'
        assert t==result[o['label']+'Tree']
        own=(t['rootPid'],t['rootBirth']);identity=identity or own;assert own==identity
        assert t['rssBytes']==sum(p['rssBytes']for p in t['processes'])
        assert t['privateBytes']==sum(p['privateBytes']for p in t['processes'])
        assert all(p['status']=='MEASURED' and p['snapshotBirth']==p['birthFileTime100ns']for p in t['processes'])
    for stage in ['warmTree','endTree']:
        assert len([p for p in result[stage]['processes']if p['name']in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe']])==3
    assert not [p for p in result['closedTree']['processes']if p['name']in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe']]
    a=result['retiredAudio'];assert a=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
    return {'boundaries':4,'rootIdentity':identity,'nativeChildrenAfterClose':0,'pairedAudioSources':32}
check('owned-process-identities-and-ordinary-retirement',processes)

trace=read(root/'trace.json')['traceEvents']
def layers():
    renderer=next(m['pid']for m in result['metrics']if m['type']=='Tab')
    start=[e for e in trace if e['name']=='r16-measured-start' and e['pid']==renderer]
    end=[e for e in trace if e['name']=='r16-measured-end' and e['pid']==renderer]
    assert len(start)==len(end)==1 and end[0]['ts']>start[0]['ts']
    lo,hi=start[0]['ts'],end[0]['ts']
    scoped=[e for e in trace if lo<=e.get('ts',-1)<=hi]
    counts=collections.Counter(e['name']for e in scoped)
    pipeline_states=collections.Counter(e['args']['frame_reporter']['state']for e in scoped if e['name']=='PipelineReporter' and 'frame_reporter'in e.get('args',{}))
    device=[e for e in scoped if 'disabled-by-default-gpu.device' in e.get('cat','')]
    device_kinds=collections.Counter((e['name'],e['ph'],e.get('args',{}).get('gl_category'),e.get('args',{}).get('channel'))for e in device)
    details={'traceEvents':len(trace),'markerSpanMs':(hi-lo)/1000,'rendererPid':renderer,
             'rendererDrawFrameEvents':sum(e['name']=='DrawFrame' and e['pid']==renderer for e in scoped),
             'pipelineReporterStates':dict(pipeline_states),'animationPresentationEvents':counts['AnimationFrame::Presentation'],
             'gpuDeviceScopes':[{'name':k[0],'phase':k[1],'glCategory':k[2],'channel':k[3],'count':v}for k,v in device_kinds.items()],
             'traceComplete':result['traceComplete'],'completeFrameQualification':'NOT_RUN','gpuMainPassQualification':'NOT_RUN',
             'reason':'Trace records multiple process/track/stage identities. Raster GPU scopes lack established association to a complete main pass; callback and presentation-labelled event counts cannot substitute for completed frame qualification.'}
    (out/'trace-event-counts.json').write_text(json.dumps(dict(counts),indent=2))
    return details
check('actual-marker-bracketed-timing-layers-without-budget-inference',layers)


def invalidations():
    expected=Path('scripts/engine/r16-studio-steady-trace-probe.mjs').read_text()
    expected=expected.replace("'disabled-by-default-gpu.device'];", "'disabled-by-default-gpu.device','disabled-by-default-devtools.timeline.invalidationTracking','disabled-by-default-blink.invalidation'];")
    expected=expected.replace("  await command('Tracing.start'", "  write('dom-warm',await command('DOM.getDocument',{depth:-1,pierce:true}));\n  await command('Tracing.start'")
    expected=expected.replace("  report.endMetrics=", "  write('dom-end',await command('DOM.getDocument',{depth:-1,pierce:true}));\n  report.endMetrics=")
    assert expected==Path('scripts/engine/r16-studio-repaint-attribution-probe.mjs').read_text()
    assert result['traceComplete']['dataLossOccurred'] is False
    maps={}
    for stage in ['warm','end']:
        nodes={}
        def walk(n,parents):
            attrs=dict(zip(n.get('attributes',[])[::2],n.get('attributes',[])[1::2]))
            part=n['nodeName']+('#'+attrs['id'] if 'id' in attrs else '')+('.'+attrs['class'] if 'class' in attrs else '')
            nodes[n['backendNodeId']]={'frontendId':n['nodeId'],'nodeName':n['nodeName'],'text':n.get('nodeValue'),'path':parents+[part]}
            for child in n.get('children',[]):walk(child,parents+[part])
            if 'contentDocument' in n:walk(n['contentDocument'],parents+[part])
        walk(read(root/('dom-'+stage+'.json'))['root'],[])
        maps[stage]=nodes
    renderer=next(m['pid'] for m in result['metrics'] if m['type']=='Tab')
    lo=next(e['ts'] for e in trace if e['name']=='r16-measured-start' and e['pid']==renderer)
    hi=next(e['ts'] for e in trace if e['name']=='r16-measured-end' and e['pid']==renderer)
    groups=collections.defaultdict(list);names=collections.Counter();layouts=[];paints=[];rasters=[]
    for index,e in enumerate(trace):
        if e['pid']!=renderer or not lo<=e.get('ts',0)<=hi:continue
        names[e['name']]+=1
        if e['name']=='LayoutInvalidationTracking':
            d=e['args']['data'];groups[(d['nodeId'],d.get('reason'))].append(index)
        if e['name']=='Layout':layouts.append(index)
        if e['name']=='Paint':paints.append(index)
        if e['name']=='RasterTask':rasters.append(index)
    rows=[]
    for (node,reason),indices in sorted(groups.items()):
        node_maps={stage:nodes.get(node) for stage,nodes in maps.items()}
        for index in indices:
            name=trace[index]['args']['data']['nodeName'].split(' ')[0]
            for data in node_maps.values():
                if data:assert name==data['nodeName'],(node,name,data)
        rows.append({'backendNodeId':node,'reason':reason,'count':len(indices),'dom':node_maps,'eventIndices':indices})
    rows.sort(key=lambda r:-r['count'])
    path=out/'invalidation-attribution.json'
    details={'nodes':rows,'layoutEventIndices':layouts,'paintEventIndices':paints,'rasterEventIndices':rasters,
      'scope':'Backend DOM IDs retained; missing transient nodes stay unmatched. Paint clip is not actual raster area; no GPU time or RSS conclusion.'}
    path.write_text(json.dumps(details,indent=2),encoding='utf8')
    return {'layout':len(layouts),'paint':len(paints),'rasterTasks':len(rasters),'layoutInvalidations':sum(r['count'] for r in rows),
      'unmatchedInvalidations':sum(r['count'] for r in rows if not any(r['dom'].values())),
      'largestNodes':[{k:v for k,v in row.items() if k!='eventIndices'} for row in rows[:4]],
      'rawAttribution':str(path),'sha256':sha(path),'qualification':'NOT_RUN'}
check('backend-dom-identity-and-unfiltered-layout-paint-raster-attribution',invalidations)

report={'identity':'r16-studio-repaint-attribution-evidence/1','status':'PASS'if all(c['status']=='PASS'for c in cases)else'FAIL','qualification':'NOT_RUN','cases':cases,
        'hashes':{str(p):sha(p)for p in [Path(__file__),gate_path]},
        'references':['https://raw.githubusercontent.com/chromium/chromium/152.0.7977.65/gpu/command_buffer/service/gpu_tracer.cc','https://raw.githubusercontent.com/chromium/chromium/152.0.7977.65/cc/metrics/compositor_frame_reporter.cc']}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
