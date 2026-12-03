"""Independent raw coverage, original source replay and false-pass rejection."""
import argparse
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('native_resource_producer',ROOT/'scripts/engine/run-r16-native-ui-resource-frames.py')
producer=importlib.util.module_from_spec(spec);spec.loader.exec_module(producer)
read,sha,write=producer.read,producer.sha,producer.write
BASE=producer.BASE
CONTROL=BASE/'control-sb00a36i'

def source_replay(out,control,bindings):
    report=producer.checked(out/'result.json');method=read(out/'method.json')
    assert method['controlOnly'] is control and report['controlOnly'] is control
    assert method['cycles']==(3 if control else 30)
    assert method['environment']=={'AI_GAME_PLAYER_OBSERVE_UI_WORK':'1'}
    assert method['productChanges'] is False and method['qualification']=='NOT_RUN'
    for p,expected in method['hashes'].items():
        assert sha(p)==expected,p
        bindings[p]=expected
    bindings[str(out/'result.json')]=sha(out/'result.json')
    bindings.update(report['artifactHashes'])
    assert len(method['sourceEdits'])==2
    for edit in method['sourceEdits']:
        text=Path(edit['original']).read_text(encoding='utf8')
        assert sha(edit['original'])==edit['originalSha256']
        for item in edit['patches']:
            assert text.count(item['original'])==item['occurrences']==1
            text=text.replace(item['original'],item['replacement'])
        assert text==Path(edit['generated']).read_text(encoding='utf8') and sha(edit['generated'])==edit['generatedSha256']
    base=method['sourceEdits'][0]
    assert Path(base['original'])==ROOT/'scripts/engine/check-r16-player-lifecycle-window.py'
    assert len(base['patches'])==(5 if control else 2)
    assert [p['original'] for p in base['patches'][:2]]==[
        "Path(__file__).with_name('check-r16-mixed-player-input-window.py')",
        "Path(__file__).with_name('owned-process-tree.py').resolve()"]
    if control:
        assert [(p['original'],p['replacement']) for p in base['patches'][2:]]==[
            ('for cycle in range(30):','for cycle in range(3):'),
            ('assert len(starts) == len(stops) == 960','assert len(starts) == len(stops) == 96'),
            ("assert len({r['session'] for r in starts}) == 30","assert len({r['session'] for r in starts}) == 3")]
    # Only path relocation is permitted on the full thirty-cycle base.
    adapter=method['sourceEdits'][1]
    assert Path(adapter['original'])==ROOT/'scripts/engine/check-r16-player-lifecycle-dpi150-window.py'
    assert len(adapter['patches'])==2
    assert [p['original'] for p in adapter['patches']]==[
        "Path(__file__).with_name('check-r16-player-lifecycle-window.py')",
        "Path(__file__).with_name('check-r16-mixed-player-dpi150-input-window.py')"]
    for label in ['reference','measured'] if control else ['measured']:
        command=read(out/label/'command.json')
        assert command['exit']==0 and command['environment']==method['environment']
        expected_binary=str(ROOT/'target/release/ai-game-player.exe') if label=='reference' else method['binary']
        assert command['command'][1:3]==['-X','utf8']
        assert command['command'][3:]==[adapter['generated'],expected_binary,method['package'],str(out/label)]
        value=read(out/label/'result.json')
        assert value['command']==[expected_binary,'--package',method['package'],'--native-window-input-trace','--native-audio-cursor-trace','--audio-device-stdio']
    return report,method

def coverage(window,cycles):
    value=read(window/'result.json');events=value['trace']
    raw=[]
    for line in (window/'stderr.txt').read_text(encoding='utf8').splitlines():
        try:event=json.loads(line)
        except ValueError:
            assert 'native-window-input-trace/1' not in line
            continue
        if event.get('kind')=='native-window-input-trace/1':raw.append(event)
    assert raw==events
    presents=[r for r in events if r['stage']=='present-submitted']
    assert len({r['sequence'] for r in presents})==len(presents)
    live=[];idle=[];summary=[]
    for r in presents:
        assert 'uiResources' in r['details'] and 'uiTextureResidency' in r['details']
        (idle if r['details']['uiResources'] is None else live).append(r)
    for c in value['cycles']:
        frames=c['frames']
        assert len(frames)==120 and len({r['rgbSha256'] for r in frames})==120
        selected=[r for r in live if c['openSequence']<=r['sequence']<=c['liveEndSequence']]
        assert len(selected)>=120
        assert all(r['details']['uiResources']['paintNodes']==24 for r in selected)
        commits=[r for r in events if c['openSequence']<r['sequence']<=c['liveEndSequence'] and r['stage']=='inputs-committed']
        assert len(commits)==c['committedTicks']>=120
        for f in frames:
            assert f['precedingPresentSequence']<f['observedTraceSequence']
            assert any(r['sequence']==f['precedingPresentSequence'] for r in presents)
            assert any(f['precedingPresentSequence']<r['sequence']<=f['observedTraceSequence'] for r in presents)
        summary.append(dict(cycle=c['cycle'],captures=120,liveResourceFrames=len(selected),committedTicks=len(commits)))
    assert len(summary)==cycles and len(live)+len(idle)==len(presents)
    return dict(status='PASS',exactRawPresentCoverage=True,presentedFrames=len(presents),liveResourceFrames=len(live),idleResourceFrames=len(idle),perCycle=summary)

def rejection_controls(window):
    """Modify detached report/trace pairs; real windows and files remain untouched."""
    source=read(window/'result.json');controls=[]
    first=next(i for i,r in enumerate(source['trace']) if r['stage']=='present-submitted' and r['details']['uiResources'])
    second=next(i for i in range(first+1,len(source['trace'])) if source['trace'][i]['stage']=='present-submitted' and source['trace'][i]['details']['uiResources'])
    idle=next(i for i,r in enumerate(source['trace']) if r['stage']=='present-submitted' and r['details']['uiResources'] is None)
    def reject(name,change):
        value=copy.deepcopy(source);change(value)
        original_read=producer.read; original_text=Path.read_text
        def detached_read(path):
            return value if Path(path)==window/'result.json' else original_read(path)
        raw='\n'.join(json.dumps(r) for r in value['trace'])+'\n'
        def detached_text(path,*args,**kwargs):
            return raw if path==window/'stderr.txt' else original_text(path,*args,**kwargs)
        with patch.object(producer,'read',detached_read),patch.object(Path,'read_text',detached_text):
            try:producer.assess(window,3,True)
            except (AssertionError,KeyError,TypeError,ValueError):
                controls.append(dict(id=name,status='PASS'));return
        raise AssertionError('Accepted invalid resource report: '+name)
    def ui(v,index=first):return v['trace'][index]['details']['uiResources']
    reject('missing-cycle',lambda v:v['cycles'].pop())
    reject('missing-composed-capture',lambda v:v['cycles'][0]['frames'].pop())
    reject('duplicate-composed-capture',lambda v:v['cycles'][0]['frames'].__setitem__(1,copy.deepcopy(v['cycles'][0]['frames'][0])))
    reject('missing-present-counter',lambda v:v['trace'][first]['details'].pop('uiResources'))
    reject('null-live-counter',lambda v:v['trace'][first]['details'].__setitem__('uiResources',None))
    reject('negative-glyph-residency',lambda v:ui(v)['glyphResidency'].__setitem__('payloadBytes',-1))
    reject('over-glyph-payload-budget',lambda v:ui(v)['glyphResidency'].__setitem__('payloadBytes',33554433))
    reject('over-glyph-entry-budget',lambda v:ui(v)['glyphResidency'].__setitem__('entries',2049))
    reject('nonfinite-work-counter',lambda v:ui(v)['work'].__setitem__('stateNodes',float('nan')))
    reject('full-tree-text-rebuild',lambda v:ui(v,second).__setitem__('paintNodesBuilt',ui(v)['paintNodesBuilt']+24))
    reject('repeat-stable-layout',lambda v:ui(v,second)['work'].__setitem__('layoutNodes',ui(v)['work']['layoutNodes']+24))
    reject('repeat-stable-list-selection',lambda v:ui(v,second)['work'].__setitem__('rangeSelections',ui(v)['work']['rangeSelections']+1))
    reject('over-visible-policy',lambda v:ui(v)['work'].__setitem__('maxVisibleNodes',200))
    reject('wrong-retained-paint-membership',lambda v:ui(v).__setitem__('paintNodes',200))
    reject('over-renderer-ui-texture-budget',lambda v:v['trace'][first]['details']['uiTextureResidency'].__setitem__('payloadBytes',268435457))
    reject('texture-owner-without-cache-entry',lambda v:v['trace'][first]['details']['uiTextureResidency'].__setitem__('owners',999))
    reject('idle-retained-ui-texture',lambda v:v['trace'][idle]['details']['uiTextureResidency'].__setitem__('payloadBytes',4))
    reject('failed-retirement',lambda v:v['cycles'][0]['retirementEvent']['details']['retirement'].__setitem__('status','failed'))
    reject('nonzero-terminal-glyph',lambda v:v['cycles'][0]['retirementEvent']['details']['retirement']['after']['glyphResidency'].__setitem__('entries',1))
    reject('original-native-rss-budget',lambda v:v['cycles'][0].__setitem__('growthMiB',33))
    reject('original-native-close-budget',lambda v:v['cycles'][0].__setitem__('closeMs',2001))
    reject('truncated-audio',lambda v:v['audio'].__setitem__('truncated',True))
    reject('missing-audio-voice-start',lambda v:v['audio']['records'].pop(next(i for i,r in enumerate(v['audio']['records']) if r['stage']=='device-start-accepted')))
    reject('duplicate-trace-sequence',lambda v:v['trace'][1].__setitem__('sequence',v['trace'][0]['sequence']))
    reject('explicit-trace-truncation',lambda v:v['trace'][first].__setitem__('stage','trace-truncated'))
    return dict(status='PASS',rejected=len(controls),controls=controls,realSourceAndWindowUntouched=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--full',type=Path)
    args=parser.parse_args()
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=BASE));bindings={str(Path(__file__).resolve()):sha(__file__)};cases=[]
    def case(name,fn):
        try:cases.append(dict(id=name,status='PASS',details=fn()))
        except Exception:cases.append(dict(id=name,status='FAIL',error=traceback.format_exc()))
    def control():
        report,method=source_replay(CONTROL,True,bindings)
        reference=producer.assess(CONTROL/'reference',3,False)
        measured=producer.assess(CONTROL/'measured',3,True)
        comparison=producer.comparison(CONTROL/'reference',CONTROL/'measured')
        assert report['details']==dict(reference=reference,measured=measured,comparison=comparison)
        return dict(status='PASS',controlOnly=True,comparison=comparison,measured=measured,coverage=coverage(CONTROL/'measured',3),sourceEdits=method['sourceEdits'])
    case('original-three-cycle-reference-and-isolated-native-measurement-control',control)
    case('native-resource-assessor-rejection-controls',lambda:rejection_controls(CONTROL/'measured'))
    if args.full:
        def full():
            report,method=source_replay(args.full.resolve(),False,bindings)
            observed=producer.assess(args.full.resolve()/'measured',30,True)
            assert report['details']==dict(measured=observed)
            assert str(CONTROL/'result.json') in method['hashes']
            return dict(status='PASS',controlOnly=False,observation=observed,coverage=coverage(args.full.resolve()/'measured',30))
        case('current-native-thirty-cycle-original-workload-and-all-present-resource-coverage',full)
    changed=[p for p,s in bindings.items() if sha(p)!=s]
    failures=[c for c in cases if c['status']!='PASS']
    report=dict(identity='r16-native-ui-resource-audit/1',status='PASS' if not failures and not changed else 'FAIL',full=args.full is not None,
        qualification='NOT_RUN',cases=cases,failures=failures,skips=[],changedInputs=changed,hashes=bindings,
        artifactHashes={},scope='Native actual144DPI UI CPU glyph/layout and declared RGBA cache payload; no GPU completion/RSS trend/C2 historical failure resolution.')
    write(out/'result.json',report)
    print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],cases=[dict(id=c['id'],status=c['status'],error=c.get('error')) for c in cases])))
    return 0 if report['status']=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
