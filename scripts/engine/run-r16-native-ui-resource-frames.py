"""Original native lifecycle with isolated per-present resource measurements."""
import argparse
from bisect import bisect_right
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback
from PIL import Image

ROOT=Path(__file__).resolve().parents[2]
CONTRACT=ROOT/'docs/testing/R16-NATIVE-UI-RESOURCE-FRAMES.json'
BASE=ROOT/'artifacts/engine-functional/r16-native-ui-resource-frames'
BUILD=BASE/'build-audit-q2d56kaj/result.json'
FIXTURE=ROOT/'artifacts/engine-functional/R16/native-ui-resource-fixture/run-iQSWSi/result.json'

def sha(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def read(path):return json.loads(Path(path).read_text(encoding='utf8'))
def write(path,value):Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def checked(path):
    value=read(path)
    assert value['status']=='PASS' and not value['failures'] and not value['skips'] and not value['changedInputs'],str(path)
    for role in ['hashes','artifactHashes']:
        for p,expected in value.get(role,{}).items():assert sha(ROOT/p)==expected,p
    return value

def prepare(out,control):
    contract=read(CONTRACT)
    assert contract['identity']=='r16-native-ui-resource-frames/3'
    build=checked(BUILD); fixture=checked(FIXTURE)
    details=fixture['cases'][0]['details']
    assert details['exactJsonAndBytes'] and sha(details['originalPackage'])==sha(details['currentPackage'])==details['packageSha256']
    bindings={str(p):sha(p) for p in [Path(__file__).resolve(),CONTRACT,BUILD,FIXTURE,ROOT/'target/release/ai-game-player.exe',Path(build['binary'])]}
    for receipt in [build,fixture]:
        for role in ['hashes','artifactHashes']:bindings.update({str((ROOT/p).resolve()):s for p,s in receipt.get(role,{}).items()})
    changes=[]
    def generate(original,target,replacements):
        text=original.read_text(encoding='utf8'); patches=[]
        for before,after in replacements:
            assert text.count(before)==1,(before,text.count(before))
            text=text.replace(before,after)
            patches.append(dict(original=before,replacement=after,occurrences=1))
        target.write_text(text,encoding='utf8')
        changes.append(dict(original=str(original),originalSha256=sha(original),generated=str(target),generatedSha256=sha(target),patches=patches))
        bindings[str(original)]=sha(original)
    base=out/'lifecycle-base.py'
    patches=[("Path(__file__).with_name('check-r16-mixed-player-input-window.py')",'Path('+repr(str(ROOT/'scripts/engine/check-r16-mixed-player-input-window.py'))+')'),
        ("Path(__file__).with_name('owned-process-tree.py').resolve()",'Path('+repr(str(ROOT/'scripts/engine/owned-process-tree.py'))+').resolve()')]
    if control:
        patches.extend([('for cycle in range(30):','for cycle in range(3):'),('assert len(starts) == len(stops) == 960','assert len(starts) == len(stops) == 96'),("assert len({r['session'] for r in starts}) == 30","assert len({r['session'] for r in starts}) == 3")])
    generate(ROOT/contract['baseHelper'],base,patches)
    collector=out/'lifecycle-150.py'
    generate(ROOT/contract['originalHelper'],collector,[
        ("Path(__file__).with_name('check-r16-player-lifecycle-window.py')",'Path('+repr(str(base))+')'),
        ("Path(__file__).with_name('check-r16-mixed-player-dpi150-input-window.py')",'Path('+repr(str(ROOT/'scripts/engine/check-r16-mixed-player-dpi150-input-window.py'))+')')])
    for p in ['scripts/engine/check-r16-mixed-player-input-window.py','scripts/engine/check-r16-mixed-player-dpi150-input-window.py','scripts/engine/owned-process-tree.py']:
        bindings[str(ROOT/p)]=sha(ROOT/p)
    method=dict(identity='r16-native-ui-resource-collection/1',controlOnly=control,cycles=3 if control else 30,
        buildAdmission=str(BUILD),fixtureAdmission=str(FIXTURE),package=details['originalPackage'],
        binary=build['binary'],binarySha256=build['binarySha256'],environment={'AI_GAME_PLAYER_OBSERVE_UI_WORK':'1'},
        sourceEdits=changes,hashes=bindings,productChanges=False,qualification='NOT_RUN')
    write(out/'method.json',method)
    return collector,method

def number(value):
    assert isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value) and value>=0,value
    return value
def counters(value,keys):
    assert isinstance(value,dict) and set(value)==set(keys),value
    for v in value.values():number(v)

def assess(window,cycles,observed):
    value=read(window/'result.json'); limits=read(CONTRACT)['limits']
    assert value['status']=='PASS' and not value['failures'] and not value['skips']
    assert value['dpi']==1.5 and value['clientPhysical']==[1920,1080]
    assert value['monitorSelection']['verifiedWindowDpi']==144
    assert len(value['cycles'])==cycles and [c['cycle'] for c in value['cycles']]==list(range(1,cycles+1))
    assert all(c['pid']==value['pid'] and c['birthFiletime100ns']==value['birthFiletime100ns'] for c in value['cycles'])
    assert len(value['inventories'])==cycles+1
    for c in value['cycles']:
        assert c['status']=='PASS' and len(c['frames'])==120 and c['committedTicks']>=120
        assert c['closeMs']<=limits['closeMs'] and c['growthMiB']<=limits['originalNativeRssGrowthMiB']
        assert len({f['rgbSha256'] for f in c['frames']})==120
        for f in c['frames']:
            assert sha(window/f['path'])==f['pngSha256']
            with Image.open(window/f['path']) as image:
                assert image.size==(f['width'],f['height']) and hashlib.sha256(image.convert('RGB').tobytes()).hexdigest()==f['rgbSha256']
    audio=value['audio']; assert audio['status']=='complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
    starts=[r for r in audio['records'] if r['stage']=='device-start-accepted']; stops=[r for r in audio['records'] if r['stage']=='device-stop-issued']
    assert len(starts)==len(stops)==cycles*32 and len({r['session'] for r in starts})==cycles
    assert value['close']['ok'] and value['close']['close']['status']=='completed'
    trace=value['trace']; raw=[]
    for line in (window/'stderr.txt').read_text(encoding='utf8').splitlines():
        try:row=json.loads(line)
        except ValueError:
            assert 'native-window-input-trace/1' not in line,line[:200]
            continue
        if row.get('kind')=='native-window-input-trace/1':raw.append(row)
    assert trace==raw and 0<len(trace)<=limits['traceRecords']
    assert not any(r['stage']=='trace-truncated' for r in trace)
    sequence=[r['sequence'] for r in trace]; assert sequence==sorted(set(sequence))
    presents=[r for r in trace if r['stage']=='present-submitted']; retired=[r for r in trace if r['stage']=='ui-retired']
    commit_sequences=[r['sequence'] for r in trace if r['stage']=='inputs-committed']
    assert len(retired)==cycles and all(c['retirementEvent']==r for c,r in zip(value['cycles'],retired))
    peaks=dict(glyphEntries=0,glyphPayloadBytes=0,glyphLeasedEntries=0,textureEntries=0,texturePayloadBytes=0)
    live=idle=incremental=unchanged=maintenance=0; previous=None
    for row in presents:
        details=row['details']
        if not observed:
            assert 'uiResources' not in details and 'uiTextureResidency' not in details
            continue
        assert 'uiResources' in details and 'uiTextureResidency' in details
        texture=details['uiTextureResidency']; assert set(texture)=={'owners','entries','payloadBytes','work'}
        counters(texture['work'],['uploads','uploadedBytes','cacheHits'])
        for key in ['owners','entries','payloadBytes']:number(texture[key])
        assert texture['entries']==texture['owners'] and texture['payloadBytes']<=limits['uiTexturePayloadBytes']
        ui=details['uiResources']
        if ui is None:
            assert texture['owners']==texture['entries']==texture['payloadBytes']==0
            idle+=1; previous=None; continue
        live+=1
        assert ui['version']=='native-ui-window/2' and ui['closed'] is False and ui['document'] in ['ui:main','ui:alternate']
        assert re_sha(ui['sourceSha256']) and len(ui['viewport'])==2 and all(number(v)>0 for v in ui['viewport']) and number(ui['dpi'])>0
        counters(ui['work'],['layoutNodes','stateNodes','rangeSelections','maxVisibleNodes'])
        counters(ui['glyphWork'],['acceptedRequests','hits','rasterizations','evictions'])
        counters(ui['glyphResidency'],['entries','payloadBytes','leasedEntries'])
        glyph=ui['glyphResidency']
        assert 0<glyph['entries']<=limits['glyphEntries'] and 0<glyph['payloadBytes']<=limits['glyphPayloadBytes'] and 0<glyph['leasedEntries']<=glyph['entries']
        assert ui['paintNodes']==24 and ui['work']['maxVisibleNodes']==24 and number(ui['paintItems'])>0
        number(ui['paintNodesBuilt'])
        assert texture['owners']<=glyph['entries']+1
        peaks={k:max(v,dict(glyphEntries=glyph['entries'],glyphPayloadBytes=glyph['payloadBytes'],glyphLeasedEntries=glyph['leasedEntries'],textureEntries=texture['entries'],texturePayloadBytes=texture['payloadBytes'])[k]) for k,v in peaks.items()}
        if previous and all(ui[k]==previous['details']['uiResources'][k] for k in ['document','sourceSha256','viewport','dpi']):
            old=previous['details']['uiResources']; delta=ui['paintNodesBuilt']-old['paintNodesBuilt']
            assert 0<=delta<=1,('text-only paint leaf count',previous['sequence'],row['sequence'],delta)
            assert ui['work']['layoutNodes']==old['work']['layoutNodes'] and ui['work']['rangeSelections']==old['work']['rangeSelections']
            commits=bisect_right(commit_sequences,row['sequence'])-bisect_right(commit_sequences,previous['sequence'])
            assert 0<=ui['work']['stateNodes']-old['work']['stateNodes']<=commits
            for key in ui['glyphWork']:assert ui['glyphWork'][key]>=old['glyphWork'][key]
            if delta:incremental+=1
            else:unchanged+=1
        else:maintenance+=1
        previous=row
    for i,(c,event) in enumerate(zip(value['cycles'],retired)):
        retirement=event['details']['retirement']; assert retirement['status']=='completed'
        after=retirement['after']; assert after['closed'] and after['retained']==[] and after['paintNodes']==after['paintItems']==0
        assert after['glyphResidency']=={'entries':0,'leasedEntries':0,'payloadBytes':0}
        assert retirement['before']['paintNodes']==24 and len(retirement['before']['retained'])==24
        assert len([r for r in trace if c['openSequence']<r['sequence']<=c['liveEndSequence'] and r['stage']=='inputs-committed'])==c['committedTicks']
        active=[r for r in presents if c['openSequence']<=r['sequence']<=c['liveEndSequence']]
        assert len(active)>=120
        if observed:
            assert all(r['details']['uiResources'] and r['details']['uiResources']['dpi']==1.5 and r['details']['uiResources']['viewport']==[1280,720] for r in active)
            next_open=value['cycles'][i+1]['openSequence'] if i+1<cycles else trace[-1]['sequence']+1
            closed=[r for r in presents if event['sequence']<r['sequence']<next_open and r['details']['uiResources'] is None]
            assert len(closed)>=4
    if observed:assert live>=cycles*120 and idle>=cycles*4 and incremental>=cycles*119
    return dict(status='PASS',cycles=cycles,frames=cycles*120,committedTicks=sum(c['committedTicks'] for c in value['cycles']),
        audioPairs=len(starts),presentedFrames=len(presents),liveResourceFrames=live,idleResourceFrames=idle,
        incrementalPaintFrames=incremental,unchangedPaintFrames=unchanged,sourceOrViewportMaintenanceFrames=maintenance,
        allFrameCoverage=observed,peaks=peaks,retirements=cycles,maxCloseMs=max(c['closeMs'] for c in value['cycles']),maxGrowthMiB=value['maxGrowthMiB'])

def re_sha(value):return isinstance(value,str) and len(value)==64 and all(c in '0123456789abcdef' for c in value)
def comparison(reference,measured):
    a=read(reference/'result.json'); b=read(measured/'result.json'); rows=[]
    def semantic(value):
        result={k:v for k,v in value.items() if k not in ['work','glyphWork','paintNodesBuilt','paintItems','glyphResidency']}
        result['retained']=[{**n,'text':'<dynamic tick>' if n['id']=='row-000' else n['text']} for n in result['retained']]
        return result
    for x,y in zip(a['cycles'],b['cycles']):
        for phase in ['before','after']:
            assert semantic(x['retirementEvent']['details']['retirement'][phase])==semantic(y['retirementEvent']['details']['retirement'][phase])
        for panel in ['live-panel','closed-panel']:
            relative='cycle-'+str(x['cycle']).zfill(2)+'/'+panel+'.png'
            with Image.open(reference/relative) as left,Image.open(measured/relative) as right:
                assert left.size==right.size==(960,870)
                p=bytearray(left.convert('RGB').tobytes()); q=bytearray(right.convert('RGB').tobytes())
                if panel=='live-panel':
                    for row in range(96,132):
                        start=(row*960+24)*3; end=(row*960+936)*3
                        p[start:end]=q[start:end]=bytes(end-start)
                assert p==q,relative
                rows.append(dict(path=relative,staticRgbSha256=hashlib.sha256(p).hexdigest(),dynamicRowExcluded=panel=='live-panel'))
    return dict(status='PASS',cycles=3,semanticRetirementsExact=True,staticPixelsExact=True,panels=rows,
        exclusions=['row-000 dynamic tick text/rectangle','work/paintItems/glyph residency counts tied to independent tick counts','nondeterministic clocks/process/session identifiers'],
        scope='Both use existing observeWork=1; not general default/on equivalence and not historical C2 failure resolution.')

def run_window(out,label,collector,binary,package):
    window=out/label; window.mkdir()
    command=[sys.executable,'-X','utf8',str(collector),str(binary),str(package),str(window)]
    environment=os.environ.copy();environment['AI_GAME_PLAYER_OBSERVE_UI_WORK']='1'
    print(json.dumps(dict(phase='window',label=label,path=str(window),command=command)),flush=True)
    with (window/'collector.stdout.txt').open('w',encoding='utf8') as stdout,(window/'collector.stderr.txt').open('w',encoding='utf8') as stderr:
        result=subprocess.run(command,cwd=ROOT,env=environment,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
    write(window/'command.json',dict(command=command,exit=result.returncode,environment={'AI_GAME_PLAYER_OBSERVE_UI_WORK':'1'}))
    assert result.returncode==0,(label,(window/'collector.stdout.txt').read_text(encoding='utf8')[-3000:])
    return window

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--full',action='store_true')
    parser.add_argument('--control',type=Path,help='Required passing three-cycle control receipt before --full')
    parser.add_argument('--assess',type=Path)
    args=parser.parse_args()
    if args.assess:
        print(json.dumps(assess(args.assess,30 if args.full else 3,True)));return 0
    out=Path(tempfile.mkdtemp(prefix='full-' if args.full else 'control-',dir=BASE)); failure=None;method={};details={}
    print(json.dumps(dict(output=str(out))),flush=True)
    try:
        collector,method=prepare(out,not args.full)
        if args.full:
            assert args.control is not None,'Exact control receipt required'
            control=checked(args.control)
            assert control['controlOnly'] and control['details']['comparison']['status']=='PASS'
            assert control['binarySha256']==method['binarySha256'] and control['contractSha256']==sha(CONTRACT)
            method['hashes'][str(args.control.resolve())]=sha(args.control)
            write(out/'method.json',method)
            measured=run_window(out,'measured',collector,method['binary'],method['package'])
            details['measured']=assess(measured,30,True)
        else:
            reference=run_window(out,'reference',collector,ROOT/'target/release/ai-game-player.exe',method['package'])
            details['reference']=assess(reference,3,False)
            measured=run_window(out,'measured',collector,method['binary'],method['package'])
            details['measured']=assess(measured,3,True)
            details['comparison']=comparison(reference,measured)
        for p,expected in method['hashes'].items():assert sha(p)==expected,p
        write(out/'assessment.json',details)
    except Exception:failure=traceback.format_exc()
    report=dict(identity='r16-native-ui-resource-frames/1',status='FAIL' if failure else 'PASS',controlOnly=not args.full,
        binarySha256=method.get('binarySha256'),contractSha256=sha(CONTRACT),qualification='NOT_RUN',details=details,
        failures=[] if failure is None else [failure],skips=[],changedInputs=[],hashes=method.get('hashes',{}),
        artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()},scope=read(CONTRACT)['scope'])
    write(out/'result.json',report)
    print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],failure=failure)),flush=True)
    return 1 if failure else 0

if __name__=='__main__':raise SystemExit(main())
