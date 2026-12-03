"""Source-bound serial ordinary render/pose diagnosis; no qualification override."""
import bisect
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding = read(base/'build-binding.json')
package = read(base/'baseline.json')['package']['path']
out = Path(tempfile.mkdtemp(prefix='render-publication-', dir=root/'artifacts/engine-product/N08'))
(out/'method.py').write_bytes(Path(__file__).read_bytes())
hashes = {**binding['sourceHashes'], binding['executable']:binding['executableSha256'],
          package:sha(package), str(Path(__file__).resolve()):sha(__file__)}
report = dict(identity='render-publication-diagnosis/1',status='RUNNING',build=str(base/'build-binding.json'),
              hashes=hashes,qualification='NOT_RUN_DIAGNOSTIC',warmupPresentations=600,formalPresentations=3600)
def save(): (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
def stats(values):
    assert values and all(math.isfinite(v) and v>=0 for v in values)
    s=sorted(values)
    return dict(count=len(s),totalMs=sum(s),meanMs=sum(s)/len(s),p50Ms=s[math.ceil(len(s)*.5)-1],
                p95Ms=s[math.ceil(len(s)*.95)-1],p99Ms=s[math.ceil(len(s)*.99)-1],maxMs=s[-1])
try:
    for p,h in hashes.items(): assert sha(p)==h,p
    command=[binding['executable'],'--package',package,'--native-window-input-trace','--profile-frames','4200']
    report['command']=command;save();print(json.dumps(dict(out=str(out),status='MEASURING')),flush=True)
    with (out/'stdout.txt').open('xb') as stdout,(out/'stderr.txt').open('xb') as stderr:
        child=subprocess.run(command,cwd=root,stdout=stdout,stderr=stderr,
            env={**os.environ,'AI_GAME_PLAYER_RENDER_TIMELINE':'1'},timeout=140,creationflags=subprocess.CREATE_NO_WINDOW)
    report['exit']=child.returncode
    raw=[json.loads(l) for l in (out/'stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
    traces=[r for r in raw if r.get('kind')=='render-publication-timeline/1']
    assert {t['owner'] for t in traces}=={'interaction','simulation','preparation','render'} and len(traces)==4
    assert all(t['status']=='MEASURED' and t['omitted']==0 for t in traces)
    events=[{**r,'owner':t['owner']} for t in traces for r in t['rows']]
    assert all(isinstance(r['tick'],int) and 0<=r['startNs']<=r['endNs'] for r in events)
    bystage={}
    for row in events: bystage.setdefault(row['stage'],[]).append(row)
    for rows in bystage.values(): rows.sort(key=lambda r:r['startNs'])
    presents=bystage['render.presented'];assert len(presents)==4200
    first=presents[599]['endNs'];last=presents[-1]['endNs']
    warm=lambda rows:[r for r in rows if first<r['startNs']<=last]
    report['phases']={stage:stats([(r['endNs']-r['startNs'])/1e6 for r in warm(rows)])
        for stage,rows in bystage.items() if any(r['endNs']>r['startNs'] for r in rows) and warm(rows)}
    required=['render.frame','render.install-ui','render.device-poll','render.demand','render.controller',
              'render.resources-upload','render.acquire','render.encode','render.encoder-finish','render.submit','render.present',
              'pose.submit-to-map-dispatch','pose.map-to-publication']
    assert all(stage in report['phases'] for stage in required),set(required)-set(report['phases'])
    completed={(r['tick'],r['startNs']):r['endNs'] for r in bystage['pose.map-to-publication']}
    report['posePublicationWait']=stats([(completed[(r['tick'],r['endNs'])]-r['startNs'])/1e6 for r in warm(bystage['pose.submit-to-map-dispatch'])])
    # Per-Tick preparation timelines are single-world diagnostics, never mixed with restores.
    points={stage:{r['tick']:r['startNs'] for r in bystage[stage]} for stage in
        ['simulation.committed','preparation.queued','preparation.start','preparation.end','preparation.ready','window.delivered','window.installed']}
    segments=[('commitToPreparationQueue','simulation.committed','preparation.queued'),
        ('preparationQueue','preparation.queued','preparation.start'),('preparationWork','preparation.start','preparation.end'),
        ('preparationPublication','preparation.end','preparation.ready'),('readyToWindow','preparation.ready','window.delivered'),
        ('windowInstall','window.delivered','window.installed')]
    report['delivery']={}
    for label,a,b in segments:
        ticks=sorted(set(points[a])&set(points[b]));pairs=[(points[a][t],points[b][t]) for t in ticks if first<points[b][t]<=last]
        assert len(pairs)>3000 and all(y>=x for x,y in pairs),(label,len(pairs))
        report['delivery'][label]=stats([(y-x)/1e6 for x,y in pairs])
    lookup={stage:([r['startNs'] for r in rows],rows) for stage,rows in bystage.items()}
    def before(stage,at):
        times,rows=lookup[stage];i=bisect.bisect_right(times,at)-1
        return rows[i] if i>=0 else None
    frames=[]
    for i,p in enumerate(presents):
        if i<600: continue
        frame=before('render.frame',p['startNs']);assert frame and frame['startNs']<=p['startNs']<=frame['endNs']
        admit=before('window.render-admit',frame['startNs']);assert admit and admit['tick']==p['tick']==frame['tick']
        pose=before('pose.draw',p['startNs']);assert pose and frame['startNs']<=pose['startNs']<=p['startNs']
        frontiers={stage:before(stage,admit['startNs']) for stage in ['simulation.committed','preparation.ready','window.installed']}
        row=dict(presentation=i+1,tick=p['tick'],previousTick=presents[i-1]['tick'],
            repeated=p['tick']==presents[i-1]['tick'],gapMs=(p['startNs']-presents[i-1]['startNs'])/1e6,
            admitNs=admit['startNs'],startNs=frame['startNs'],presentNs=p['startNs'],
            executionMs=(frame['endNs']-frame['startNs'])/1e6,prePresentMs=(p['startNs']-frame['startNs'])/1e6,poseTick=pose['relatedTick'],
            frontiers={k:v['tick'] if v else None for k,v in frontiers.items()})
        if p['tick'] in points['simulation.committed']:
            row['commitToPresentMs']=(p['startNs']-points['simulation.committed'][p['tick']])/1e6
        row['phases']={stage:(r['endNs']-r['startNs'])/1e6 for stage in required if stage!='render.frame'
            and (r:=before(stage,p['startNs'])) and frame['startNs']<=r['startNs']<=p['startNs']}
        assert all(stage in row['phases'] for stage in required if not stage.startswith('pose.') and stage!='render.frame'),row['presentation']
        if row['repeated']:
            row['reason']=('preparation-not-ready' if row['frontiers']['simulation.committed']>row['tick'] and row['frontiers']['preparation.ready']<=row['tick'] else 'delivery-not-installed' if row['frontiers']['preparation.ready']>row['tick'] else 'no-new-commit')
            later=[at for tick,at in points['preparation.ready'].items() if tick>row['tick'] and at>=admit['startNs']]
            row['nextReadyAfterAdmissionMs']=(min(later)-admit['startNs'])/1e6 if later else None
        frames.append(row)
    assert len(frames)==3600 and all(r['poseTick'] is not None and r['poseTick']<=r['tick'] for r in frames)
    (out/'frames.json').write_text(json.dumps(frames,indent=2),encoding='utf8')
    report['presentation']=dict(count=len(frames),repeated=sum(r['repeated'] for r in frames),
        poseLagTicks=sorted(set(r['tick']-r['poseTick'] for r in frames)),
        poseLagHistogram={lag:sum(r['tick']-r['poseTick']==lag for r in frames) for lag in sorted(set(r['tick']-r['poseTick'] for r in frames))},
        prePresent=stats([r['prePresentMs'] for r in frames]),
        latePublications=len(warm(bystage.get('pose.late-publication',[]))),completionPublications=len(warm(bystage.get('pose.collected-after-submit',[]))),busyAdmissions=len(warm(bystage.get('window.render-busy',[]))),
        gap=stats([r['gapMs'] for r in frames]),commitToPresent=stats([r['commitToPresentMs'] for r in frames]),
        repeats=[r for r in frames if r['repeated']],tails=sorted(frames,key=lambda r:r['gapMs'],reverse=True)[:20])
    end=next(r for r in raw if r.get('stage')=='window-loop-ended')['details']
    assert end['failure'] is None and end['renderService']['retired']
    assert child.returncode==0,'CHILD_FAILED'
    for p,h in hashes.items(): assert sha(p)==h,p
    report['trace']=dict(path=str(out/'stderr.txt'),sha256=sha(out/'stderr.txt'))
    report['frames']=dict(path=str(out/'frames.json'),sha256=sha(out/'frames.json'))
    report['status']='MEASURED_NOT_QUALIFIED'
except Exception as error: report.update(status='FAIL',error=str(error))
finally:
    save();print(json.dumps(dict(out=str(out),status=report['status'],error=report.get('error'),
        phases={k:round(v['p95Ms'],4) for k,v in report.get('phases',{}).items()},
        repeated=report.get('presentation',{}).get('repeated'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
