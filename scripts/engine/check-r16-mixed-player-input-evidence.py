"""Audit current mixed Release input journey without promoting missing DPI/performance."""
import ast
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import tempfile
from PIL import Image

source=Path(sys.argv[1]);read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate=read(source);results=[read(c['details']['receipt']) for c in gate['cases'] if c['status']=='PASS']
cases=[];hashes={str(source):digest(source),str(Path(__file__)):digest(__file__)}
old_path=Path('artifacts/engine-functional/R16/player-input-journey/run-mWmxI8/result.json')
old=read(old_path)
def case(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})

def closure():
    assert gate['status']=='PASS' and len(gate['cases'])==len(results)==8
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert digest(p)==h,p;hashes[p]=h
    for r in results:assert r['status']=='PASS' and not r['failures'] and not r['skips']
    for c in gate['cases']:
        process=read(Path(c['details']['receipt']).parent/'process.json')
        assert process['command'][4].replace('\\','/').endswith('/target/release/ai-game-player.exe')
        assert process['exit']==0 and not process.get('error')
    return {'windows':8,'build':'Exact current verified Release Player','DPI':sorted({r['dpi'] for r in results})}
case('current-Release-source-build-fixture-and-all-artifact-hashes',closure)

def original_assertions():
    original=Path('scripts/engine/check-r16-player-input-window.py')
    current=Path('scripts/engine/check-r16-mixed-player-input-window.py')
    before=ast.parse(original.read_text(encoding='utf8'));after=ast.parse(current.read_text(encoding='utf8'))
    assertions=lambda tree:Counter(ast.dump(n,include_attributes=False) for n in ast.walk(tree) if isinstance(n,ast.Assert))
    assert not (assertions(before)-assertions(after)), 'ORIGINAL_ASSERTION_REMOVED'
    checks=lambda tree:[ast.dump(n,include_attributes=False) for n in ast.walk(tree) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=='check']
    assert checks(before)==checks(after),'ORIGINAL_INPUT_OR_EXPECTED_VECTOR_CHANGED'
    total=0
    for a,b in zip(gate['cases'],old['cases']):
        prior=read(b['details']['receipt']);current_result=read(a['details']['receipt'])
        assert [x['id'] for x in prior['cases']]==[x['id'] for x in current_result['cases']]
        assert all(x['status']=='PASS' for x in current_result['cases'])
        for x,y in zip(prior['cases'],current_result['cases']):
            if 'expected' in x:assert x['expected']==y['expected']==y['actual']
        total+=len(current_result['cases'])
        p=Path(b['details']['receipt']);assert digest(p)==old['artifactHashes'][str(p)];hashes[str(p)]=digest(p)
    hashes[str(old_path)]=digest(old_path);assert total==65
    return {'originalPhaseAssertions':total,'historicalUsage':'Case identities/vectors only; no current acceptance from old product'}
case('all65-original-phase-identities-vectors-and-source-assertions-preserved',original_assertions)

def causal_input():
    total=0;identities=set()
    for item,r in zip(gate['cases'],results):
        root=Path(item['details']['receipt']).parent
        raw=[]
        for line in (root/'stderr.txt').read_text(encoding='utf8').splitlines():
            try:value=json.loads(line)
            except ValueError:continue
            if value.get('kind')=='native-window-input-trace/1':raw.append(value)
        assert raw==r['trace']
        assert [x['sequence'] for x in raw]==list(range(len(raw)))
        assert not [x for x in raw if x['stage']=='trace-truncated']
        decisions=[x for x in raw if x['stage']=='input-decision'];seen=set()
        for x in decisions:
            d=x['details'];sequence=d['receipt']['sequence']
            assert d['accepted'] and d['receipt']['accepted'] and sequence not in seen;seen.add(sequence)
            matches=[e for e in raw if e['stage']=='inputs-committed' and sequence in e['details']['sequences']]
            assert len(matches)==1 and matches[0]['atMicros']>=x['atMicros']
        total+=len(decisions);identities.add((r['pid'],r['birthFiletime100ns']))
        assert r['close']['ok'] and r['close']['close']['status']=='completed'
        retirement=r['close']['close']['nativeUiRetirement'];assert retirement['status']=='completed'
        assert retirement['after']['closed'] and retirement['after']['glyphResidency']=={'entries':0,'leasedEntries':0,'payloadBytes':0}
        assert not retirement['after']['retained'] and retirement['after']['paintNodes']==0
    assert len(identities)==8
    return {'acceptedDecisionsCommittedExactlyOnce':total,'PIDBirthIdentities':8,'nativeUiOwnersRetired':8}
case('all-accepted-native-input-sequences-commit-once-and-eight-UI-closures',causal_input)

def audio():
    expected={'voice:neutral-'+str(i).zfill(2) for i in range(32)}
    for item,r in zip(gate['cases'],results):
        root=Path(item['details']['receipt']).parent
        output=[json.loads(s) for s in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
        a=next(x for x in output if x.get('kind')=='native-audio-cursor-trace/1');assert a==r['audio']
        assert a['retired'] and a['status']=='complete' and not a['truncated'] and not a['clockFailed'] and a['failure'] is None
        assert [x['sequence'] for x in a['records']]==list(range(len(a['records'])))
        live=set();starts=set();stops=set()
        for x in a['records']:
            if x['stage']=='device-start-accepted':
                voice=x['voice']['id'];assert voice not in starts and x['tick']<=120
                starts.add(voice);live.add(voice)
            elif x['stage']=='device-stop-issued':
                voice=x['voice']['id'];assert voice in live and voice not in stops and x['reason']=='output-stop'
                assert x['tick']>=r['cases'][-2 if 'tick' not in r['cases'][-1] else -1]['tick']
                live.remove(voice);stops.add(voice)
            elif x['stage']=='device-batch-committed':assert x['liveVoices']==len(live)
        assert not live and starts==stops==expected
        before,after=r['initialInventory'],r['terminalInventory']
        assert before in output and after in output
        assert before['status']==after['status']=='ready' and before['error'] is after['error'] is None
        assert before['generation']==after['generation']==1
        assert before['hostSession']==after['hostSession'] and before['selected']==after['selected']
        assert r['deviceRequests'][0]['tick']>=120
        assert r['deviceRequests'][-1]['tick']>=r['cases'][-2 if 'tick' not in r['cases'][-1] else -1]['tick']
    return {'pairedSemanticCursors':256,'hotRestarts':0,'actualDeviceGeneration':1,
            'endpointSignal':'NOT_RUN','note':'Publication revision is not used as device generation.'}
case('256actual-cursors-retire-and-eight-real-device-generation-brackets-match',audio)

def pixels_scroll():
    count=0;offsets=[]
    for item,r in zip(gate['cases'],results):
        root=Path(item['details']['receipt']).parent;dpi=r['dpi']
        for p in root.glob('*.png'):
            with Image.open(p) as im:assert im.size==(round(640*dpi),round(580*dpi));im.verify()
            count+=1
        if 'wheel' not in r:continue
        w=r['wheel'];actual=-struct.unpack('f',struct.pack('f',w['win32Units']/120))[0]*40
        assert actual==w['normalizedLogicalDelta']
        assert w['exactFrozenOffset']==(actual==w['target'])
        target=max(0,min(4320,actual));rows=w['retainedRows'];first=math.floor(target/24);last=min(199,math.ceil((target+480)/24)-1)
        assert [n['id'] for n in rows]==[f'row-{i:03}' for i in range(first,last+1)] and len(rows)<=21
        for n in rows:
            y=104+24*int(n['id'][4:])-target
            assert abs(n['bounds']['y']-y)<=.00001
            assert abs(n['clipped']['y']-max(104,y))<=.00001
            assert abs(n['clipped']['height']-(min(584,y+24)-max(104,y)))<=.00001
        offsets.append({'requested':w['target'],'actual':actual,'exact':w['exactFrozenOffset'],'rows':len(rows)})
    assert count==24
    return {'ownedComposedPNGs':count,'offsets':offsets,'otherDPI':'NOT_RUN'}
case('24composed-captures-and-unmodified-actual-wheel-clipping',pixels_scroll)

def prior_capture():
    p=Path('artifacts/engine-functional/R16/mixed-player-input-journey/run-T0GIaB/result.json');r=read(p)
    snapshot=Path('artifacts/engine-functional/r16-mixed-player-input-journey/run-7687Ac/helper-before-device-generation-inventory.py')
    for f,h in (r['hashes']|r['artifactHashes']).items():
        original=Path(f);actual=snapshot if original.resolve()==Path('scripts/engine/check-r16-mixed-player-input-window.py').resolve() else original
        assert digest(actual)==h,str(actual);hashes[str(actual)]=h
    hashes[str(p)]=digest(p)
    assert r['status']=='PASS' and len(r['cases'])==8
    failed=Path('artifacts/engine-functional/r16-mixed-player-input-evidence/run-kofxe_o_')
    f=read(failed/'result.json');s=failed/'audit-before-launch-specific-build-check.py'
    assert f['status']=='FAIL' and [c['status'] for c in f['cases']]==['FAIL','PASS','PASS','PASS','PASS','PASS']
    assert digest(s)==next(h for p,h in f['hashes'].items() if p.replace('\\','/').endswith('/check-r16-mixed-player-input-evidence.py'))
    for q in [failed/'result.json',s]:hashes[str(q)]=digest(q)
    return {'historicalWindows':8,'deviceGeneration':'NOT_MEASURED in first capture; not inferred from publication revision'}
case('first-capture-and-exact-helper-before-device-proof-retained',prior_capture)

base=Path('artifacts/engine-functional/r16-mixed-player-input-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'identity':'r16-mixed-player-input-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','cases':cases,'hashes':hashes}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':cases}))
raise SystemExit(0 if report['status']=='PASS' else 1)
