"""Audit completed mixed lifecycle evidence without turning RSS failure into PASS."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base=Path('artifacts/engine-functional/r16-owned-subprocess-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
gate_path=Path(sys.argv[1]);gate=json.loads(gate_path.read_text())
root=Path(gate['cases'][0]['details']['receipt']).parent
inputs=[Path(__file__),gate_path];cases=[]
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})
cycles=read(root/'cycles.json');growth=[]
def closure():
    assert not gate['changedInputs'] and not gate['skips']
    assert gate['cases'][0]['status']=='PASS'
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    contract=read('docs/testing/R16-UI-AUDIO-CYCLE-MEASUREMENT.json');assert contract['identity']=='r16-ui-audio-cycle-measurement/3'
    result=read(root/'workbench-result.json');assert result['status']=='PASS' and result['cycles']==12 and not result['errors']
    return {'source':'Same current Workbench build; isolated diagnostic nursery4/compositor128 startup policy, not product configuration','cycles':12,'qualification':'NOT_INFERRED'}
check('current-source-build-contract-and-raw-closure',closure)
def workload():
    assert len(cycles)==12;tokens=set()
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['token'] not in tokens;tokens.add(c['token'])
        assert c['completedFrames']==len(c['frames'])==120 and c['committedTicks']>=120
        assert c['lastTick']-c['firstTick']==c['committedTicks']
        assert len({f['captureSha256'] for f in c['frames']})==120
        for n,f in enumerate(c['frames']):
            dpi=[1,1.5,2][(i+(n>=60))%3]
            assert f['frame']==n and f['dpi']==dpi and f['physical']==[200*dpi,24*dpi]
            assert f['captures'][-1]['sha256']==f['captureSha256']
            assert 1<=len(f['captures'])<=20
        assert c['audioReady']['starts']==(i+1)*32 and c['audioReady']['decodes']==(i+1)*4 and c['audioReady']['liveCursors']==32
        assert c['audioClosed']['liveCursors']==0 and c['audioClosed']['contexts']==[]
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32
        assert c['retiredObserver']=={'width':0,'height':0}
        assert not [f for f in c['closedFonts'] if f['family'].startswith('NativeUiPinned')]
    return {'distinctCaptures':1440,'committedTicks':sum(c['committedTicks'] for c in cycles),'pairedAudioSources':384,'distinctTokens':12}
check('twelve-full-original-workload-and-lifetime-cycles',workload)
def observations():
    raw=read(root/'process-observations.json');assert len(raw)==25
    by_label={o['label']:json.loads(o['attempts'][-1]['stdout']) for o in raw}
    identity=None;attempts=0
    for o in raw:
        a=o['attempts'];assert 1<=len(a)<=3 and all(t['error'] for t in a[:-1]) and not a[-1]['error'];attempts+=len(a)
        t=json.loads(a[-1]['stdout']);assert t['status']=='MEASURED' and t['version']=='owned-process-tree/2'
        own=(t['rootPid'],t['rootBirth']);identity=identity or own;assert own==identity
        nodes={p['pid']:p for p in t['processes']}
        assert t['rssBytes']==sum(p['rssBytes'] for p in nodes.values())
        assert t['privateBytes']==sum(p['privateBytes'] for p in nodes.values())
        for p in nodes.values():
            assert p['snapshotBirth']==p['birthFileTime100ns']
            if p['pid']!=t['rootPid']:assert int(p['birthFileTime100ns'])>=int(nodes[p['parent']]['birthFileTime100ns'])
    for c in cycles:
        assert c['beforeCloseTree']==by_label['before-close-'+str(c['cycle'])]
        assert c['afterCloseTree']==by_label['after-close-'+str(c['cycle'])]
        assert len([p for p in c['beforeCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']])==2
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
    return {'boundaries':25,'attempts':attempts,'parent':identity}
check('every-raw-process-observation-identity-accounting-and-native-retirement',observations)
def static_pairs():
    for i,dpi in enumerate([1.5,2,1]):
        p=root/f'capture-pair-{dpi}-geometry.json';inputs.append(p);g=read(p)
        assert g['cycle']==i and g['before']==g['after'] and g['zoom']==dpi and g['before']['dpi']==dpi
        assert g['pausedTick']==cycles[i]['lastTick']
        with Image.open(root/f'capture-pair-{dpi}-cdp.png') as a,Image.open(root/f'capture-pair-{dpi}-electron.png') as b:
            assert a.size==b.size==(200*dpi,24*dpi) and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
    return {'DPR':[1,1.5,2],'geometry':'Both PNGs and before/after geometry saved before exact assertion; geometry JSON additionally bound by this audit.'}
check('settled-static-capture-pairs-exact-for-all-three-DPR',static_pairs)


def command_lines():
    seen={}; missing=[]
    for o in read(root/'process-observations.json'):
        tree=json.loads(o['attempts'][-1]['stdout'])
        for row in tree['processes']:
            key=(row['pid'],row['birthFileTime100ns'])
            cmd=row.get('diagnosticCommandLine',{})
            if cmd.get('status')!='MEASURED':
                missing.append({'label':o['label'],'identity':key,'metadata':cmd})
                continue
            assert isinstance(cmd['value'],str) and cmd['value']
            if key in seen:
                assert seen[key]['commandLine']==cmd['value']
                seen[key]['labels'].append(o['label'])
            else:
                text=cmd['value']
                kind='native-or-console'
                if row['name'].lower()=='electron.exe':
                    if row['pid']==tree['rootPid']:kind='Browser'
                    elif '--type=gpu-process' in text:kind='GPU'
                    elif '--type=renderer' in text:kind='Renderer'
                    elif '--type=utility' in text:
                        import re
                        match=re.search(r'--utility-sub-type=([^ ]+)',text)
                        kind='Utility:'+match.group(1) if match else 'Utility:UNKNOWN_SUBTYPE'
                    else:kind='UNCLASSIFIED_ELECTRON'
                seen[key]={'pid':key[0],'birth':key[1],'name':row['name'],'kind':kind,'commandLine':text,'labels':[o['label']]}
    records=list(seen.values());electrons=[r for r in records if r['name'].lower()=='electron.exe']
    expected={'Browser','GPU','Renderer','Utility:network.mojom.NetworkService','Utility:audio.mojom.AudioService','Utility:video_capture.mojom.VideoCaptureService'}
    additional=[r for r in electrons if r['kind'] not in expected]
    from collections import Counter
    counts=Counter(r['kind'] for r in electrons)
    repeated={k:v for k,v in counts.items() if v>1}
    assert not missing,missing
    spawns=read(root/'process-spawns.json')
    assert spawns and all(r['pid'] and r['stack'] and r['requestedAt']>0 and r['wallTimeMs']>0 for r in spawns)
    for name in ['game-runtime.exe','ui-runtime-v2.exe']:
        launches=[r for r in spawns if Path(r['command']).name==name]
        assert len(launches)==12 and all(r.get('closedAt',0)>=r['requestedAt'] for r in launches)
    electron_launches=[r for r in spawns if Path(r['command']).name.lower()=='electron.exe']
    (out/'process-identities.json').write_text(json.dumps(records,indent=2),encoding='utf8')
    return {'processIdentities':len(records),'commandLineUnavailable':missing,'electronKinds':dict(counts),'additionalElectron':additional,'repeatedKinds':repeated,
            'previousTransientProcess':'NOT_OBSERVED' if not additional and not repeated else 'REVIEW_RECORDED_IDENTITIES',
            'jsLaunches':len(spawns),'jsCommands':dict(Counter(Path(r['command']).name for r in spawns)),'jsElectronLaunches':electron_launches,
            'limit':'Sampled owned PID/birth identities only. NOT_OBSERVED is not absence proof, nor historical classification of PID67320. JS hooks do not capture native Chromium process creation.'}
check('validated-command-lines-and-recorded-JS-launches',command_lines)

def diagnostic_boundaries():
    probe=(root/'probe.mjs').read_text(encoding='utf8')
    for forbidden in ['Tracing.start','HeapProfiler.collectGarbage','global.gc(','window.gc(','forceGarbageCollection','HeapProfiler.takeHeapSnapshot']:
        assert forbidden not in probe,forbidden
    policy=read(root/'requested-policy.json')
    assert policy['jsFlags']=='--max-semi-space-size=4' and policy['compositorBudgetMiB']=='128'
    warm=cycles[0]['afterCloseTree']['rssBytes']
    growth=[(c['afterCloseTree']['rssBytes']-warm)/1048576 for c in cycles]
    return {'qualification':'NOT_RUN','reason':'Twelve-cycle diagnostic observer; no original three-repeat30cycle RSS qualification.',
            'observedMaximumGrowthMiB':max(growth),'observedFinalGrowthMiB':growth[-1],'observedOver32MiBCycles':sum(g>32 for g in growth),
            'maximumCloseMs':max(c['closeMs'] for c in cycles),'policy':policy}
check('diagnostic-policy-and-no-qualification-substitution',diagnostic_boundaries)

report={'identity':'r16-owned-subprocess-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','cases':cases,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
