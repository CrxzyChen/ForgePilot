"""Serial ordinary windows; never rebuild or run competing GPU work in measurement."""
from pathlib import Path
import json,subprocess,sys
root=Path(__file__).resolve().parents[2];base=Path(sys.argv[1]).resolve()
assert base.is_relative_to(root/'artifacts/engine-product/N08')
state=base/'replacement-verification.json';assert not state.exists()
report=dict(status='RUNNING',steps=[],journeys={})
def save():state.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
def run(name,args,timeout=900):
    print(json.dumps(dict(starting=name)),flush=True)
    stdout=base/(name+'.replacement.stdout');stderr=base/(name+'.replacement.stderr')
    row=dict(name=name,status='RUNNING',command=args,stdout=str(stdout),stderr=str(stderr));report['steps'].append(row);save()
    with stdout.open('xb') as out,stderr.open('xb') as err:
        result=subprocess.run(args,cwd=root,stdout=out,stderr=err,timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
    row.update(exit=result.returncode,status='PASS' if result.returncode==0 else 'FAIL');save()
    text=stdout.read_text(encoding='utf8');print(json.dumps(dict(finished=name,exit=result.returncode,result=text[-1200:])),flush=True)
    assert result.returncode==0,name
    return json.loads(text.strip().splitlines()[-1]) if text.strip() else None
def node(script,*args):return ['node','scripts/engine-product/'+script,*map(str,args)]
def py(script,*args):return [sys.executable,'-X','utf8','scripts/engine-product/'+script,*map(str,args)]
try:
    prepared={}
    for mode in ['load','scene']:
        prepared[mode]=run('prepare-'+mode,node('prepare-replacement-journey.mjs',mode))['prepared']
    for mode in ['load','scene']:
        r=run('native-'+mode,node('check-replacement-native.mjs',prepared[mode]),90)
        report['journeys']['native-'+mode]=str(Path(r['out'])/'result.json');save()
    run('ordinary',py('verify-service-ordinary-paths.py',base),1500)
    ordinary=json.loads((base/'service-ordinary-results.json').read_text(encoding='utf8'))
    studio=ordinary['prepared']['studio']
    for mode in ['load','scene']:
        r=run('studio-'+mode,node('check-replacement-studio.mjs',studio,prepared[mode]),180)
        report['journeys']['studio-'+mode]=str(Path(r['out'])/'result.json');save()
    run('ordinary-review',py('review-tick-preparation-candidate.py',base))
    run('device-audio',py('verify-independent-audio.py',base),240)
    events={}
    for mode in ['mixed','ui']:
        r=run('event-loop-'+mode,py('measure-game-host-event-loop.py',base/'after',mode),180)
        events[mode]=str(Path(r['out'])/'result.json')
    rust=root/'artifacts/engine-product/N08/immutable-mesh-checks-i3s8npir/result.json'
    mixed=root/'artifacts/engine-product/N08/display-preparation-checks-zkxti0kl/result.json'
    run('audio-review',py('review-direct-audio.py',base,rust,events['mixed'],events['ui']))
    failures=[
        root/'artifacts/engine-product/N08/immutable-mesh-checks-zd8s8ewb/result.json',
        root/'artifacts/engine-product/N08/immutable-mesh-checks-p1uipmno/result.json',
        root/'artifacts/engine-product/N08/immutable-mesh-checks-t11fyael/result.json',
        root/'artifacts/engine-product/N08/immutable-mesh-checks-y2hyov00/result.json',
        root/'artifacts/engine-product/N08/replacement-journey-load-81IAV8/native-Fb0JBV/result.json',
        root/'artifacts/engine-product/N08/replacement-journey-load-HB2JjI/native-XrYpFP/schedule-wait-failure.json',
        root/'artifacts/engine-product/N08/host-services-verification-r7hlss5c/service-ordinary-results.json',
    ]
    config=base/'replacement-review-inputs.json'
    config.write_text(json.dumps(dict(base=str(base),rust=[str(rust)],mixed=str(mixed),journeys=report['journeys'],failures=list(map(str,failures))),indent=2)+'\n',encoding='utf8')
    run('replacement-review',py('review-replacement-preparation.py',config))
    report.update(status='PASS_REVIEWED_ORDINARY_REPLACEMENT_NOT_FULL_QUALIFICATION',events=events)
except Exception as error:report.update(status='FAIL',error=str(error))
finally:save();print(json.dumps(dict(path=str(state),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':raise SystemExit(1)
