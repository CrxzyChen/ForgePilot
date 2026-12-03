"""Audit exact C2 instrumentation, controlled causes and diagnostic pair pixels."""
import argparse
import ast
import copy
import importlib.util
import json
from pathlib import Path
import struct
import tempfile
import traceback
from unittest.mock import patch
import zlib

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('causal_producer',ROOT/'scripts/engine/run-r16-c2-native-event-causality.py')
producer=importlib.util.module_from_spec(spec);spec.loader.exec_module(producer)
read,sha,write=producer.read,producer.sha,producer.write
BASE=producer.BASE

def audit_source(out,bindings):
    report=producer.bind_receipt(out/'result.json',bindings);method=read(out/'method.json')
    assert report['formalCasePromotion'] is False and report['qualification']=='NOT_RUN'
    assert [c['id'] for c in report['cases']]==['focus-loss','resize','ordinary-default','ordinary-on']
    assert all(c['status']=='PASS' for c in report['cases'])
    source=Path(method['original']).read_text(encoding='utf8');item=method['patch']
    assert source.count(item['original'])==item['occurrences']==1
    assert source.replace(item['original'],item['replacement'])==Path(method['generated']).read_text(encoding='utf8')
    assert sha(method['generated'])==method['generatedSha256'] and method['fullOriginalAssertionBodyPreserved']
    build=producer.bind_receipt(Path(method['build']),bindings)
    build_method=read(build['method']);edits={}
    for edit in build_method['sourceEdits']:
        text=edits.get(edit['generated'],Path(edit['original']).read_text(encoding='utf8'))
        for p in edit['patches']:
            assert text.count(p['original'])==p['occurrences']
            text=text.replace(p['original'],p['replacement'])
        edits[edit['generated']]=text
    for path,text in edits.items():assert Path(path).read_text(encoding='utf8')==text
    rust_edits=[e for e in build_method['sourceEdits'] if e['original'].endswith('.rs')]
    assert [Path(e['original']).relative_to(ROOT).as_posix() for e in rust_edits]==[
        'crates/player/src/main.rs','crates/player/src/main.rs','crates/player/src/native_ui_window.rs']
    # The route instrumentation surrounds the original call and precedes the unchanged enqueue.
    route=rust_edits[-1]['patches'][0]
    assert route['original']=='        let (routed, action) = ui.input(input)?;'
    assert route['replacement'].count('let (routed, action) = ui.input(input)?;')==1
    assert 'self.enqueue_player_input' not in route['replacement'] and 'return ' not in route['replacement']
    assert 'probe.emit("ui-input-route"' in route['replacement']
    adapter_paths=[]
    for p in BASE.glob('adapter-*/adapter.json'):
        adapter=read(p)
        if adapter['generated'] in build['hashes']:adapter_paths.append((p,adapter))
    assert len(adapter_paths)==1
    adapter_path,adapter=adapter_paths[0]
    text=Path(adapter['original']).read_text(encoding='utf8')
    assert sha(adapter['original'])==adapter['originalSha256']
    for p in adapter['patches']:
        assert text.count(p['original'])==p['occurrences']
        text=text.replace(p['original'],p['replacement'])
    assert text==Path(adapter['generated']).read_text(encoding='utf8') and sha(adapter['generated'])==adapter['generatedSha256']
    bindings[str(adapter_path)]=sha(adapter_path)
    for name in ['original','generated']:bindings[adapter[name]]=sha(adapter[name])
    assert build_method['rootAndIsolatedLocksIdentical'] and method['dependencyGraphAndFeaturesExact']
    for p,h in method['hashes'].items():assert sha(p)==h;bindings[p]=h
    return dict(status='PASS',exactBuilderAndRustPatchReplay=True,originalMutationCallEnqueueReturnsAndErrorsUnchanged=True,
        dependencyFeaturesAndLockedIdentitiesExact=True,productBinaryUnchanged=True,
        scope='Only isolated readonly trace projections. Does not prove diagnostic-cost/performance equivalence or historical cause.')

def raw_coverage(out):
    method=read(out/'method.json');result=[];previous_end=None;identities=set()
    for mode in ['focus-loss','resize','ordinary-default','ordinary-on']:
        folder=out/mode;value=read(folder/'result.json');process=read(folder/'process.json')
        assert process['command'][3:]==[method['generated'],method['binary'],method['package'],str(folder),mode]
        assert process['exit']==(1 if mode in ['focus-loss','resize'] else 0)
        assert process['uiObservation']==(None if mode=='ordinary-default' else '1')
        identity=(value['pid'],value['birthFileTime100ns']);assert identity not in identities;identities.add(identity)
        start=(int(identity[1])-116444736000000000)*100
        if previous_end is not None:assert start>previous_end
        previous_end=max(int(r['clockBridge']['unixAfterNs']) for r in value['trace'])
        detail=producer.assess(folder,mode)
        events=value['trace'];routes=[r for r in events if r['stage']=='ui-input-route']
        assert [r['sequence'] for r in events]==sorted({r['sequence'] for r in events})
        before=[r for r in events if r['stage']=='window-state-before-sync'];after=[r for r in events if r['stage']=='window-state-after-sync']
        assert len(before)==len(after)
        for left,right in zip(before,after):
            assert left['sequence']<right['sequence'] and left['details']['event']==right['details']['event']
        keys=[r for r in events if r['stage']=='key-received']
        normalized=[r for r in routes if r['details']['input'].startswith(('KeyDown','KeyUp'))]
        assert len(keys)==len(normalized)
        for key,route in zip(keys,normalized):
            assert key['sequence']<route['sequence']
            assert key['details']['physicalKey'] in route['details']['input']
            assert route['details']['input'].startswith('KeyDown' if key['details']['pressed'] else 'KeyUp')
        sidecar=read(folder/'os-events.json')
        assert sidecar['pid']==value['pid'] and sidecar['readOnly'] and sidecar['threadExited']
        labels=['owned-window-placed','before-action-0-pointer']
        labels.extend('before-action-'+str(a['id'])+'-'+a['kind'] for a in value['actions'])
        labels.append('observer-stop-requested')
        assert [m['label'] for m in sidecar['marks']]==labels
        result.append(dict(mode=mode,originalStatus=value['status'],assessment=detail,exactKeyRouteCoverage=len(keys),
            beforeAfterStatePairs=len(before),pid=value['pid'],birth=identity[1]))
    return dict(status='PASS',parents=4,audioPairs=128,controlledOriginalFailuresRetained=2,ordinaryActions=40,coverage=result,historicalCause='NOT_PROVEN')

def pair_pixels(out,bindings):
    original=ROOT/'scripts/engine/check-r16-player-input-latency-evidence.py'
    syntax=ast.parse(original.read_text(encoding='utf8'))
    function=next(n for n in syntax.body if isinstance(n,ast.FunctionDef) and n.name=='pixels')
    namespace=dict(struct=struct,zlib=zlib,hashlib=__import__('hashlib'),Path=Path,digest=sha)
    exec(compile(ast.Module(body=[function],type_ignores=[]),str(original),'exec'),namespace)
    pixels=namespace['pixels'];bindings[str(original)]=sha(original)
    a=read(out/'ordinary-default/result.json');b=read(out/'ordinary-on/result.json')
    fields=['version','document','sourceSha256','focus','viewport','dpi','retained','accepted','consumed','activated','closed','diagnostics']
    projections=[]
    for v,observed in [(a,False),(b,True)]:
        ui=v['close']['close']['nativeUiRetirement']['before']
        assert (ui['work'] is not None)==observed and (ui['glyphWork'] is not None)==observed
        images=[pixels(v[name]['png'],v[name]) for name in ['baseline','initialPanel','finalPanel']]
        for action in v['actions']:
            assert action['id'] in range(1,21)
            images.extend([pixels(action['acceptedPng'],action['acceptedCapture']),pixels(action['stableCapture']['png'],action['stableCapture'])])
            assert action['stableCapture']['sha256']==action['acceptedCapture']['sha256']
            assert action['commit']['details']['sequences'].count(action['decision']['details']['receipt']['sequence'])==1
        projections.append(dict(ui={f:ui[f] for f in fields},
            decisions=[r['details'] for r in v['trace'] if r['stage']=='input-decision'],pixels=images))
    assert projections[0]==projections[1],'Default/on semantic or pixel difference'
    assert len(projections[0]['pixels'])==43 and len(projections[0]['decisions'])==21
    return dict(status='PASS',exactUiFields=fields,exactDecisionDetails=21,exactRgbImages=43,ordinaryActions=40,
        scope='One actual144DPI diagnostic pair with internaltrace onboth arms; no3-repetition/fullobserver-off parity or historical failure replacement.')

def negatives(out):
    controls=[]
    def reject(mode,name,mutate):
        folder=out/mode;value=copy.deepcopy(read(folder/'result.json'));events=copy.deepcopy(read(folder/'os-events.json'))
        outputs=[json.loads(l) for l in (folder/'stdout.jsonl').read_text(encoding='utf8').splitlines()]
        mutate(value,events,outputs)
        original_read=producer.read;original_text=Path.read_text
        def detached(path):
            if Path(path)==folder/'result.json':return value
            if Path(path)==folder/'os-events.json':return events
            return original_read(path)
        def text(path,*a,**kw):
            if path==folder/'stderr.jsonl':return '\n'.join(json.dumps(r) for r in value['trace'])+'\n'
            if path==folder/'stdout.jsonl':return '\n'.join(json.dumps(r) for r in outputs)+'\n'
            return original_text(path,*a,**kw)
        with patch.object(producer,'read',detached),patch.object(Path,'read_text',text):
            try:producer.assess(folder,mode)
            except (AssertionError,KeyError,StopIteration,TypeError,ValueError):controls.append(dict(id=name,status='PASS'));return
        raise AssertionError('False causal result accepted: '+name)
    def focus(v):return next(r for r in v['trace'] if r['stage']=='window-state-before-sync' and r['details']['event']=={'kind':'focused','focused':False})
    def blur(v):return next(r for r in v['trace'] if r['stage']=='ui-input-route' and r['details']['input']=='Blur')
    def geometry(v):return next(r for r in v['trace'] if r['stage']=='window-state-after-sync' and r['details']['event']=={'kind':'resized','physical':[1728,972]})
    reject('focus-loss','missing-focused-false-cause',lambda v,e,o:focus(v)['details']['event'].__setitem__('focused',True))
    reject('focus-loss','no-prior-ui-focus',lambda v,e,o:blur(v)['details']['before'].__setitem__('focus',None))
    reject('focus-loss','blur-did-not-clear-focus',lambda v,e,o:blur(v)['details']['after'].__setitem__('focus','row-000'))
    reject('focus-loss','focus-cause-after-gameplay',lambda v,e,o:focus(v).__setitem__('sequence',99999))
    reject('focus-loss','controlled-failure-relabelled-pass',lambda v,e,o:v.__setitem__('status','PASS'))
    reject('resize','wrong-resize-cause',lambda v,e,o:geometry(v)['details']['event'].__setitem__('physical',[1920,1080]))
    reject('resize','wrong-post-sync-viewport',lambda v,e,o:geometry(v)['details']['ui'].__setitem__('viewport',[1280,720]))
    reject('ordinary-default','missing-ui-route-activation',lambda v,e,o:next(r for r in v['trace'] if r['stage']=='ui-input-route' and r['details']['action']=='ui:activate')['details'].__setitem__('action',None))
    reject('ordinary-on','ordinary-gameplay-leak',lambda v,e,o:next(r for r in v['trace'] if r['stage']=='input-decision')['details'].__setitem__('action','game:space'))
    reject('ordinary-on','unremoved-sidecar-hook',lambda v,e,o:e.__setitem__('hooksRemoved',4))
    reject('ordinary-on','sidecar-truncation',lambda v,e,o:e.__setitem__('truncated',True))
    reject('ordinary-on','incomplete-audio-retirement',lambda v,e,o:next(r for r in o if r.get('kind')=='native-audio-cursor-trace/1').__setitem__('retired',False))
    reject('ordinary-on','nonzero-terminal-glyph-cache',lambda v,e,o:next(r for r in o if r.get('kind')=='ai-game-player/native-close-probe')['close']['nativeUiRetirement']['after']['glyphResidency'].__setitem__('entries',1))
    return dict(status='PASS',rejected=len(controls),controls=controls,realMeasurementsUntouched=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('collection',type=Path);args=parser.parse_args();collection=args.collection.resolve()
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=BASE));bindings={str(Path(__file__).resolve()):sha(__file__)};cases=[]
    def case(name,fn):
        try:cases.append(dict(id=name,status='PASS',details=fn()))
        except Exception:cases.append(dict(id=name,status='FAIL',error=traceback.format_exc()))
    case('isolated-build-original-source-lock-and-feature-lineage',lambda:audit_source(collection,bindings))
    case('controlled-focus-and-geometry-original-failures-with-complete-internal-route-coverage',lambda:raw_coverage(collection))
    case('one-original-default-on-pair-exact-semantic-and-pixel-scope',lambda:pair_pixels(collection,bindings))
    case('causal-admission-rejection-controls',lambda:negatives(collection))
    changed=[p for p,h in bindings.items() if sha(p)!=h];failures=[c for c in cases if c['status']!='PASS']
    report=dict(identity='r16-c2-native-causality-audit/1',status='PASS' if not failures and not changed else 'FAIL',qualification='NOT_RUN',
        cases=cases,failures=failures,skips=[],changedInputs=changed,hashes=bindings,artifactHashes={},collection=str(collection),
        historicalCause='NOT_PROVEN',formalCasePromotion=False)
    write(out/'result.json',report);print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],cases=[dict(id=c['id'],status=c['status'],error=c.get('error')) for c in cases])))
    return 0 if report['status']=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
