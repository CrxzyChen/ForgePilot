"""Independent fixed-window numeric fixtures; no measured product claims."""
from copy import deepcopy
import json
from pathlib import Path
import tempfile

import memory_acceptance_policy as policy
import r17_memory_v3 as target


def fixture():
    events=[];ordinal=0;base=1_800_000_000_000
    for preset in ('2d','3d','mixed'):
        for phase in ('warm','measured'):
            for direction in ('forward','restore'):
                for block in range(1 if phase=='warm' else 3):
                    for boundary,offset in [('begin',0),('end',1800)]:
                        ms=base+ordinal*2000+offset
                        events.append(dict(identity='r17-memory-window-event/1',sequence=len(events),mode='source',preset=preset,
                            phase=phase,direction=direction,block=block,boundary=boundary,operations=8,beforeUnixMs=ms,afterUnixMs=ms,
                            monotonicNs=str(ms*1_000_000)))
                    ordinal+=1
    rows=[]
    for slot in range(481):
        a=(base+slot*100)*1_000_000
        processes=[dict(pid=p,parent=1,name='node.exe',birthFileTime100ns=str(p*100),snapshotBirth=str(p*100),
                        status='MEASURED',rssBytes=m*target.MIB,privateBytes=m*target.MIB) for p,m in [(1,10),(2,200),(3,2048)]]
        tree=dict(version='owned-process-native-snapshot/2',status='MEASURED',uncertainAncestry=[],rootPid=1,rootBirth='100',
                  beforeUnixNs=str(a),afterUnixNs=str(a+1_000_000),processes=processes)
        for metric in ('rssBytes','privateBytes'):tree[metric]=sum(p[metric] for p in processes)
        rows.append(dict(slot=slot,dueNs=slot*target.PERIOD,startedNs=slot*target.PERIOD,endedNs=slot*target.PERIOD+1_000_000,
                         sample=dict(status='MEASURED',observation=tree)))
    return dict(identity='r17-memory-v3-numeric-input/1',mode='source',preset='2d',control=dict(pid=2,birth='200')),events,rows


def main():
    active=policy.load_active_policy();profile=active['policy']['memoryEnvelopesMiB'][3];checks=[]
    def check(name,ok):
        if not ok:raise AssertionError(name)
        checks.append(dict(id=name,status='PASS'))
    def run(edit=None):
        m,e,s=fixture()
        if edit:edit(m,e,s)
        return target.evaluate(m,e,s,profile)
    flat=run()
    check('flat-complete-six-group-subcheck',flat['status']=='WITHIN_CONTROL_NUMERIC_ENVELOPE' and len(flat['groups'])==2
          and all(g['sampleCounts']==[17,17,17] for g in flat['groups']) and not flat['formalAdmission'])
    check('worker-does-not-inherit-control-budget',flat['diagnosticTreePeaksMiB']['rssBytes']>2048 and flat['peaksMiB']['rssBytes']==200)
    def bundled(m,e,s):
        m['mode']='bundled'
        for row in e:row['mode']='bundled'
    check('bundled-labels-separate-from-source',run(bundled)['status']=='WITHIN_CONTROL_NUMERIC_ENVELOPE')
    def change(m,e,s,forward,restore,metric='privateBytes'):
        groups=target.windows(e,m['mode'],m['preset'])
        for row in s:
            tree=row['sample']['observation'];a=int(tree['beforeUnixNs']);b=int(tree['afterUnixNs'])
            for g in groups:
                if a>=g['start'] and b<g['end']:
                    delta=int((forward if g['direction']=='forward' else restore)[g['block']]*target.MIB)
                    tree['processes'][1][metric]+=delta;tree[metric]+=delta
    growth=run(lambda m,e,s:change(m,e,s,[0,10,20],[20,10,0]))
    check('restore-shrinkage-cannot-cancel-forward-growth',growth['status']=='FAIL_CONTROL_NUMERIC_ENVELOPE'
          and growth['growthRiskMiB']==dict(positiveStageEndpoints=20,positiveStageSlopeWindows=30))
    both=run(lambda m,e,s:change(m,e,s,[0,4,8],[0,4,8]))
    check('two-stages-share-one-growth-budget',both['growthRiskMiB']['positiveStageSlopeWindows']==24
          and both['status']=='FAIL_CONTROL_NUMERIC_ENVELOPE')
    rss=run(lambda m,e,s:change(m,e,s,[0,40,80],[0,0,0],'rssBytes'))
    check('rss-only-growth-is-alert',rss['status']=='WITHIN_CONTROL_NUMERIC_ENVELOPE' and len(rss['alerts'])==1)
    def spike(m,e,s,value):
        tree=s[0]['sample']['observation'];tree['processes'][1]['privateBytes']=value*target.MIB
        tree['privateBytes']=sum(p['privateBytes'] for p in tree['processes'])
    for value,code in [(900,'FAIL_CAPACITY_MARGIN'),(1025,'FAIL_PEAK_BUDGET')]:
        r=run(lambda m,e,s:spike(m,e,s,value));check('warm-transient-'+code,any(f['code']==code for f in r['failures']))
    bad=[
        ('missing-events',lambda m,e,s:e.pop()),
        ('changed-operation-count',lambda m,e,s:e[8].update(operations=7)),
        ('changed-block-order',lambda m,e,s:e[8].update(block=0)),
        ('boolean-block',lambda m,e,s:e[0].update(block=False)),
        ('unknown-event-version',lambda m,e,s:e[0].update(identity='unknown')),
        ('source-bundle-mix',lambda m,e,s:e[0].update(mode='bundled')),
        ('clock-reversal',lambda m,e,s:e[3].update(monotonicNs='1')),
        ('missing-native-slot',lambda m,e,s:s.pop(60)),
        ('late-native-slot',lambda m,e,s:s[60].update(startedNs=s[60]['dueNs']+target.PERIOD+1)),
        ('unavailable-native-sample',lambda m,e,s:s[60]['sample'].update(status='UNAVAILABLE')),
        ('unproved-ancestry',lambda m,e,s:s[60]['sample']['observation'].update(uncertainAncestry=[2])),
        ('wrong-control-birth',lambda m,e,s:m['control'].update(birth='201')),
        ('nan-counter',lambda m,e,s:s[60]['sample']['observation']['processes'][1].update(privateBytes=float('nan'))),
        ('incoherent-tree',lambda m,e,s:s[60]['sample']['observation'].update(privateBytes=0)),
        ('boolean-control',lambda m,e,s:m['control'].update(pid=True)),
        ('actor-cannot-be-control',lambda m,e,s:m.update(control=dict(pid=1,birth='100'))),
    ]
    for name,edit in bad:
        r=run(edit);check(name,r['status']=='INCOMPLETE_EVIDENCE' and bool(r['errors']))
    # A group with no fully contained query is incomplete; do not move its boundaries.
    r=run(lambda m,e,s:e[9].update(beforeUnixMs=e[8]['afterUnixMs']+1,afterUnixMs=e[8]['afterUnixMs']+1))
    check('no-favorable-delayed-boundary-sample',r['status']=='INCOMPLETE_EVIDENCE')
    def missing_with_peak(m,e,s):
        spike(m,e,s,1025);s.pop(60)
    r=run(missing_with_peak)
    check('known-peak-failure-survives-incomplete-later-slot',r['status']=='INCOMPLETE_EVIDENCE'
          and any(f['code']=='FAIL_PEAK_BUDGET' for f in r['failures']) and r['peaksMiB']['privateBytes']==1025)
    case=dict(id='P89-02-C2',formalStatus='NOT_RUN',failures=['resource-retained'],skips=['unmeasured'])
    target.attach(case,dict(path='synthetic.json',sha256='a'*64),dict(identity='r17-memory-v3-result/1',
        status='WITHIN_CONTROL_NUMERIC_ENVELOPE',qualification='NOT_RUN',formalAdmission=False,memoryAcceptancePolicy=active['reference']))
    check('numeric-reference-preserves-original-resource-failure',case['formalStatus']=='NOT_RUN'
          and case['failures']==['resource-retained'] and case['skips']==['unmeasured'])
    out=Path(tempfile.mkdtemp(prefix='r17-numeric-controls-',dir=policy.ROOT/'artifacts/engine-functional/memory-v3-adoption'))/'result.json'
    result=dict(identity='r17-memory-v3-controls/1',status='PASS_CONTROLS_ONLY',controls=checks,failures=[],skips=[],
                hashes=dict(active['hashes']),qualification='NOT_RUN',formalAdmission=False)
    for path in [Path(__file__),Path(target.__file__),policy.ROOT/'docs/testing/R17-MEMORY-v3-WINDOW.json']:
        r=policy.reference(path);result['hashes'][r['path']]=r['sha256']
    out.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(dict(result=str(out),controls=len(checks),failures=0,skips=0)))


if __name__=='__main__':main()
